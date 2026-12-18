import { describe, expect, it, vi } from "vitest";
import { render, screen, within } from "@/tests/test.utils";
import userEvent from "@testing-library/user-event";
import sessionProposal from "@/data/mocks/sessionProposal.example.json";
import { ProposalTypes } from "@walletconnect/types";
import SessionProposal from "@/components/screens/SessionProposal";
import { usePerpsRedirectViewModel } from "@/components/screens/sessionProposal/PerpsRedirect/usePerpsRedirectViewModel";

vi.mock(
  "@/components/screens/sessionProposal/PerpsRedirect/usePerpsRedirectViewModel",
  () => ({ usePerpsRedirectViewModel: vi.fn() }),
);

vi.mock("@/hooks/useVerification", () => ({ default: () => "VALID" }));

vi.mock("@/hooks/useAnalytics", () => ({
  default: () => ({ page: vi.fn(), track: vi.fn() }),
}));

vi.mock("@/hooks/useProposal/useProposal", () => ({
  useProposal: () => ({
    handleClick: vi.fn(),
    handleClose: vi.fn(),
    approveSession: vi.fn(),
    approveSessionAuthenticate: vi.fn(),
    rejectSession: vi.fn(),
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
    walletCurrenciesByIdAtom: atom({}),
    walletInfoAtom: atom({
      wallet: { name: "ledger-live-desktop", version: "2.127.0" },
      tracking: false,
    }),
    walletCapabilitiesAtom: atom([]),
  };
});

const proposal = sessionProposal as ProposalTypes.Struct;
const mockedViewModel = vi.mocked(usePerpsRedirectViewModel);

function givenRedirect(
  variant: "banner" | "modal" | null,
  exploreFailed = false,
) {
  const redirect = {
    variant,
    exploreFailed,
    onDismiss: vi.fn(),
    onExplore: vi.fn(),
  };
  mockedViewModel.mockReturnValue(redirect);
  return redirect;
}

describe("SessionProposal perps redirect", () => {
  it("shows the banner and opens perps on Explore", async () => {
    const { onExplore } = givenRedirect("banner");
    render(<SessionProposal proposal={proposal} />);

    expect(screen.getByTestId("perps-redirect-banner")).toHaveClass("lumen");
    expect(screen.queryByTestId("perps-redirect-dialog")).toBeNull();
    expect(screen.queryByRole("alert")).toBeNull();

    await userEvent.click(
      screen.getByRole("button", { name: "perpsRedirect.banner.cta" }),
    );
    expect(onExplore).toHaveBeenCalledTimes(1);
  });

  it("shows the modal and opens perps on Explore", async () => {
    const { onExplore } = givenRedirect("modal");
    render(<SessionProposal proposal={proposal} />);

    expect(
      await screen.findByTestId("perps-redirect-dialog"),
    ).toBeInTheDocument();
    expect(screen.queryByTestId("perps-redirect-banner")).toBeNull();
    expect(
      screen.getByRole("dialog", { name: "perpsRedirect.dialog.title" }),
    ).toHaveAccessibleDescription("perpsRedirect.dialog.description");
    // Portaled outside the page, so it needs its own Lumen reset scope.
    expect(screen.getByTestId("perps-redirect-dialog")).toHaveClass("lumen");

    await userEvent.click(
      screen.getByRole("button", { name: "perpsRedirect.dialog.cta" }),
    );
    expect(onExplore).toHaveBeenCalledTimes(1);
  });

  it("reports a failed Explore on the banner and lets the user retry", async () => {
    const { onExplore } = givenRedirect("banner", true);
    render(<SessionProposal proposal={proposal} />);

    expect(screen.getByRole("alert")).toHaveTextContent(
      "perpsRedirect.exploreError",
    );

    await userEvent.click(
      screen.getByRole("button", { name: "perpsRedirect.banner.cta" }),
    );
    expect(onExplore).toHaveBeenCalledTimes(1);
  });

  it("reports a failed Explore in the modal and lets the user retry", async () => {
    const { onExplore } = givenRedirect("modal", true);
    render(<SessionProposal proposal={proposal} />);

    const dialog = await screen.findByTestId("perps-redirect-dialog");
    expect(within(dialog).getByRole("alert")).toHaveTextContent(
      "perpsRedirect.exploreError",
    );

    await userEvent.click(
      screen.getByRole("button", { name: "perpsRedirect.dialog.cta" }),
    );
    expect(onExplore).toHaveBeenCalledTimes(1);
  });

  it("dismisses the modal with Escape", async () => {
    const { onDismiss } = givenRedirect("modal");
    render(<SessionProposal proposal={proposal} />);

    await screen.findByTestId("perps-redirect-dialog");
    await userEvent.keyboard("{Escape}");

    expect(onDismiss).toHaveBeenCalled();
  });

  it("shows neither when the dApp is not redirected", () => {
    givenRedirect(null);
    render(<SessionProposal proposal={proposal} />);

    expect(screen.queryByTestId("perps-redirect-banner")).toBeNull();
    expect(screen.queryByTestId("perps-redirect-dialog")).toBeNull();
  });
});
