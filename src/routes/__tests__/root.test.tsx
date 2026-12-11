import { render, screen, waitFor } from "@testing-library/react";
import { atom, useAtomValue } from "jotai";
import { useEffect } from "react";
import { describe, expect, it, vi } from "vitest";

const { listenersRegistered } = vi.hoisted(() => ({
  listenersRegistered: vi.fn(),
}));

const pendingAtom = atom(() => new Promise<never>(() => undefined));

vi.mock("@tanstack/react-router", () => ({
  createRootRoute: (options: { component: () => React.ReactNode }) => ({
    ...options,
    useSearch: () => ({ lang: "en", theme: "dark" }),
  }),
  Outlet: function PendingOutlet(): React.ReactNode {
    return useAtomValue(pendingAtom);
  },
}));

vi.mock("@/components/WalletConnectInit", () => ({
  WalletConnectInit: function WalletConnectInit() {
    useEffect(() => {
      listenersRegistered();
    }, []);
    return <div>wallet-connect-init</div>;
  },
}));

vi.mock("@/components/TanStackRouterDevtools", () => ({
  TanStackRouterDevtools: () => null,
}));

vi.mock("@tanstack/react-query-devtools", () => ({
  ReactQueryDevtools: () => null,
}));

vi.mock("@/store/wallet-api.store", () => ({ isInLedgerWallet: true }));

vi.mock("@/i18n", () => ({ default: { changeLanguage: vi.fn() } }));

const { rootRoute } = await import("../root");

describe("rootRoute", () => {
  it("registers the WalletConnect listeners while the outlet is suspended", async () => {
    const Root = (rootRoute as unknown as { component: () => React.ReactNode })
      .component;

    render(<Root />);

    await waitFor(() => expect(listenersRegistered).toHaveBeenCalledTimes(1));
    expect(screen.getByText("wallet-connect-init")).toBeTruthy();
  });
});
