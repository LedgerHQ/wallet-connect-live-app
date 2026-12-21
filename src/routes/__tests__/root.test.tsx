import { render, screen, waitFor } from "@testing-library/react";
import { atom } from "jotai";
import { describe, expect, it, vi } from "vitest";

const { walletKit, core, pageEvent } = vi.hoisted(() => ({
  walletKit: {
    on: vi.fn(),
    off: vi.fn(),
    getActiveSessions: vi.fn(() => ({})),
    engine: {
      signClient: {
        proposal: { getAll: vi.fn(() => []) },
        session: { getAll: vi.fn(() => []) },
      },
    },
  },
  core: {
    relayer: { connected: false, on: vi.fn(), off: vi.fn() },
  },
  pageEvent: vi.fn(),
}));

vi.mock("@/store/walletKit.store", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/store/walletKit.store")>()),
  coreAtom: atom(core),
  walletKitAtom: atom(() => Promise.resolve(walletKit)),
}));

vi.mock("@/store/wallet-api.store", () => ({
  isInLedgerWallet: true,
  isInLedgerWalletApp: true,
  walletAPIClientAtom: atom(null),
  walletInfoAtom: atom(() =>
    Promise.resolve({
      wallet: { name: "ledger-live-desktop", version: "1.0.0" },
      tracking: false,
    }),
  ),
  walletUserIdAtom: atom(() => new Promise<never>(() => undefined)),
  walletCapabilitiesAtom: atom<string[]>([]),
  transportAtom: atom(null),
  walletCurrenciesAtom: atom([]),
  walletCurrenciesByIdAtom: atom({}),
}));

vi.mock("@/hooks/useAccounts", () => ({
  default: vi.fn(() => ({ data: [] })),
}));

vi.mock("notistack", async (importOriginal) => ({
  ...(await importOriginal<typeof import("notistack")>()),
  enqueueSnackbar: vi.fn(),
}));

vi.mock("@/hooks/useAnalytics", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/hooks/useAnalytics")>();
  return {
    ...actual,
    default: function useAnalyticsSpy() {
      const analytics = actual.default();
      return {
        ...analytics,
        page: (...args: Parameters<typeof analytics.page>) => {
          pageEvent(...args);
          analytics.page(...args);
        },
      };
    },
  };
});

vi.mock("@tanstack/react-router", () => ({
  createRootRoute: (options: { component: () => React.ReactNode }) => ({
    ...options,
    useSearch: () => ({ lang: "en", theme: "dark" }),
  }),
  useNavigate: () => vi.fn(),
  Outlet: function SessionsScreen(): React.ReactNode {
    return <SessionsProbe />;
  },
}));

vi.mock("@/components/WalletConnectInit", async () => {
  const { default: useWalletConnect } = await import(
    "@/hooks/useWalletConnect"
  );
  return {
    WalletConnectInit: function WalletConnectInit() {
      useWalletConnect();
      return <div>wallet-connect-init</div>;
    },
  };
});

vi.mock("@/components/TanStackRouterDevtools", () => ({
  TanStackRouterDevtools: () => null,
}));

vi.mock("@tanstack/react-query-devtools", () => ({
  ReactQueryDevtools: () => null,
}));

vi.mock("@/i18n", () => ({ default: { changeLanguage: vi.fn() } }));

const { default: useAnalytics } = await import("@/hooks/useAnalytics");

function SessionsProbe() {
  const analytics = useAnalytics();
  analytics.page("Wallet Connect Sessions");
  return <div>sessions-screen</div>;
}

const { rootRoute } = await import("../root");

describe("rootRoute", () => {
  it("renders the screen and registers the WalletConnect listeners while the analytics user id is pending", async () => {
    const Root = (rootRoute as unknown as { component: () => React.ReactNode })
      .component;

    render(<Root />);

    await waitFor(() =>
      expect(screen.getByText("sessions-screen")).toBeTruthy(),
    );
    await waitFor(() =>
      expect(walletKit.on).toHaveBeenCalledWith(
        "session_proposal",
        expect.any(Function),
      ),
    );
    expect(screen.getByText("wallet-connect-init")).toBeTruthy();
    expect(pageEvent).toHaveBeenCalledWith("Wallet Connect Sessions");
  });
});
