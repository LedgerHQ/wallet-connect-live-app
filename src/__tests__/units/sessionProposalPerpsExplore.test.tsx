import { beforeEach, describe, expect, it, vi } from "vitest";
import { queryClient, render, screen } from "@/tests/test.utils";
import userEvent from "@testing-library/user-event";
import sessionProposal from "@/data/mocks/sessionProposal.example.json";
import { ProposalTypes } from "@walletconnect/types";
import { getDefaultStore } from "jotai";
import SessionProposal from "@/components/screens/SessionProposal";
import { perpsRedirectDismissedAtom } from "@/components/screens/sessionProposal/PerpsRedirect/usePerpsRedirectViewModel";

// Ledger Wallet answers the feature flags and the deeplink; geoblocking is its job, behind the deeplink.
const request = vi.hoisted(() => vi.fn());
const proposalActions = vi.hoisted(() => ({
  handleClose: vi.fn(),
  approveSession: vi.fn(),
  approveSessionAuthenticate: vi.fn(),
  rejectSession: vi.fn(),
  rejectSessionAuthenticate: vi.fn(),
  navigateToHome: vi.fn(),
}));

vi.mock("@/hooks/useVerification", () => ({ default: () => "VALID" }));

vi.mock("@/hooks/useAnalytics", () => ({
  default: () => ({ page: vi.fn(), track: vi.fn() }),
}));

vi.mock("@/hooks/useProposal/useProposal", () => ({
  useProposal: () => ({
    ...proposalActions,
    handleClick: vi.fn(),
    accounts: [],
    selectedAccounts: ["eth-1"],
    approvedChains: [],
    addNewAccounts: vi.fn(),
  }),
}));

vi.mock("@/hooks/useProposal/util", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/hooks/useProposal/util")>()),
  formatAccountsByChain: () => [
    {
      chain: "eip155:1",
      displayName: "Ethereum",
      isSupported: true,
      isRequired: true,
      accounts: [{ id: "eth-1", currency: "ethereum", address: "0x111" }],
    },
  ],
}));

vi.mock("@/components/screens/sessionProposal/ChainRow", () => ({
  ChainRow: () => null,
}));

vi.mock("@/components/screens/sessionProposal/AccountRow", () => ({
  AccountRow: () => null,
}));

vi.mock("@/store/wallet-api.store", async (importOriginal) => {
  const { atom } = await import("jotai");
  return {
    ...(await importOriginal<typeof import("@/store/wallet-api.store")>()),
    walletAPIClientAtom: atom({ request }),
    walletCurrenciesByIdAtom: atom({}),
    walletInfoAtom: atom({
      wallet: { name: "ledger-live-desktop", version: "2.127.0" },
      tracking: false,
    }),
    walletCapabilitiesAtom: atom([]),
  };
});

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

function givenRedirect(variant: "banner" | "modal") {
  request.mockImplementation((method: string) =>
    method === "custom.featureFlags.get"
      ? Promise.resolve({
          features: {
            ptxPerpsWalletConnectRedirect: {
              enabled: true,
              params: { variant, dappDomains: ["app.hyperliquid.xyz"] },
            },
            ptxPerpsLiveApp: { enabled: true },
          },
        })
      : Promise.resolve(undefined),
  );
}

describe("SessionProposal perps redirect Explore", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    queryClient.clear();
    getDefaultStore().set(perpsRedirectDismissedAtom, false);
  });

  it.each([
    ["banner", "perpsRedirect.banner.cta"],
    ["modal", "perpsRedirect.dialog.cta"],
  ] as const)(
    "opens perps from the %s and leaves the proposal open",
    async (variant, cta) => {
      givenRedirect(variant);
      render(<SessionProposal proposal={hyperliquidProposal} />);

      await userEvent.click(await screen.findByRole("button", { name: cta }));

      expect(request).toHaveBeenCalledWith("custom.deeplink.open", {
        url: "ledgerwallet://perps",
      });
      // Product decision (LIVE-42473): the user may come back and connect Hyperliquid anyway.
      Object.values(proposalActions).forEach((action) =>
        expect(action).not.toHaveBeenCalled(),
      );
      expect(
        screen.getByRole("button", { name: "sessionProposal.reject" }),
      ).toBeEnabled();
      expect(
        screen.getByRole("button", { name: "sessionProposal.connect" }),
      ).toBeEnabled();
    },
  );
});
