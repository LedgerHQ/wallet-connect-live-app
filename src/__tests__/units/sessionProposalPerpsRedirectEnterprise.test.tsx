import { describe, expect, it, vi } from "vitest";
import { act, render, screen } from "@/tests/test.utils";
import userEvent from "@testing-library/user-event";
import sessionProposal from "@/data/mocks/sessionProposal.example.json";
import { RpcError, RpcErrorCode } from "@ledgerhq/wallet-api-client";
import { ProposalTypes } from "@walletconnect/types";
import SessionProposal from "@/components/screens/SessionProposal";

const { request, approveSession, rejectSession } = vi.hoisted(() => ({
  request: vi.fn(),
  approveSession: vi.fn(() => Promise.resolve()),
  rejectSession: vi.fn(() => Promise.resolve()),
}));

vi.mock("@/hooks/useVerification", () => ({ default: () => "VALID" }));

vi.mock("@/hooks/useAnalytics", () => ({
  default: () => ({ page: vi.fn(), track: vi.fn() }),
}));

vi.mock("@/hooks/useProposal/useProposal", () => ({
  useProposal: () => ({
    handleClick: vi.fn(),
    handleClose: vi.fn(),
    approveSession,
    approveSessionAuthenticate: vi.fn(),
    rejectSession,
    rejectSessionAuthenticate: vi.fn(),
    accounts: [],
    selectedAccounts: ["eth-1"],
    approvedChains: [],
    addNewAccounts: vi.fn(),
    navigateToHome: vi.fn(),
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
      wallet: { name: "ledger-enterprise", version: "1.0.0" },
      tracking: false,
    }),
    walletCapabilitiesAtom: atom([]),
  };
});

// A Hyperliquid proposal: the one dApp the invitation would target on Ledger Wallet.
const proposal = {
  ...sessionProposal,
  proposer: {
    ...sessionProposal.proposer,
    metadata: {
      ...sessionProposal.proposer.metadata,
      url: "https://app.hyperliquid.xyz",
    },
  },
} as ProposalTypes.Struct;

describe("SessionProposal on Ledger Enterprise", () => {
  it("never asks for the perps invitation and keeps Connect and Reject usable", async () => {
    // Ledger Enterprise implements none of the custom handlers the invitation relies on.
    request.mockImplementation((method: string) =>
      method.startsWith("custom.")
        ? Promise.reject(
            new RpcError({
              code: RpcErrorCode.METHOD_NOT_FOUND,
              message: "method not found",
            }),
          )
        : Promise.resolve(undefined),
    );
    render(<SessionProposal proposal={proposal} />);

    const connect = await screen.findByRole("button", {
      name: "sessionProposal.connect",
    });
    const reject = screen.getByRole("button", {
      name: "sessionProposal.reject",
    });
    // Let the invitation query settle before checking that nothing shows.
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 0));
    });

    expect(screen.queryByTestId("perps-redirect-banner")).toBeNull();
    expect(screen.queryByTestId("perps-redirect-dialog")).toBeNull();

    expect(connect).toBeEnabled();
    await userEvent.click(connect);
    expect(approveSession).toHaveBeenCalledTimes(1);

    expect(reject).toBeEnabled();
    await userEvent.click(reject);
    expect(rejectSession).toHaveBeenCalledTimes(1);

    expect(request).not.toHaveBeenCalledWith(
      "custom.featureFlags.get",
      expect.anything(),
    );
    expect(request).not.toHaveBeenCalledWith(
      "custom.deeplink.open",
      expect.anything(),
    );
  });
});
