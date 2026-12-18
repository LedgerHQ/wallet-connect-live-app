import type { WalletAPIClient } from "@ledgerhq/wallet-api-client";
import type { Verify } from "@walletconnect/types";
import { describe, expect, it, vi } from "vitest";
import {
  PERPS_DEEPLINK,
  fetchPerpsRedirectConfig,
  isRedirectedDapp,
  openPerps,
} from "../perpsRedirect";

const HYPERLIQUID = "https://app.hyperliquid.xyz";
const DOMAINS = ["app.hyperliquid.xyz"];

const redirectFlag = {
  enabled: true,
  params: { variant: "modal", dappDomains: DOMAINS },
};

function createClient(features: Record<string, unknown>) {
  const request = vi.fn().mockResolvedValue({ features });
  return { client: { request } as unknown as WalletAPIClient, request };
}

function verifyContext(
  verified: Partial<Verify.Context["verified"]>,
): Verify.Context {
  return {
    verified: {
      origin: HYPERLIQUID,
      validation: "VALID",
      verifyUrl: "https://verify.walletconnect.org",
      ...verified,
    },
  };
}

describe("fetchPerpsRedirectConfig", () => {
  it("returns the redirect config when the redirect and desktop perps are enabled", async () => {
    const { client, request } = createClient({
      ptxPerpsWalletConnectRedirect: redirectFlag,
      ptxPerpsLiveApp: { enabled: true },
    });

    await expect(
      fetchPerpsRedirectConfig(client, "ledger-live-desktop"),
    ).resolves.toEqual({ variant: "modal", dappDomains: DOMAINS });
    expect(request).toHaveBeenCalledWith("custom.featureFlags.get", {
      featureFlagIds: ["ptxPerpsWalletConnectRedirect", "ptxPerpsLiveApp"],
    });
  });

  it("reads the mobile perps flag on Ledger Wallet mobile", async () => {
    const { client, request } = createClient({
      ptxPerpsWalletConnectRedirect: redirectFlag,
      ptxPerpsLiveAppMobile: { enabled: true },
    });

    await expect(
      fetchPerpsRedirectConfig(client, "ledger-live-mobile"),
    ).resolves.toEqual({ variant: "modal", dappDomains: DOMAINS });
    expect(request).toHaveBeenCalledWith("custom.featureFlags.get", {
      featureFlagIds: [
        "ptxPerpsWalletConnectRedirect",
        "ptxPerpsLiveAppMobile",
      ],
    });
  });

  it.each([
    [
      "the redirect flag is off",
      {
        ptxPerpsWalletConnectRedirect: { ...redirectFlag, enabled: false },
        ptxPerpsLiveApp: { enabled: true },
      },
    ],
    [
      "perps is off",
      {
        ptxPerpsWalletConnectRedirect: redirectFlag,
        ptxPerpsLiveApp: { enabled: false },
      },
    ],
    [
      "the flags are not exposed to the live app",
      { ptxPerpsWalletConnectRedirect: null, ptxPerpsLiveApp: null },
    ],
    [
      "the redirect flag has an unknown variant",
      {
        ptxPerpsWalletConnectRedirect: {
          enabled: true,
          params: { variant: "toast", dappDomains: DOMAINS },
        },
        ptxPerpsLiveApp: { enabled: true },
      },
    ],
  ])("returns null when %s", async (_, features) => {
    const { client } = createClient(features);

    await expect(
      fetchPerpsRedirectConfig(client, "ledger-live-desktop"),
    ).resolves.toBeNull();
  });

  it("returns null without asking an unknown wallet", async () => {
    const { client, request } = createClient({});

    await expect(
      fetchPerpsRedirectConfig(client, "some-other-wallet"),
    ).resolves.toBeNull();
    expect(request).not.toHaveBeenCalled();
  });

  it("returns null when Ledger Wallet does not handle the request", async () => {
    const request = vi.fn().mockRejectedValue(new Error("Method not found"));
    const client = { request } as unknown as WalletAPIClient;

    await expect(
      fetchPerpsRedirectConfig(client, "ledger-live-desktop"),
    ).resolves.toBeNull();
  });
});

describe("isRedirectedDapp", () => {
  it("matches the domain WalletConnect verified", () => {
    expect(
      isRedirectedDapp("https://declared.example", verifyContext({}), DOMAINS),
    ).toBe(true);
  });

  it("does not match a verified domain outside the list", () => {
    expect(
      isRedirectedDapp(
        HYPERLIQUID,
        verifyContext({ origin: "https://other.example" }),
        DOMAINS,
      ),
    ).toBe(false);
  });

  it("falls back on the declared URL when the verification is UNKNOWN", () => {
    expect(
      isRedirectedDapp(
        `${HYPERLIQUID}/trade`,
        verifyContext({
          origin: "https://other.example",
          validation: "UNKNOWN",
        }),
        DOMAINS,
      ),
    ).toBe(true);
  });

  it("never matches when WalletConnect finds the declared URL INVALID", () => {
    expect(
      isRedirectedDapp(
        `${HYPERLIQUID}/trade`,
        verifyContext({
          origin: "https://other.example",
          validation: "INVALID",
        }),
        DOMAINS,
      ),
    ).toBe(false);
  });

  it("falls back on the declared URL without verify context", () => {
    expect(isRedirectedDapp(HYPERLIQUID, undefined, DOMAINS)).toBe(true);
  });

  it("never matches a dApp flagged as a scam", () => {
    expect(
      isRedirectedDapp(HYPERLIQUID, verifyContext({ isScam: true }), DOMAINS),
    ).toBe(false);
  });

  it("does not match a malformed URL", () => {
    expect(isRedirectedDapp("not a url", undefined, DOMAINS)).toBe(false);
  });
});

describe("openPerps", () => {
  it("asks Ledger Wallet to open the perps deeplink", async () => {
    const request = vi.fn().mockResolvedValue(undefined);

    await openPerps({ request } as unknown as WalletAPIClient);

    expect(request).toHaveBeenCalledWith("custom.deeplink.open", {
      url: PERPS_DEEPLINK,
    });
  });
});
