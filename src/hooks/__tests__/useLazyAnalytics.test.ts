import { createHookWrapper } from "@/tests/hook-test.utils";
import { renderHook, waitFor } from "@/tests/test.utils";
import type { IWalletKit } from "@reown/walletkit";
import { createStore } from "jotai";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const { track, walletInfo, userId } = vi.hoisted(() => ({
  track: vi.fn(),
  walletInfo: {
    current: (): Promise<unknown> =>
      Promise.resolve({
        tracking: false,
        wallet: { name: "ledger-live-desktop", version: "1.0.0" },
      }),
  },
  userId: { current: (): Promise<string> => Promise.resolve("user-id") },
}));

vi.mock("@segment/analytics-next", () => ({
  AnalyticsBrowser: vi.fn(() => ({
    identify: vi.fn(),
    track,
    page: vi.fn(),
    load: vi.fn(),
  })),
}));

vi.mock("@/store/wallet-api.store", async () => {
  const { atom } = await import("jotai");
  return {
    walletInfoAtom: atom(() => walletInfo.current()),
    walletUserIdAtom: atom(() => userId.current()),
  };
});

vi.mock("@/store/walletKit.store", async () => {
  const { atom } = await import("jotai");
  return { walletKitAtom: atom({}) };
});

const { default: useLazyAnalytics } = await import("../useLazyAnalytics");

const MAC_UA =
  "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Electron/31.0.0 Safari/537.36";

const getAll = vi.fn<() => unknown[]>();
const walletKit = {
  engine: { signClient: { session: { getAll } } },
} as unknown as IWalletKit;

function renderUseLazyAnalytics() {
  return renderHook(() => useLazyAnalytics(walletKit), {
    wrapper: createHookWrapper(createStore()),
  });
}

describe("useLazyAnalytics", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    getAll.mockReturnValue([{}, {}]);
    vi.spyOn(navigator, "userAgent", "get").mockReturnValue(MAC_UA);
    walletInfo.current = () =>
      Promise.resolve({
        tracking: false,
        wallet: { name: "ledger-live-desktop", version: "1.0.0" },
      });
    userId.current = () => Promise.resolve("user-id");
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("tracks the event with the user properties computed at call time", async () => {
    const { result } = renderUseLazyAnalytics();

    result.current.track("session_proposal_expired", { proposal_id: 12 });

    await waitFor(() => expect(track).toHaveBeenCalledTimes(1));
    expect(track).toHaveBeenCalledWith(
      "session_proposal_expired",
      {
        sessionsConnected: 2,
        live_app: "Wallet Connect v2",
        live_app_version: import.meta.env.VITE_APP_VERSION,
        userId: "user-id",
        platform: "desktop",
        osType: "Darwin",
        proposal_id: 12,
      },
      { ip: "0.0.0.0" },
    );
  });

  it("reads the live sessions count on each call", async () => {
    const { result } = renderUseLazyAnalytics();

    result.current.track("first");
    await waitFor(() => expect(track).toHaveBeenCalledTimes(1));
    getAll.mockReturnValue([{}, {}, {}]);
    result.current.track("second");
    await waitFor(() => expect(track).toHaveBeenCalledTimes(2));

    expect(track).toHaveBeenNthCalledWith(
      1,
      "first",
      expect.objectContaining({ sessionsConnected: 2 }),
      { ip: "0.0.0.0" },
    );
    expect(track).toHaveBeenNthCalledWith(
      2,
      "second",
      expect.objectContaining({ sessionsConnected: 3 }),
      { ip: "0.0.0.0" },
    );
  });

  it("lets the event properties override the user properties", async () => {
    const { result } = renderUseLazyAnalytics();

    result.current.track("event", { userId: "other" });

    await waitFor(() => expect(track).toHaveBeenCalledTimes(1));
    expect(track).toHaveBeenCalledWith(
      "event",
      expect.objectContaining({ userId: "other" }),
      { ip: "0.0.0.0" },
    );
  });

  it("keeps the same function identity across rerenders", () => {
    const { result, rerender } = renderUseLazyAnalytics();
    const first = result.current.track;

    rerender();

    expect(result.current.track).toBe(first);
  });

  it("logs and swallows a failure to resolve the user id", async () => {
    const consoleError = vi
      .spyOn(console, "error")
      .mockImplementation(() => undefined);
    const failure = new Error("no user id");
    userId.current = () => Promise.reject(failure);
    const { result } = renderUseLazyAnalytics();

    result.current.track("event");

    await waitFor(() =>
      expect(consoleError).toHaveBeenCalledWith(
        "Lazy analytics tracking failed",
        failure,
      ),
    );
    expect(track).not.toHaveBeenCalled();
  });
});
