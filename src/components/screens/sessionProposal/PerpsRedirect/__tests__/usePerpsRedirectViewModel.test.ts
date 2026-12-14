import { act, renderHook, waitFor } from "@/tests/test.utils";
import { createHookWrapper, type TestStore } from "@/tests/hook-test.utils";
import sessionProposal from "@/data/mocks/sessionProposal.example.json";
import {
  createNotImplementedByWallet,
  RpcError,
  RpcErrorCode,
  ServerError,
} from "@ledgerhq/wallet-api-client";
import type { ProposalTypes } from "@walletconnect/types";
import type { VerifyRequestType } from "@/store/walletKit.store";
import { type QueryClient, useQueryClient } from "@tanstack/react-query";
import { createStore } from "jotai";
import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  PERPS_REDIRECT_EVENTS,
  perpsRedirectDismissedAtom,
  perpsRedirectQueryKey,
  usePerpsRedirectViewModel,
} from "../usePerpsRedirectViewModel";

const track = vi.hoisted(() =>
  vi.fn<(event: string, properties?: Record<string, unknown>) => void>(),
);

vi.mock("@/hooks/useAnalytics", () => ({
  default: () => ({ track, page: vi.fn() }),
}));

vi.mock("@/store/wallet-api.store", async () => {
  const { atom } = await import("jotai");
  return {
    walletAPIClientAtom: atom(null),
    walletInfoAtom: atom({ wallet: { name: "ledger-live-desktop" } }),
  };
});

vi.mock("@/store/walletKit.store", async () => {
  const { atom } = await import("jotai");
  return {
    verifyContextByRequestAtom: atom({}),
    getVerifyContextKey: (type: string, id: number) => `${type}:${id}`,
  };
});

import { walletAPIClientAtom } from "@/store/wallet-api.store";
import { verifyContextByRequestAtom } from "@/store/walletKit.store";

function configQueryKey(
  proposal: ProposalTypes.Struct,
  verifyType: VerifyRequestType = "proposal",
) {
  return [
    ...perpsRedirectQueryKey,
    "ledger-live-desktop",
    `${verifyType}:${proposal.id}`,
  ];
}

const hyperliquidProposal = {
  ...sessionProposal,
  proposer: {
    ...sessionProposal.proposer,
    metadata: {
      ...sessionProposal.proposer.metadata,
      url: "https://app.hyperliquid.xyz",
    },
  },
} as ProposalTypes.Struct;

function withDappUrl(url: string) {
  return {
    ...hyperliquidProposal,
    proposer: {
      ...hyperliquidProposal.proposer,
      metadata: { ...hyperliquidProposal.proposer.metadata, url },
    },
  } as ProposalTypes.Struct;
}

// Another Hyperliquid proposal, as when the dApp asks again.
const nextHyperliquidProposal = {
  ...hyperliquidProposal,
  id: hyperliquidProposal.id + 1,
} as ProposalTypes.Struct;

describe("usePerpsRedirectViewModel", () => {
  let store: TestStore;
  const request =
    vi.fn<(method: string, params?: unknown) => Promise<unknown>>();

  let wrapper: ReturnType<typeof createHookWrapper>;
  let renderedQueryClient: QueryClient | undefined;
  // Every variant rendered, to catch one that shows even for a single render.
  let renderedVariants: (string | null)[];

  function flagsResponse(variant: "banner" | "modal", perpsEnabled = true) {
    return {
      features: {
        ptxPerpsWalletConnectRedirect: {
          enabled: true,
          params: { variant, dappDomains: ["app.hyperliquid.xyz"] },
        },
        ptxPerpsLiveApp: { enabled: perpsEnabled },
      },
    };
  }

  function givenFlags(variant: "banner" | "modal", perpsEnabled = true) {
    request.mockImplementation((method: string) =>
      method === "custom.featureFlags.get"
        ? Promise.resolve(flagsResponse(variant, perpsEnabled))
        : Promise.resolve(undefined),
    );
  }

  function givenFlagsRequestFails(error: Error) {
    request.mockImplementation((method: string) =>
      method === "custom.featureFlags.get"
        ? Promise.reject(error)
        : Promise.resolve(undefined),
    );
  }

  function givenExploreFails() {
    const flags = request.getMockImplementation();
    request.mockImplementation((method, params) =>
      method === "custom.deeplink.open" || !flags
        ? Promise.reject(new Error("Deeplink rejected"))
        : flags(method, params),
    );
  }

  function flagsRequests() {
    return request.mock.calls.filter(
      ([method]) => method === "custom.featureFlags.get",
    ).length;
  }

  // Each render is a new proposal screen of the same live-app instance: the query cache and the
  // store are shared between them. `rerender` replaces the proposal on the same screen.
  function render(
    proposal = hyperliquidProposal,
    verifyType: VerifyRequestType = "proposal",
  ) {
    return renderHook(
      (props: { proposal: ProposalTypes.Struct }) => {
        const queryClient = useQueryClient();
        const viewModel = usePerpsRedirectViewModel(props.proposal, verifyType);
        // Read at render time: the view model re-renders when the config query settles, so
        // `configLoaded` is true in the very render that can show a variant.
        const configLoaded =
          queryClient.getQueryState(configQueryKey(props.proposal, verifyType))
            ?.status === "success";
        renderedQueryClient = queryClient;
        renderedVariants.push(viewModel.variant);
        return { ...viewModel, configLoaded };
      },
      { wrapper, initialProps: { proposal } },
    );
  }

  // Absence checks are only meaningful once the feature-flag response has been rendered:
  // before that, `variant` is null whatever the rules say.
  async function waitForConfig(result: { current: { configLoaded: boolean } }) {
    await waitFor(() => expect(result.current.configLoaded).toBe(true));
  }

  // Closes a proposal screen, and lets the query cache drop what it no longer needs.
  async function close(unmount: () => void) {
    unmount();
    await new Promise((resolve) => setTimeout(resolve, 0));
    renderedVariants = [];
  }

  beforeEach(() => {
    vi.clearAllMocks();
    store = createStore();
    store.set(walletAPIClientAtom as never, { request });
    // The app keeps queries fresh for 24h by default: the config query must not inherit that.
    wrapper = createHookWrapper(store, { staleTime: 1000 * 60 * 60 * 24 });
    renderedVariants = [];
  });

  it.each(["banner", "modal"] as const)(
    "shows the %s variant to a Hyperliquid user",
    async (variant) => {
      givenFlags(variant);
      const { result } = render();

      await waitFor(() => expect(result.current.variant).toBe(variant));
    },
  );

  it("shows nothing for another dApp", async () => {
    givenFlags("banner");
    const { result } = render(sessionProposal as ProposalTypes.Struct);

    await waitForConfig(result);
    expect(result.current.variant).toBeNull();
  });

  it("shows nothing when perps is off", async () => {
    givenFlags("banner", false);
    const { result } = render();

    await waitForConfig(result);
    expect(result.current.variant).toBeNull();
  });

  it("shows nothing to a dApp flagged as a scam", async () => {
    givenFlags("banner");
    store.set(verifyContextByRequestAtom as never, {
      [`proposal:${hyperliquidProposal.id}`]: {
        verified: {
          origin: "https://app.hyperliquid.xyz",
          validation: "VALID",
          isScam: true,
        },
      },
    });
    const { result } = render();

    await waitForConfig(result);
    expect(result.current.variant).toBeNull();
  });

  it("does not show the modal again once dismissed", async () => {
    givenFlags("modal");
    const { result } = render();
    await waitFor(() => expect(result.current.variant).toBe("modal"));

    act(() => result.current.onDismiss());

    expect(result.current.variant).toBeNull();
  });

  it("opens perps and closes the modal on Explore", async () => {
    givenFlags("modal");
    const { result } = render();
    await waitFor(() => expect(result.current.variant).toBe("modal"));

    act(() => result.current.onExplore());

    await waitFor(() =>
      expect(request).toHaveBeenCalledWith("custom.deeplink.open", {
        url: "ledgerwallet://perps",
      }),
    );
    await waitFor(() => expect(result.current.variant).toBeNull());
    expect(result.current.exploreFailed).toBe(false);
  });

  it("keeps the modal and reports the failure when perps does not open", async () => {
    vi.spyOn(console, "warn").mockImplementation(() => undefined);
    givenFlags("modal");
    givenExploreFails();
    const { result } = render();
    await waitFor(() => expect(result.current.variant).toBe("modal"));

    act(() => result.current.onExplore());

    await waitFor(() => expect(result.current.exploreFailed).toBe(true));
    expect(result.current.variant).toBe("modal");

    givenFlags("modal");
    act(() => result.current.onExplore());

    await waitFor(() => expect(result.current.variant).toBeNull());
    expect(result.current.exploreFailed).toBe(false);
  });

  it("shows the modal on the next proposal after a failed Explore", async () => {
    vi.spyOn(console, "warn").mockImplementation(() => undefined);
    givenFlags("modal");
    givenExploreFails();
    const first = render();
    await waitFor(() => expect(first.result.current.variant).toBe("modal"));
    act(() => first.result.current.onExplore());
    await waitFor(() => expect(first.result.current.exploreFailed).toBe(true));
    await close(first.unmount);

    const { result } = render();

    await waitFor(() => expect(result.current.variant).toBe("modal"));
    expect(result.current.exploreFailed).toBe(false);
  });

  it("reads the flags again for the next proposal", async () => {
    givenFlags("modal");
    const first = render();
    await waitFor(() => expect(first.result.current.variant).toBe("modal"));
    await close(first.unmount);

    givenFlags("modal", false);
    const { result } = render();

    await waitForConfig(result);
    expect(flagsRequests()).toBe(2);
    // Not even while the new flags load.
    expect(renderedVariants).not.toContain("modal");
  });

  it.each(["proposal", "auth"] as const)(
    "reads the flags again when a new %s replaces the current one on screen",
    async (verifyType) => {
      givenFlags("modal");
      const { result, rerender } = render(hyperliquidProposal, verifyType);
      await waitFor(() => expect(result.current.variant).toBe("modal"));
      renderedVariants = [];

      givenFlags("modal", false);
      rerender({ proposal: nextHyperliquidProposal });

      await waitFor(() => expect(flagsRequests()).toBe(2));
      await waitForConfig(result);
      // Not even while the new flags load.
      expect(renderedVariants).not.toContain("modal");
    },
  );

  it("does not carry a failed Explore over to the proposal that replaces it", async () => {
    vi.spyOn(console, "warn").mockImplementation(() => undefined);
    givenFlags("modal");
    givenExploreFails();
    const { result, rerender } = render();
    await waitFor(() => expect(result.current.variant).toBe("modal"));
    act(() => result.current.onExplore());
    await waitFor(() => expect(result.current.exploreFailed).toBe(true));

    rerender({ proposal: nextHyperliquidProposal });

    await waitFor(() => expect(result.current.variant).toBe("modal"));
    expect(result.current.exploreFailed).toBe(false);
  });

  it("asks again on the next proposal after a transient failure", async () => {
    givenFlagsRequestFails(new Error("Request timed out"));
    const first = render();
    // The view model only reads the data, so a failure does not render: read the cache instead.
    await waitFor(() =>
      expect(
        renderedQueryClient?.getQueryState(configQueryKey(hyperliquidProposal))
          ?.status,
      ).toBe("error"),
    );
    expect(first.result.current.variant).toBeNull();
    await close(first.unmount);

    givenFlags("modal");
    const { result } = render();

    await waitFor(() => expect(result.current.variant).toBe("modal"));
    expect(flagsRequests()).toBe(2);
  });

  it.each([
    [
      "does not implement the flags request",
      new RpcError({
        code: RpcErrorCode.METHOD_NOT_FOUND,
        message: "method not found",
      }),
    ],
    [
      "reports the flags request as not implemented",
      new ServerError(createNotImplementedByWallet("custom.featureFlags.get")),
    ],
  ])("shows nothing when Ledger Wallet %s", async (_, error) => {
    givenFlagsRequestFails(error);
    const { result } = render();

    // Unsupported reads as disabled flags: a settled answer, not an error to retry.
    await waitForConfig(result);
    expect(result.current.variant).toBeNull();
    expect(flagsRequests()).toBe(1);
  });

  it("keeps the banner after Explore", async () => {
    givenFlags("banner");
    const { result } = render();
    await waitFor(() => expect(result.current.variant).toBe("banner"));

    act(() => result.current.onExplore());

    // Wait for Explore to succeed: that is when the modal would be dismissed.
    await waitFor(() =>
      expect(store.get(perpsRedirectDismissedAtom)).toBe(true),
    );
    expect(result.current.variant).toBe("banner");
  });

  describe("analytics", () => {
    const trackedEvents = () => track.mock.calls.map(([event]) => event);

    it.each(["banner", "modal"] as const)(
      "tracks one view of the %s, with its variant and the dApp origin",
      async (variant) => {
        givenFlags(variant);
        const proposal = withDappUrl(
          "https://app.hyperliquid.xyz/trade?address=0xabc#positions",
        );
        const { result, rerender } = render(proposal);
        await waitFor(() => expect(result.current.variant).toBe(variant));
        rerender({ proposal });

        expect(track).toHaveBeenCalledTimes(1);
        expect(track).toHaveBeenCalledWith(PERPS_REDIRECT_EVENTS.viewed, {
          variant,
          dapp: hyperliquidProposal.proposer.metadata.name,
          url: "https://app.hyperliquid.xyz",
          page: "Wallet Connect Session Request",
        });
      },
    );

    it("leaves the URL out for an allowlisted custom-scheme URL, which has no origin", async () => {
      givenFlags("banner");
      const { result } = render(
        withDappUrl("walletconnect://app.hyperliquid.xyz/trade"),
      );
      await waitFor(() => expect(result.current.variant).toBe("banner"));

      expect(track).toHaveBeenCalledWith(
        PERPS_REDIRECT_EVENTS.viewed,
        expect.objectContaining({ url: undefined }),
      );
      expect(track.mock.calls[0][1]).not.toHaveProperty("url", "null");
    });

    it("tracks the origin WalletConnect verified over the declared URL", async () => {
      givenFlags("banner");
      store.set(verifyContextByRequestAtom as never, {
        [`proposal:${hyperliquidProposal.id}`]: {
          verified: {
            origin: "https://app.hyperliquid.xyz",
            validation: "VALID",
            isScam: false,
          },
        },
      });
      const { result } = render(sessionProposal as ProposalTypes.Struct);
      await waitFor(() => expect(result.current.variant).toBe("banner"));

      expect(track).toHaveBeenCalledWith(
        PERPS_REDIRECT_EVENTS.viewed,
        expect.objectContaining({ url: "https://app.hyperliquid.xyz" }),
      );
    });

    it("tracks nothing for another dApp", async () => {
      givenFlags("banner");
      const { result } = render(sessionProposal as ProposalTypes.Struct);

      await waitForConfig(result);
      expect(track).not.toHaveBeenCalled();
    });

    it.each(["banner", "modal"] as const)(
      "tracks the CTA click on the %s",
      async (variant) => {
        givenFlags(variant);
        const { result } = render();
        await waitFor(() => expect(result.current.variant).toBe(variant));

        act(() => result.current.onExplore());

        expect(trackedEvents()).toEqual([
          PERPS_REDIRECT_EVENTS.viewed,
          PERPS_REDIRECT_EVENTS.ctaClicked,
        ]);
        expect(track).toHaveBeenLastCalledWith(
          PERPS_REDIRECT_EVENTS.ctaClicked,
          expect.objectContaining({ variant }),
        );
      },
    );

    it("tracks one dismissal of the modal, even when closed twice", async () => {
      givenFlags("modal");
      const { result } = render();
      await waitFor(() => expect(result.current.variant).toBe("modal"));
      const { onDismiss } = result.current;

      act(() => {
        onDismiss();
        onDismiss();
      });

      expect(trackedEvents()).toEqual([
        PERPS_REDIRECT_EVENTS.viewed,
        PERPS_REDIRECT_EVENTS.dismissed,
      ]);
      expect(track).toHaveBeenLastCalledWith(
        PERPS_REDIRECT_EVENTS.dismissed,
        expect.objectContaining({ variant: "modal" }),
      );
    });
  });
});
