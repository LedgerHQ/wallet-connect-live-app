import { createHookWrapper, type TestStore } from "@/tests/hook-test.utils";
import { renderHook, waitFor } from "@/tests/test.utils";
import { SUI_MIN_VERSIONS } from "@/utils/helper.util";
import { bip122SessionAccountsAtom } from "@/store/bip122SessionAccounts.store";
import { connectionEntriesAtom } from "@/store/connectionEntry.store";
import { createStore } from "jotai";
import { enqueueSnackbar } from "notistack";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { ZodError } from "zod";
import { handleBIP122Request } from "../requestHandlers/BIP122";
import { handleCosmosRequest } from "../requestHandlers/Cosmos";
import { handleEIP155Request } from "../requestHandlers/EIP155";
import { handleXrpRequest } from "../requestHandlers/Ripple";
import { handleSolanaRequest } from "../requestHandlers/Solana";
import { handleSuiRequest } from "../requestHandlers/Sui";
import type { TrackEvent } from "../requestHandlers/analytics/types";
import { handleTezosRequest } from "../requestHandlers/Tezos";
import { handleWalletRequest } from "../requestHandlers/Wallet";
import { acceptRequest, Errors, rejectRequest } from "../requestHandlers/utils";
import useAccounts from "../useAccounts";
import useAnalytics from "../useAnalytics";
import useWalletConnect from "../useWalletConnect";

vi.mock("@/store/walletKit.store", async (importOriginal) => {
  const { atom } = await import("jotai");
  const {
    verifyContextByRequestAtom,
    addVerifyContextAtom,
    getVerifyContextKey,
  } = await importOriginal<typeof import("@/store/walletKit.store")>();
  return {
    coreAtom: atom(null),
    walletKitAtom: atom(null),
    connectionStatusAtom: atom("disconnected"),
    loadingAtom: atom(false),
    showBackToBrowserModalAtom: atom(false),
    verifyContextByRequestAtom,
    addVerifyContextAtom,
    getVerifyContextKey,
    oneClickAuthPayloadAtom: atom(undefined),
  };
});

vi.mock("@/store/wallet-api.store", async () => {
  const { atom } = await import("jotai");
  return {
    walletAPIClientAtom: atom(null),
    walletInfoAtom: atom(null),
    walletCapabilitiesAtom: atom<string[]>([]),
    transportAtom: atom(null),
    walletCurrenciesAtom: atom([]),
    walletCurrenciesByIdAtom: atom({}),
    walletUserIdAtom: atom(null),
  };
});

vi.mock("../useAccounts", () => ({
  default: vi.fn(),
}));

vi.mock("../requestHandlers/BIP122", () => ({
  handleBIP122Request: vi.fn(),
}));

vi.mock("../requestHandlers/Cosmos", () => ({
  handleCosmosRequest: vi.fn(),
}));

vi.mock("../requestHandlers/Sui", () => ({
  handleSuiRequest: vi.fn(),
}));

vi.mock("../requestHandlers/EIP155", () => ({
  handleEIP155Request: vi.fn(),
}));

vi.mock("../requestHandlers/Ripple", () => ({
  handleXrpRequest: vi.fn(),
}));

vi.mock("../requestHandlers/Solana", () => ({
  handleSolanaRequest: vi.fn(),
}));

vi.mock("../requestHandlers/Tezos", () => ({
  handleTezosRequest: vi.fn(),
}));

vi.mock("../requestHandlers/Wallet", () => ({
  handleWalletRequest: vi.fn(),
}));

vi.mock("../requestHandlers/utils", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../requestHandlers/utils")>()),
  rejectRequest: vi.fn(),
}));

vi.mock("../useAnalytics", () => ({
  default: vi.fn(),
}));

vi.mock("notistack", () => ({
  enqueueSnackbar: vi.fn(),
}));

vi.mock("@sentry/react", () => ({
  withScope: vi.fn((callback) => {
    // eslint-disable-next-line @typescript-eslint/no-unsafe-call
    callback({
      setContext: vi.fn(),
      setTag: vi.fn(),
      setFingerprint: vi.fn(),
    });
  }),
  captureException: vi.fn(),
}));

vi.mock("@tanstack/react-router", async () => {
  const actual = await vi.importActual<typeof import("@tanstack/react-router")>(
    "@tanstack/react-router",
  );
  return {
    ...actual,
    useNavigate: vi.fn(),
  };
});

const mockedTranslation = vi.fn<() => string>();
vi.mock("react-i18next", () => ({
  useTranslation: vi.fn().mockReturnValue({
    t: vi.fn().mockImplementation(() => mockedTranslation()),
  }),
}));

import {
  walletAPIClientAtom,
  walletCapabilitiesAtom,
  walletInfoAtom,
} from "@/store/wallet-api.store";
import {
  connectionStatusAtom,
  coreAtom,
  loadingAtom,
  oneClickAuthPayloadAtom,
  showBackToBrowserModalAtom,
  verifyContextByRequestAtom,
  walletKitAtom,
} from "@/store/walletKit.store";

const { useNavigate } = await import("@tanstack/react-router");
const { rejectRequest: actualRejectRequest } = await vi.importActual<
  typeof import("../requestHandlers/utils")
>("../requestHandlers/utils");

const mockedUseAccounts = vi.mocked(useAccounts);
const mockedHandleWalletRequest = vi.mocked(handleWalletRequest);
const mockedHandleEIP155Request = vi.mocked(handleEIP155Request);
const mockedHandleBIP122Request = vi.mocked(handleBIP122Request);
const mockedHandleCosmosRequest = vi.mocked(handleCosmosRequest);
const mockedHandleSuiRequest = vi.mocked(handleSuiRequest);
const mockedHandleXrpRequest = vi.mocked(handleXrpRequest);
const mockedHandleSolanaRequest = vi.mocked(handleSolanaRequest);
const mockedHandleTezosRequest = vi.mocked(handleTezosRequest);
const mockedRejectRequest = vi.mocked(rejectRequest);
const mockedUseNavigate = vi.mocked(useNavigate);
const mockedUseAnalytics = vi.mocked(useAnalytics);

const suiWalletInfo = {
  wallet: {
    name: "ledger-live-desktop",
    version: SUI_MIN_VERSIONS["ledger-live-desktop"],
  },
  tracking: false,
};

describe("useWalletConnect", () => {
  let store: TestStore;
  const navigateMock = vi.fn();

  const walletKitListeners = new Map<string, (...args: unknown[]) => void>();
  const relayerListeners = new Map<string, (...args: unknown[]) => void>();

  const clientMock = {};
  const accountsMock = [
    { id: "eth-1", address: "0x111", currency: "ethereum" },
  ];
  const sessionRecord = {
    namespaces: {
      bip122: {
        accounts: ["bip122:000000000019d6689c085ae165831e93:bc1qbtc"],
      },
    },
    peer: {
      metadata: {
        name: "React App",
        url: "https://react-app.walletconnect.com",
        redirect: {
          universal: "https://react-app.walletconnect.com",
        },
      },
    },
  };

  const coreMock = {
    relayer: {
      connected: false,
      on: vi.fn((event: string, callback: (...args: unknown[]) => void) => {
        relayerListeners.set(event, callback);
      }),
      off: vi.fn(),
    },
  };

  const walletKitMock = {
    on: vi.fn((event: string, callback: (...args: unknown[]) => void) => {
      walletKitListeners.set(event, callback);
    }),
    off: vi.fn(),
    respondSessionRequest: vi.fn(),
    engine: {
      signClient: {
        session: {
          get: vi.fn((): typeof sessionRecord | undefined => sessionRecord),
          getAll: vi.fn(() => []),
        },
        proposal: {
          getAll: vi.fn((): unknown[] => []),
          keys: [12] as number[],
        },
        auth: {
          requests: { keys: [] as number[] },
        },
        engine: {
          processSessionRequestQueue: vi.fn(),
        },
      },
    },
  };

  const pendingProposal = {
    id: 12,
    proposer: {
      metadata: {
        name: "React App",
        url: "https://react-app.walletconnect.com",
      },
    },
  };

  const walletInfo = {
    wallet: { name: "ledger-live-desktop", version: "2.127.0" },
    tracking: false,
  };

  const analyticsTrackMock = vi.fn<TrackEvent>();
  const observedWalletKit = expect.objectContaining({
    engine: walletKitMock.engine,
  }) as unknown;

  beforeEach(() => {
    vi.clearAllMocks();
    walletKitListeners.clear();
    relayerListeners.clear();
    coreMock.relayer.connected = false;
    walletKitMock.engine.signClient.auth.requests.keys = [];
    walletKitMock.engine.signClient.session.get.mockReturnValue(sessionRecord);
    walletKitMock.engine.signClient.proposal.getAll.mockReturnValue([]);
    walletKitMock.engine.signClient.proposal.keys = [12];
    window.open = vi.fn();

    store = createStore();
    store.set(coreAtom as never, coreMock);
    store.set(walletKitAtom as never, walletKitMock);
    store.set(walletAPIClientAtom as never, clientMock);
    store.set(walletInfoAtom as never, walletInfo);
    store.set(walletCapabilitiesAtom as never, ["transaction.signRaw"]);
    store.set(connectionStatusAtom as never, "disconnected");
    store.set(loadingAtom as never, false);
    store.set(showBackToBrowserModalAtom as never, false);
    store.set(verifyContextByRequestAtom, {});
    store.set(bip122SessionAccountsAtom, {});
    store.set(oneClickAuthPayloadAtom as never, undefined);

    mockedUseNavigate.mockReturnValue(navigateMock);
    mockedUseAccounts.mockReturnValue({
      data: accountsMock,
    } as ReturnType<typeof useAccounts>);

    mockedHandleWalletRequest.mockResolvedValue(undefined);
    mockedHandleEIP155Request.mockResolvedValue(undefined);
    mockedHandleBIP122Request.mockResolvedValue(undefined);
    mockedHandleCosmosRequest.mockResolvedValue(undefined);
    mockedHandleSuiRequest.mockResolvedValue(undefined);
    mockedHandleXrpRequest.mockResolvedValue(undefined);
    mockedHandleSolanaRequest.mockResolvedValue(undefined);
    mockedHandleTezosRequest.mockResolvedValue(undefined);
    mockedRejectRequest.mockImplementation(actualRejectRequest);
    walletKitMock.respondSessionRequest.mockResolvedValue(undefined);
    analyticsTrackMock.mockReset();
    mockedUseAnalytics.mockReturnValue({
      track: analyticsTrackMock,
      page: vi.fn(),
    });
  });

  function mountHook() {
    return renderHook(() => useWalletConnect(), {
      wrapper: createHookWrapper(store),
    });
  }

  it("shows a connected notification when the relayer is already connected", () => {
    mockedTranslation.mockReturnValueOnce("Connected to WalletConnect");
    coreMock.relayer.connected = true;

    mountHook();

    expect(enqueueSnackbar).toHaveBeenCalledWith(
      "Connected to WalletConnect",
      expect.objectContaining({ connected: true }),
    );
  });

  it("handles session proposals by navigating to the proposal page", async () => {
    // Entries WalletKit no longer holds, to be pruned, including an auth
    // request sharing the incoming proposal's id
    store.set(verifyContextByRequestAtom, {
      "proposal:5": { verified: { origin: "https://stale.example" } } as never,
      "auth:12": { verified: { origin: "https://stale.example" } } as never,
    });
    mountHook();

    walletKitListeners.get("session_proposal")?.({
      id: 12,
      params: {
        pairingTopic: "pairing-topic",
        proposer: { metadata: pendingProposal.proposer.metadata },
      },
      verifyContext: { verified: { origin: "https://app.example" } },
    });

    expect(store.get(verifyContextByRequestAtom)).toEqual({
      "proposal:12": { verified: { origin: "https://app.example" } },
    });

    await waitFor(() => {
      const lastCall = navigateMock.mock.calls.at(-1)?.[0] as
        | { to?: string; params?: { id?: string } }
        | undefined;
      expect(lastCall).toEqual(
        expect.objectContaining({
          to: "/proposal/$id",
          params: { id: "12" },
        }),
      );
    });
  });

  it.each([
    {
      name: "wallet",
      chainId: "eip155:1",
      method: "wallet_getCapabilities",
      handler: () => mockedHandleWalletRequest,
    },
    {
      name: "eip155",
      chainId: "eip155:1",
      method: "personal_sign",
      handler: () => mockedHandleEIP155Request,
    },
    {
      name: "bip122",
      chainId: "bip122:000000000019d6689c085ae165831e93",
      method: "btc_getAccountAddresses",
      handler: () => mockedHandleBIP122Request,
    },
    {
      name: "xrpl",
      chainId: "xrpl:0",
      method: "xrpl_signTransaction",
      handler: () => mockedHandleXrpRequest,
    },
    {
      name: "solana",
      chainId: "solana:5eykt4UsFv8P8NJdTREpY1vzqKqZKvdp",
      method: "solana_signTransaction",
      handler: () => mockedHandleSolanaRequest,
    },
  ])(
    "dispatches $name requests to the correct handler",
    async ({ chainId, method, handler }) => {
      mountHook();

      walletKitListeners.get("session_request")?.({
        topic: "topic-1",
        id: 1,
        params: { chainId, request: { method, params: {} } },
        verifyContext: {},
      });

      await waitFor(() => {
        expect(handler()).toHaveBeenCalled();
      });
    },
  );

  it.each([
    { name: "no session", session: undefined },
    {
      name: "a session without bip122 namespace",
      session: { ...sessionRecord, namespaces: {} },
    },
  ])(
    "dispatches bip122 requests without a session address when there is $name",
    async ({ session }) => {
      walletKitMock.engine.signClient.session.get.mockReturnValue(
        session as never,
      );
      mountHook();

      walletKitListeners.get("session_request")?.({
        topic: "topic-1",
        id: 1,
        params: {
          chainId: "bip122:000000000019d6689c085ae165831e93",
          request: { method: "btc_getAccountAddresses", params: {} },
        },
        verifyContext: {},
      });

      await waitFor(() => {
        expect(mockedHandleBIP122Request).toHaveBeenCalledWith(
          expect.anything(),
          "topic-1",
          1,
          "bip122:000000000019d6689c085ae165831e93",
          expect.objectContaining({ sessionAddress: undefined }),
        );
      });
    },
  );

  it("filters bip122 accounts to those approved for the session and chain", async () => {
    const approvedBtc = {
      id: "btc-1",
      address: "bc1qbtc",
      currency: "bitcoin",
    };
    const unapprovedBtc = {
      id: "btc-2",
      address: "bc1qother",
      currency: "bitcoin",
    };
    const approvedOtherChain = {
      id: "ltc-1",
      address: "ltc1qltc",
      currency: "litecoin",
    };
    mockedUseAccounts.mockReturnValue({
      data: [approvedBtc, unapprovedBtc, approvedOtherChain],
    } as ReturnType<typeof useAccounts>);
    walletKitMock.engine.signClient.session.get.mockReturnValue({
      ...sessionRecord,
      namespaces: {
        bip122: {
          accounts: [
            "bip122:000000000019d6689c085ae165831e93:bc1qbtc",
            "bip122:12a765e31ffd4059bada1e25190f6e98:ltc1qltc",
          ],
        },
      },
    } as never);
    mountHook();

    walletKitListeners.get("session_request")?.({
      topic: "topic-1",
      id: 1,
      params: {
        chainId: "bip122:000000000019d6689c085ae165831e93",
        request: {
          method: "signMessage",
          params: { account: "bc1qother", message: "hello" },
        },
      },
      verifyContext: {},
    });

    await waitFor(() => {
      expect(mockedHandleBIP122Request).toHaveBeenCalledWith(
        expect.anything(),
        "topic-1",
        1,
        "bip122:000000000019d6689c085ae165831e93",
        expect.objectContaining({
          accounts: [approvedBtc],
          sessionAddress: "bc1qbtc",
        }),
      );
    });
  });

  it("keeps an approved bip122 account scoped by account ID after its receive address rotates", async () => {
    const rotatedApprovedBtc = {
      id: "btc-1",
      address: "bc1qrotated",
      currency: "bitcoin",
    };
    const unapprovedBtc = {
      id: "btc-2",
      address: "bc1qother",
      currency: "bitcoin",
    };
    mockedUseAccounts.mockReturnValue({
      data: [rotatedApprovedBtc, unapprovedBtc],
    } as ReturnType<typeof useAccounts>);
    store.set(bip122SessionAccountsAtom, {
      "topic-1": {
        "bip122:000000000019d6689c085ae165831e93": {
          bc1qbtc: "btc-1",
        },
      },
    });
    mountHook();

    walletKitListeners.get("session_request")?.({
      topic: "topic-1",
      id: 1,
      params: {
        chainId: "bip122:000000000019d6689c085ae165831e93",
        request: {
          method: "signMessage",
          params: { account: "bc1qbtc", message: "hello" },
        },
      },
      verifyContext: {},
    });

    await waitFor(() => {
      expect(mockedHandleBIP122Request).toHaveBeenCalledWith(
        expect.anything(),
        "topic-1",
        1,
        "bip122:000000000019d6689c085ae165831e93",
        expect.objectContaining({
          accounts: [rotatedApprovedBtc],
          approvedAccountByAddress: new Map([["bc1qbtc", rotatedApprovedBtc]]),
          sessionAddress: "bc1qbtc",
        }),
      );
    });
  });

  it("resolves a rotated pre-existing bip122 session via getAddresses and caches its account ID", async () => {
    const rotatedApprovedBtc = {
      id: "btc-1",
      address: "bc1qrotated",
      currency: "bitcoin",
    };
    const unapprovedBtc = {
      id: "btc-2",
      address: "bc1qother",
      currency: "bitcoin",
    };
    const getAddresses = vi.fn((accountId: string) =>
      Promise.resolve(
        accountId === "btc-1"
          ? [{ address: "bc1qbtc" }, { address: "bc1qrotated" }]
          : [{ address: "bc1qother" }],
      ),
    );
    store.set(walletAPIClientAtom as never, {
      bitcoin: { getAddresses },
    });
    mockedUseAccounts.mockReturnValue({
      data: [rotatedApprovedBtc, unapprovedBtc],
    } as ReturnType<typeof useAccounts>);
    mountHook();

    walletKitListeners.get("session_request")?.({
      topic: "topic-1",
      id: 1,
      params: {
        chainId: "bip122:000000000019d6689c085ae165831e93",
        request: {
          method: "signMessage",
          params: { account: "bc1qbtc", message: "hello" },
        },
      },
      verifyContext: {},
    });

    await waitFor(() => {
      expect(mockedHandleBIP122Request).toHaveBeenCalledWith(
        expect.anything(),
        "topic-1",
        1,
        "bip122:000000000019d6689c085ae165831e93",
        expect.objectContaining({
          accounts: [rotatedApprovedBtc],
          approvedAccountByAddress: new Map([["bc1qbtc", rotatedApprovedBtc]]),
          sessionAddress: "bc1qbtc",
        }),
      );
    });
    expect(store.get(bip122SessionAccountsAtom)).toEqual({
      "topic-1": {
        "bip122:000000000019d6689c085ae165831e93": {
          bc1qbtc: "btc-1",
        },
      },
    });
  });

  it("clears persisted bip122 session accounts when a session is deleted", async () => {
    store.set(bip122SessionAccountsAtom, {
      "topic-1": {
        "bip122:000000000019d6689c085ae165831e93": { bc1qbtc: "btc-1" },
      },
      "topic-2": {
        "bip122:000000000019d6689c085ae165831e93": { bc1qother: "btc-2" },
      },
    });
    mountHook();

    walletKitListeners.get("session_delete")?.({ id: 1, topic: "topic-1" });

    await waitFor(() => {
      expect(store.get(bip122SessionAccountsAtom)).toEqual({
        "topic-2": {
          "bip122:000000000019d6689c085ae165831e93": { bc1qother: "btc-2" },
        },
      });
    });
  });

  it.each([
    { name: "canonical", chainId: "tezos:NetXdQprcVkpaWU" },
    { name: "taquito alias", chainId: "tezos:mainnet" },
  ])(
    "dispatches tezos requests ($name chain) when the capabilities are present",
    async ({ chainId }) => {
      store.set(walletCapabilitiesAtom as never, [
        "transaction.signRaw",
        "message.sign",
        "account.getPublicKey",
      ]);

      mountHook();

      walletKitListeners.get("session_request")?.({
        topic: "topic-1",
        id: 1,
        params: { chainId, request: { method: "tezos_send", params: {} } },
        verifyContext: {},
      });

      await waitFor(() => {
        expect(mockedHandleTezosRequest).toHaveBeenCalled();
      });
    },
  );

  it("rejects an unregistered tezos chain even when capabilities are present", async () => {
    store.set(walletCapabilitiesAtom as never, [
      "transaction.signRaw",
      "message.sign",
      "account.getPublicKey",
    ]);

    mountHook();

    walletKitListeners.get("session_request")?.({
      topic: "topic-1",
      id: 8,
      params: {
        chainId: "tezos:ghostnet",
        request: { method: "tezos_send", params: {} },
      },
      verifyContext: {},
    });

    await waitFor(() => {
      expect(mockedHandleTezosRequest).not.toHaveBeenCalled();
      expect(mockedRejectRequest).toHaveBeenCalledWith(
        observedWalletKit,
        "topic-1",
        8,
        Errors.unsupportedChains,
        5100,
      );
    });
  });

  it("scopes tezos requests to the session-approved accounts", async () => {
    store.set(walletCapabilitiesAtom as never, [
      "transaction.signRaw",
      "message.sign",
      "account.getPublicKey",
    ]);

    const approved = { id: "tez-1", address: "tz1approved", currency: "tezos" };
    const unapproved = { id: "tez-2", address: "tz1other", currency: "tezos" };
    mockedUseAccounts.mockReturnValue({
      data: [approved, unapproved],
    } as ReturnType<typeof useAccounts>);
    walletKitMock.engine.signClient.session.get.mockReturnValue({
      ...sessionRecord,
      namespaces: {
        ...sessionRecord.namespaces,
        tezos: { accounts: ["tezos:NetXdQprcVkpaWU:tz1approved"] },
      },
    } as typeof sessionRecord);

    mountHook();

    walletKitListeners.get("session_request")?.({
      topic: "topic-1",
      id: 9,
      params: {
        chainId: "tezos:NetXdQprcVkpaWU",
        request: { method: "tezos_getAccounts", params: {} },
      },
      verifyContext: {},
    });

    await waitFor(() => {
      expect(mockedHandleTezosRequest).toHaveBeenCalled();
    });
    expect(mockedHandleTezosRequest.mock.calls[0][4]).toEqual([approved]);
  });

  it("rejects tezos requests when the capability gate is disabled", async () => {
    // Only transaction.signRaw is present (message.sign missing), so the gate is off.
    store.set(walletCapabilitiesAtom as never, ["transaction.signRaw"]);

    mountHook();

    walletKitListeners.get("session_request")?.({
      topic: "topic-1",
      id: 7,
      params: {
        chainId: "tezos:NetXdQprcVkpaWU",
        request: { method: "tezos_send", params: {} },
      },
      verifyContext: {},
    });

    await waitFor(() => {
      expect(mockedHandleTezosRequest).not.toHaveBeenCalled();
      expect(mockedRejectRequest).toHaveBeenCalledWith(
        observedWalletKit,
        "topic-1",
        7,
        Errors.unsupportedChains,
        5100,
      );
    });
  });

  it("rejects unsupported chains", async () => {
    mountHook();

    walletKitListeners.get("session_request")?.({
      topic: "topic-1",
      id: 9,
      params: {
        chainId: "cosmos:1",
        request: { method: "cosmos_signDirect", params: {} },
      },
      verifyContext: {},
    });

    await waitFor(() => {
      expect(mockedRejectRequest).toHaveBeenCalledWith(
        observedWalletKit,
        "topic-1",
        9,
        Errors.unsupportedChains,
        5100,
      );
    });
  });

  it("dispatches cosmos requests to the cosmos handler when the capability gate is on", async () => {
    store.set(walletCapabilitiesAtom as never, [
      "transaction.signRaw",
      "account.getPublicKey",
    ]);

    mountHook();

    walletKitListeners.get("session_request")?.({
      topic: "topic-1",
      id: 11,
      params: {
        chainId: "cosmos:bbn-1",
        request: { method: "cosmos_signAmino", params: {} },
      },
      verifyContext: {},
    });

    await waitFor(() => {
      expect(mockedHandleCosmosRequest).toHaveBeenCalled();
    });
  });

  it("scopes cosmos requests to the session-approved accounts", async () => {
    store.set(walletCapabilitiesAtom as never, [
      "transaction.signRaw",
      "account.getPublicKey",
    ]);

    const approved = {
      id: "bbn-1",
      address: "bbn1approved",
      currency: "babylon",
    };
    const unapproved = {
      id: "bbn-2",
      address: "bbn1other",
      currency: "babylon",
    };
    mockedUseAccounts.mockReturnValue({
      data: [approved, unapproved],
    } as ReturnType<typeof useAccounts>);
    walletKitMock.engine.signClient.session.get.mockReturnValue({
      ...sessionRecord,
      namespaces: {
        ...sessionRecord.namespaces,
        cosmos: { accounts: ["cosmos:bbn-1:bbn1approved"] },
      },
    } as typeof sessionRecord);

    mountHook();

    walletKitListeners.get("session_request")?.({
      topic: "topic-1",
      id: 12,
      params: {
        chainId: "cosmos:bbn-1",
        request: { method: "cosmos_getAccounts", params: {} },
      },
      verifyContext: {},
    });

    await waitFor(() => {
      expect(mockedHandleCosmosRequest).toHaveBeenCalled();
    });
    expect(mockedHandleCosmosRequest.mock.calls[0][4]).toEqual([approved]);
  });

  it("rejects cosmos requests when the capability gate is disabled", async () => {
    // Default walletCapabilities is ["transaction.signRaw"] (no account.getPublicKey),
    // so cosmos support is off.
    mountHook();

    walletKitListeners.get("session_request")?.({
      topic: "topic-1",
      id: 13,
      params: {
        chainId: "cosmos:bbn-1",
        request: { method: "cosmos_signAmino", params: {} },
      },
      verifyContext: {},
    });

    await waitFor(() => {
      expect(mockedHandleCosmosRequest).not.toHaveBeenCalled();
      expect(mockedRejectRequest).toHaveBeenCalledWith(
        observedWalletKit,
        "topic-1",
        13,
        Errors.unsupportedChains,
        5100,
      );
    });
  });

  it("dispatches sui requests to the sui handler when the version gate is on", async () => {
    store.set(walletInfoAtom as never, suiWalletInfo);

    mountHook();

    walletKitListeners.get("session_request")?.({
      topic: "topic-1",
      id: 21,
      params: {
        chainId: "sui:mainnet",
        request: { method: "sui_signTransaction", params: {} },
      },
      verifyContext: {},
    });

    await waitFor(() => {
      expect(mockedHandleSuiRequest).toHaveBeenCalled();
    });
  });

  it("scopes sui requests to the session-approved accounts", async () => {
    store.set(walletInfoAtom as never, suiWalletInfo);

    const approved = { id: "sui-1", address: "0xapproved", currency: "sui" };
    const unapproved = { id: "sui-2", address: "0xother", currency: "sui" };
    mockedUseAccounts.mockReturnValue({
      data: [approved, unapproved],
    } as ReturnType<typeof useAccounts>);
    walletKitMock.engine.signClient.session.get.mockReturnValue({
      ...sessionRecord,
      namespaces: {
        ...sessionRecord.namespaces,
        sui: { accounts: ["sui:mainnet:0xapproved"] },
      },
    } as typeof sessionRecord);

    mountHook();

    walletKitListeners.get("session_request")?.({
      topic: "topic-1",
      id: 22,
      params: {
        chainId: "sui:mainnet",
        request: { method: "sui_getAccounts", params: {} },
      },
      verifyContext: {},
    });

    await waitFor(() => {
      expect(mockedHandleSuiRequest).toHaveBeenCalled();
    });
    expect(mockedHandleSuiRequest.mock.calls[0][4]).toEqual([approved]);
  });

  it("rejects sui requests when the version gate is disabled", async () => {
    // The default wallet version is below the Sui minimum, so sui support is off.
    mountHook();

    walletKitListeners.get("session_request")?.({
      topic: "topic-1",
      id: 23,
      params: {
        chainId: "sui:mainnet",
        request: { method: "sui_signTransaction", params: {} },
      },
      verifyContext: {},
    });

    await waitFor(() => {
      expect(mockedHandleSuiRequest).not.toHaveBeenCalled();
      expect(mockedRejectRequest).toHaveBeenCalledWith(
        observedWalletKit,
        "topic-1",
        23,
        Errors.unsupportedChains,
        5100,
      );
    });
  });

  it("shows an error toast and rejects the request when a handler fails", async () => {
    mockedHandleEIP155Request.mockRejectedValue(new ZodError([]));

    mountHook();

    walletKitListeners.get("session_request")?.({
      topic: "topic-1",
      id: 10,
      params: {
        chainId: "eip155:1",
        request: { method: "personal_sign", params: [] },
      },
      verifyContext: {},
    });

    await waitFor(() => {
      expect(enqueueSnackbar).toHaveBeenCalled();
      expect(mockedRejectRequest).toHaveBeenCalledWith(
        observedWalletKit,
        "topic-1",
        10,
        Errors.txDeclined,
        undefined,
        expect.any(ZodError),
      );
      expect(window.open).toHaveBeenCalledWith(
        "https://react-app.walletconnect.com/",
      );
    });
  });

  it("handles a session request with a client that tags its sign requests with the session topic", async () => {
    const sign = vi.fn().mockResolvedValue(Buffer.from(""));
    store.set(walletAPIClientAtom as never, { transaction: { sign } });
    mockedHandleEIP155Request.mockImplementation(
      async (_request, _topic, _id, _chainId, _accounts, client) => {
        await client.transaction.sign("eth-1", {} as never);
      },
    );

    mountHook();

    walletKitListeners.get("session_request")?.({
      topic: "topic-1",
      id: 10,
      params: {
        chainId: "eip155:1",
        request: { method: "personal_sign", params: [] },
      },
      verifyContext: {},
    });

    await waitFor(() => {
      expect(sign).toHaveBeenCalledWith("eth-1", {}, undefined, {
        requestGroupId: "topic-1",
      });
    });
  });

  it("asks Ledger Wallet to cancel the pending sign requests of a deleted session", async () => {
    const request = vi.fn().mockResolvedValue({ cancelled: 1 });
    store.set(walletAPIClientAtom as never, { request });

    mountHook();

    walletKitListeners.get("session_delete")?.({ id: 1, topic: "topic-1" });

    await waitFor(() => {
      expect(request).toHaveBeenCalledWith("custom.signature.cancel", {
        requestGroupId: "topic-1",
      });
    });
  });

  it("handles the queued request of another dApp once the deleted session's requests are cancelled", async () => {
    let cancelled!: () => void;
    const request = vi.fn(
      () =>
        new Promise((resolve) => {
          cancelled = () => resolve({ cancelled: 1 });
        }),
    );
    store.set(walletAPIClientAtom as never, { request });
    const { processSessionRequestQueue } =
      walletKitMock.engine.signClient.engine;

    mountHook();

    walletKitListeners.get("session_delete")?.({ id: 1, topic: "topic-1" });

    await waitFor(() => expect(request).toHaveBeenCalled());
    expect(processSessionRequestQueue).not.toHaveBeenCalled();

    cancelled();

    await waitFor(() => {
      expect(processSessionRequestQueue).toHaveBeenCalledTimes(1);
    });
  });

  it("handles the queued request of another dApp when Ledger Wallet cannot cancel", async () => {
    const request = vi.fn().mockRejectedValue(new Error("permission denied"));
    store.set(walletAPIClientAtom as never, { request });

    mountHook();

    walletKitListeners.get("session_delete")?.({ id: 1, topic: "topic-1" });

    await waitFor(() => {
      expect(
        walletKitMock.engine.signClient.engine.processSessionRequestQueue,
      ).toHaveBeenCalledTimes(1);
    });
  });

  it("does not send the sign request of a session deleted during its preparation", async () => {
    const sign = vi.fn().mockResolvedValue(Buffer.from(""));
    const request = vi.fn().mockResolvedValue({ cancelled: 0 });
    store.set(walletAPIClientAtom as never, { transaction: { sign }, request });
    let prepared!: () => void;
    const preparation = new Promise<void>((resolve) => {
      prepared = resolve;
    });
    mockedHandleEIP155Request.mockImplementation(
      async (_request, _topic, _id, _chainId, _accounts, client) => {
        await preparation;
        await client.transaction.sign("eth-1", {} as never);
      },
    );

    mountHook();

    walletKitListeners.get("session_request")?.({
      topic: "topic-1",
      id: 10,
      params: {
        chainId: "eip155:1",
        request: { method: "personal_sign", params: [] },
      },
      verifyContext: {},
    });
    await waitFor(() => {
      expect(mockedHandleEIP155Request).toHaveBeenCalled();
    });

    walletKitListeners.get("session_delete")?.({ id: 1, topic: "topic-1" });
    prepared();

    await waitFor(() => {
      expect(request).toHaveBeenCalledWith("custom.signature.cancel", {
        requestGroupId: "topic-1",
      });
    });
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(sign).not.toHaveBeenCalled();
    expect(enqueueSnackbar).not.toHaveBeenCalled();
    expect(mockedRejectRequest).not.toHaveBeenCalled();
    expect(window.open).not.toHaveBeenCalled();
  });

  it("stays silent when the reply of a signature completed after the session deletion fails", async () => {
    let signed!: () => void;
    const signature = new Promise<void>((resolve) => {
      signed = resolve;
    });
    mockedHandleEIP155Request.mockImplementation(async () => {
      await signature;
      throw new Error("No matching key. session topic doesn't exist");
    });

    mountHook();

    walletKitListeners.get("session_request")?.({
      topic: "topic-1",
      id: 10,
      params: {
        chainId: "eip155:1",
        request: { method: "personal_sign", params: [] },
      },
      verifyContext: {},
    });
    await waitFor(() => {
      expect(mockedHandleEIP155Request).toHaveBeenCalled();
    });

    walletKitListeners.get("session_delete")?.({ id: 1, topic: "topic-1" });
    signed();

    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(enqueueSnackbar).not.toHaveBeenCalled();
    expect(mockedRejectRequest).not.toHaveBeenCalled();
    expect(window.open).not.toHaveBeenCalled();
  });

  it("stays silent when Ledger Wallet cancelled the request of a disconnected dApp", async () => {
    const cancelled = new Error("The Live App cancelled the sign request");
    cancelled.name = "SignatureRequestCancelled";
    mockedHandleEIP155Request.mockRejectedValue(cancelled);

    mountHook();

    walletKitListeners.get("session_request")?.({
      topic: "topic-1",
      id: 10,
      params: {
        chainId: "eip155:1",
        request: { method: "personal_sign", params: [] },
      },
      verifyContext: {},
    });

    await waitFor(() => {
      expect(mockedHandleEIP155Request).toHaveBeenCalled();
    });
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(enqueueSnackbar).not.toHaveBeenCalled();
    expect(mockedRejectRequest).not.toHaveBeenCalled();
    expect(walletKitMock.respondSessionRequest).not.toHaveBeenCalled();
    expect(window.open).not.toHaveBeenCalled();
    expect(analyticsTrackMock).toHaveBeenLastCalledWith(
      "sign_request_failed",
      expect.objectContaining({
        request_id: 10,
        response_message: "user_disconnected",
        response_code: 6000,
      }),
    );
  });

  it("tracks the request of a deleted session as failed by the dApp disconnection", async () => {
    store.set(walletAPIClientAtom as never, {
      request: vi.fn().mockResolvedValue({ cancelled: 0 }),
    });
    mockedHandleEIP155Request.mockRejectedValue(new Error("No matching key"));

    mountHook();

    walletKitListeners.get("session_delete")?.({ id: 1, topic: "topic-1" });
    walletKitListeners.get("session_request")?.({
      topic: "topic-1",
      id: 11,
      params: {
        chainId: "eip155:1",
        request: { method: "personal_sign", params: [] },
      },
      verifyContext: {},
    });

    await waitFor(() => {
      expect(analyticsTrackMock).toHaveBeenLastCalledWith(
        "sign_request_failed",
        expect.objectContaining({
          request_id: 11,
          response_message: "user_disconnected",
          response_code: 6000,
        }),
      );
    });
    expect(enqueueSnackbar).not.toHaveBeenCalled();
    expect(walletKitMock.respondSessionRequest).not.toHaveBeenCalled();
  });

  it("does not open a Ledger Wallet deeplink provided as dApp redirect", async () => {
    mockedHandleEIP155Request.mockRejectedValue(new ZodError([]));
    walletKitMock.engine.signClient.session.get.mockReturnValue({
      ...sessionRecord,
      peer: {
        metadata: {
          ...sessionRecord.peer.metadata,
          redirect: { universal: "ledgerwallet://discover/foo" },
        },
      },
    });

    mountHook();

    walletKitListeners.get("session_request")?.({
      topic: "topic-1",
      id: 10,
      params: {
        chainId: "eip155:1",
        request: { method: "personal_sign", params: [] },
      },
      verifyContext: {},
    });

    await waitFor(() => {
      expect(mockedRejectRequest).toHaveBeenCalled();
      expect(store.get(showBackToBrowserModalAtom as never)).toBe(true);
    });
    expect(window.open).not.toHaveBeenCalled();
  });

  it("stores the one-click auth payload and navigates to the auth screen", async () => {
    mountHook();

    const payload = {
      topic: "topic-1",
      verifyContext: { verified: { origin: "https://app.example" } },
      params: {
        authPayload: {
          chains: ["eip155:1"],
          methods: ["personal_sign"],
        },
      },
    };

    walletKitListeners.get("session_authenticate")?.(payload);

    await waitFor(() => {
      expect(store.get(oneClickAuthPayloadAtom as never)).toEqual(payload);
      const lastCall = navigateMock.mock.calls.at(-1)?.[0] as
        | { to?: string }
        | undefined;
      expect(lastCall).toEqual(
        expect.objectContaining({ to: "/oneclickauth" }),
      );
    });
  });

  it("clears the verdict of a completed auth request whose id is reused without verify context", () => {
    // Verdict left by a completed SCAM auth request with the same id
    store.set(verifyContextByRequestAtom, {
      "auth:7": { verified: { isScam: true } } as never,
    });
    walletKitMock.engine.signClient.auth.requests.keys = [7];
    mountHook();

    walletKitListeners.get("session_authenticate")?.({
      id: 7,
      topic: "topic-1",
      params: { authPayload: { chains: ["eip155:1"], methods: [] } },
    });

    expect(store.get(verifyContextByRequestAtom)).toEqual({});
  });

  describe("proposal_expire", () => {
    it("keeps walletKit listeners registered and uses the latest track after track changes", () => {
      const { rerender } = mountHook();
      const registrations = walletKitMock.on.mock.calls.length;
      const latestTrackMock = vi.fn();
      mockedUseAnalytics.mockReturnValue({
        track: latestTrackMock,
        page: vi.fn(),
      });

      rerender();
      walletKitListeners.get("proposal_expire")?.({ id: 12 });

      expect(walletKitMock.on).toHaveBeenCalledTimes(registrations);
      expect(walletKitMock.off).not.toHaveBeenCalled();
      expect(analyticsTrackMock).not.toHaveBeenCalled();
      expect(latestTrackMock).toHaveBeenCalledWith("session_proposal_expired", {
        proposal_id: 12,
        dapp: undefined,
        url: undefined,
      });
    });

    it("tracks session_proposal_expired without dApp metadata for an unknown id", () => {
      mountHook();

      walletKitListeners.get("proposal_expire")?.({ id: 12 });

      expect(analyticsTrackMock).toHaveBeenCalledWith(
        "session_proposal_expired",
        { proposal_id: 12, dapp: undefined, url: undefined },
      );
    });

    it("tracks session_proposal_expired with the metadata received in session_proposal, once", () => {
      mountHook();

      walletKitListeners.get("session_proposal")?.({
        id: 12,
        params: {
          pairingTopic: "pairing-topic",
          proposer: { metadata: pendingProposal.proposer.metadata },
        },
        verifyContext: {},
      });
      walletKitListeners.get("proposal_expire")?.({ id: 12 });
      walletKitListeners.get("proposal_expire")?.({ id: 12 });

      expect(analyticsTrackMock.mock.calls).toEqual([
        [
          "session_proposal_expired",
          {
            proposal_id: 12,
            dapp: "React App",
            url: "https://react-app.walletconnect.com",
          },
        ],
        [
          "session_proposal_expired",
          { proposal_id: 12, dapp: undefined, url: undefined },
        ],
      ]);
    });

    it("tracks session_proposal_expired with the metadata of a proposal stored before the app started", () => {
      walletKitMock.engine.signClient.proposal.getAll.mockReturnValue([
        {
          ...pendingProposal,
          proposer: { ...pendingProposal.proposer, publicKey: "key" },
        },
      ]);
      mountHook();

      walletKitListeners.get("proposal_expire")?.({ id: 12 });

      expect(analyticsTrackMock).toHaveBeenCalledWith(
        "session_proposal_expired",
        {
          proposal_id: 12,
          dapp: "React App",
          url: "https://react-app.walletconnect.com",
        },
      );
    });

    it("drops the metadata of proposals the SDK no longer holds when a new proposal arrives", () => {
      walletKitMock.engine.signClient.proposal.getAll.mockReturnValue([
        pendingProposal,
      ]);
      mountHook();
      walletKitMock.engine.signClient.proposal.keys = [13];

      walletKitListeners.get("session_proposal")?.({
        id: 13,
        params: {
          pairingTopic: "pairing-topic",
          proposer: {
            metadata: { name: "Other App", url: "https://other.app" },
          },
        },
        verifyContext: {},
      });
      walletKitListeners.get("proposal_expire")?.({ id: 12 });
      walletKitListeners.get("proposal_expire")?.({ id: 13 });

      expect(analyticsTrackMock.mock.calls).toEqual([
        [
          "session_proposal_expired",
          { proposal_id: 12, dapp: undefined, url: undefined },
        ],
        [
          "session_proposal_expired",
          { proposal_id: 13, dapp: "Other App", url: "https://other.app" },
        ],
      ]);
    });
  });

  describe("sign request analytics", () => {
    const signRequest = {
      topic: "topic-1",
      id: 30,
      params: {
        chainId: "eip155:1",
        request: { method: "personal_sign", params: [] },
      },
      verifyContext: {},
    };
    const requestProperties = {
      dapp: "React App",
      url: "https://react-app.walletconnect.com",
      network: "eip155:1",
      method: "personal_sign",
      request_id: 30,
      entry: "unknown",
      flow_id: undefined,
    };
    type EIP155Args = Parameters<typeof handleEIP155Request>;

    function emitSignRequest() {
      walletKitListeners.get("session_request")?.(signRequest);
    }

    function sentAnalyticsEvents() {
      return analyticsTrackMock.mock.calls.map(([eventName]) => eventName);
    }

    it("tracks the received request and its success", async () => {
      mockedHandleEIP155Request.mockImplementation(
        async (...[, topic, id, , , , walletKit]: EIP155Args) => {
          await walletKit.respondSessionRequest({
            topic,
            response: { id, jsonrpc: "2.0", result: "0xsigned" },
          });
        },
      );
      mountHook();

      emitSignRequest();

      await waitFor(() => {
        expect(analyticsTrackMock).toHaveBeenCalledWith(
          "sign_request_succeeded",
          requestProperties,
        );
      });
      expect(analyticsTrackMock).toHaveBeenNthCalledWith(
        1,
        "sign_request_received",
        requestProperties,
      );
      expect(sentAnalyticsEvents()).toEqual([
        "sign_request_received",
        "sign_request_succeeded",
      ]);
      expect(walletKitMock.respondSessionRequest).toHaveBeenCalledWith({
        topic: "topic-1",
        response: { id: 30, jsonrpc: "2.0", result: "0xsigned" },
      });
    });

    it("tracks a request the user rejected", async () => {
      mockedHandleEIP155Request.mockImplementation(
        async (...[, topic, id, , , , walletKit]: EIP155Args) => {
          await rejectRequest(walletKit, topic, id, Errors.userDecline);
        },
      );
      mountHook();

      emitSignRequest();

      await waitFor(() => {
        expect(analyticsTrackMock).toHaveBeenCalledWith("sign_request_failed", {
          ...requestProperties,
          response_message: "user_rejected",
          response_code: 5000,
        });
      });
      expect(sentAnalyticsEvents()).toEqual([
        "sign_request_received",
        "sign_request_failed",
      ]);
    });

    it("tracks a request on an unsupported chain", async () => {
      mountHook();

      walletKitListeners.get("session_request")?.({
        ...signRequest,
        params: {
          chainId: "cosmos:1",
          request: { method: "cosmos_signAmino", params: {} },
        },
      });

      await waitFor(() => {
        expect(analyticsTrackMock).toHaveBeenCalledWith("sign_request_failed", {
          ...requestProperties,
          network: "cosmos:1",
          method: "cosmos_signAmino",
          response_message: "unsupported_chains",
          response_code: 5100,
        });
      });
    });

    it("does not track a non-signing request that fails", async () => {
      mountHook();

      walletKitListeners.get("session_request")?.({
        ...signRequest,
        params: {
          chainId: "cosmos:1",
          request: { method: "cosmos_getAccounts", params: {} },
        },
      });

      await waitFor(() => {
        expect(mockedRejectRequest).toHaveBeenCalled();
      });
      expect(analyticsTrackMock).not.toHaveBeenCalled();
    });

    it("does not track a non-signing request that expires", async () => {
      mockedHandleEIP155Request.mockReturnValue(new Promise(() => undefined));
      mountHook();

      walletKitListeners.get("session_request")?.({
        ...signRequest,
        params: {
          chainId: "eip155:1",
          request: { method: "eth_accounts", params: [] },
        },
      });
      await waitFor(() => {
        expect(mockedHandleEIP155Request).toHaveBeenCalled();
      });
      walletKitListeners.get("session_request_expire")?.({ id: 30 });

      expect(analyticsTrackMock).not.toHaveBeenCalled();
    });

    it("tracks a handler error with its error name", async () => {
      mockedHandleEIP155Request.mockRejectedValue(new Error("Device locked"));
      mountHook();

      emitSignRequest();

      await waitFor(() => {
        expect(analyticsTrackMock).toHaveBeenCalledWith("sign_request_failed", {
          ...requestProperties,
          response_message: "transaction_declined",
          response_code: 5000,
          error: "unknown",
        });
      });
      expect(sentAnalyticsEvents()).toEqual([
        "sign_request_received",
        "sign_request_failed",
      ]);
    });

    it("tracks a request blocked by request validation", async () => {
      mockedHandleEIP155Request.mockRejectedValue(new ZodError([]));
      mountHook();

      emitSignRequest();

      await waitFor(() => {
        expect(analyticsTrackMock).toHaveBeenCalledWith("sign_request_failed", {
          ...requestProperties,
          response_message: "transaction_declined",
          response_code: 5000,
          error: "ZodError",
        });
      });
    });

    it("does not track addresses contained in a handler error message", async () => {
      const pubkey = "7xKXtg2CW87d97TXJSDpbD5jBkheTqA83TZRuJosgAsU";
      const address = "9WzDXwBbmkg8ZTbNMqUxvQRAyrZzDsGYdLVL9zYtAWWM";
      const errorMessage = `The provided pubkey ${pubkey} does not match the account address ${address} found in the transaction`;
      mockedHandleEIP155Request.mockRejectedValue(new Error(errorMessage));
      mountHook();

      emitSignRequest();

      await waitFor(() => {
        expect(analyticsTrackMock).toHaveBeenCalledWith("sign_request_failed", {
          ...requestProperties,
          response_message: "transaction_declined",
          response_code: 5000,
          error: "unknown",
        });
      });
      const analyticsPayload = JSON.stringify(analyticsTrackMock.mock.calls);
      expect(analyticsPayload).not.toContain(pubkey);
      expect(analyticsPayload).not.toContain(address);
      expect(vi.mocked(enqueueSnackbar)).toHaveBeenCalledWith(
        errorMessage,
        expect.anything(),
      );
    });

    it("tracks only the first outcome when a handler fails after responding", async () => {
      mockedHandleEIP155Request.mockImplementation(
        async (...[, topic, id, , , , walletKit]: EIP155Args) => {
          await acceptRequest(walletKit, topic, id, "0xsigned");
          throw new Error("Redirect failed");
        },
      );
      mountHook();

      emitSignRequest();

      await waitFor(() => {
        expect(mockedRejectRequest).toHaveBeenCalled();
      });
      expect(sentAnalyticsEvents()).toEqual([
        "sign_request_received",
        "sign_request_succeeded",
      ]);
    });

    it("tracks the expiry of a pending request", async () => {
      mockedHandleEIP155Request.mockReturnValue(new Promise(() => undefined));
      mountHook();

      emitSignRequest();
      walletKitListeners.get("session_request_expire")?.({ id: 30 });

      await waitFor(() => {
        expect(analyticsTrackMock).toHaveBeenCalledWith(
          "sign_request_expired",
          requestProperties,
        );
      });
    });

    it("tracks a disconnection once when the session is deleted during signing", async () => {
      mockedHandleEIP155Request.mockReturnValue(new Promise(() => undefined));
      mountHook();

      emitSignRequest();
      walletKitListeners.get("session_delete")?.({ id: 1, topic: "topic-1" });
      walletKitListeners.get("session_request_expire")?.({ id: 30 });

      await waitFor(() => {
        expect(sentAnalyticsEvents()).toEqual([
          "sign_request_received",
          "sign_request_failed",
        ]);
      });
      expect(analyticsTrackMock).toHaveBeenLastCalledWith(
        "sign_request_failed",
        {
          ...requestProperties,
          response_message: "user_disconnected",
          response_code: 6000,
        },
      );
    });

    it("tracks the expiry of a pending request after a rerender", async () => {
      mockedHandleEIP155Request.mockReturnValue(new Promise(() => undefined));
      const { rerender } = mountHook();

      emitSignRequest();
      rerender();
      walletKitListeners.get("session_request_expire")?.({ id: 30 });

      await waitFor(() => {
        expect(sentAnalyticsEvents()).toEqual([
          "sign_request_received",
          "sign_request_expired",
        ]);
      });
    });

    it("does not track the expiry of a request received before the app started", () => {
      mountHook();

      walletKitListeners.get("session_request_expire")?.({ id: 99 });

      expect(analyticsTrackMock).not.toHaveBeenCalled();
    });

    it("tracks a request whose session is unknown without dApp details", async () => {
      walletKitMock.engine.signClient.session.get.mockReturnValue(undefined);
      mountHook();

      emitSignRequest();

      expect(analyticsTrackMock).toHaveBeenCalledWith("sign_request_received", {
        ...requestProperties,
        dapp: undefined,
        url: undefined,
      });
      await waitFor(() => {
        expect(mockedHandleEIP155Request).toHaveBeenCalled();
      });
    });

    it("tracks the connection entry and flow id of the session pairing", async () => {
      walletKitMock.engine.signClient.session.get.mockReturnValue({
        ...sessionRecord,
        pairingTopic: "pairing-topic",
      } as typeof sessionRecord);
      store.set(connectionEntriesAtom, { "pairing-topic": "scan" });
      mountHook();

      emitSignRequest();

      expect(analyticsTrackMock).toHaveBeenCalledWith("sign_request_received", {
        ...requestProperties,
        entry: "scan",
        flow_id: "pairing-topic",
      });
      await waitFor(() => {
        expect(mockedHandleEIP155Request).toHaveBeenCalled();
      });
    });

    it("tracks with the latest analytics context after a rerender", async () => {
      mockedHandleEIP155Request.mockReturnValue(new Promise(() => undefined));
      const { rerender } = mountHook();
      const latestTrackMock = vi.fn<TrackEvent>();
      mockedUseAnalytics.mockReturnValue({
        track: latestTrackMock,
        page: vi.fn(),
      });
      rerender();

      emitSignRequest();

      await waitFor(() => {
        expect(latestTrackMock).toHaveBeenCalledWith(
          "sign_request_received",
          requestProperties,
        );
      });
      expect(analyticsTrackMock).not.toHaveBeenCalled();
    });

    it("still handles and answers the request when analytics throws", async () => {
      const consoleError = vi
        .spyOn(console, "error")
        .mockImplementation(() => undefined);
      analyticsTrackMock.mockImplementation(() => {
        throw new Error("Analytics unavailable");
      });
      mockedHandleEIP155Request.mockImplementation(
        async (...[, topic, id, , , , walletKit]: EIP155Args) => {
          await acceptRequest(walletKit, topic, id, "0xsigned");
        },
      );
      mountHook();

      emitSignRequest();

      await waitFor(() => {
        expect(walletKitMock.respondSessionRequest).toHaveBeenCalledWith({
          topic: "topic-1",
          response: { id: 30, jsonrpc: "2.0", result: "0xsigned" },
        });
      });
      expect(analyticsTrackMock).toHaveBeenCalledTimes(2);
      expect(mockedRejectRequest).not.toHaveBeenCalled();
      consoleError.mockRestore();
    });

    it("stops listening to request expiries on unmount", () => {
      const { unmount } = mountHook();
      const onExpire = walletKitListeners.get("session_request_expire");

      unmount();

      expect(walletKitMock.off).toHaveBeenCalledWith(
        "session_request_expire",
        onExpire,
      );
    });
  });
});
