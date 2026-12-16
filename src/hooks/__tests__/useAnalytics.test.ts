import { createHookWrapper } from "@/tests/hook-test.utils";
import { renderHook, waitFor } from "@/tests/test.utils";
import type { IWalletKit } from "@reown/walletkit";
import { createStore } from "jotai";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const { identify, track, page, load, walletInfo, userId, captureException } =
  vi.hoisted(() => ({
    captureException: vi.fn(),
    identify: vi.fn(),
    track: vi.fn(),
    page: vi.fn(),
    load: vi.fn(),
    walletInfo: { current: { name: "ledger-live-desktop", tracking: true } },
    userId: { current: (): Promise<string> => Promise.resolve("user-id") },
  }));

vi.mock("@sentry/react", () => ({ captureException }));

vi.mock("@segment/analytics-next", () => ({
  AnalyticsBrowser: vi.fn(() => ({ identify, track, page, load })),
}));

vi.mock("@/store/wallet-api.store", async () => {
  const { atom } = await import("jotai");
  return {
    walletInfoAtom: atom(() =>
      Promise.resolve({
        tracking: walletInfo.current.tracking,
        wallet: { name: walletInfo.current.name, version: "1.0.0" },
      }),
    ),
    walletUserIdAtom: atom(() => userId.current()),
  };
});

vi.mock("@/store/walletKit.store", async () => {
  const { atom } = await import("jotai");
  return {
    walletKitAtom: atom({ getActiveSessions: () => ({ a: {}, b: {} }) }),
  };
});

vi.mock("../useSessions", () => ({
  useSessionsCount: vi.fn(() => 2),
}));

const { default: useAnalytics, trackEvent } = await import("../useAnalytics");
const { useSessionsCount } = await import("../useSessions");

const MAC_UA =
  "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Electron/31.0.0 Safari/537.36";
const IPHONE_UA =
  "Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148";

function renderUseAnalytics(
  walletName: string,
  userAgent: string,
  tracking = true,
) {
  walletInfo.current.name = walletName;
  walletInfo.current.tracking = tracking;
  vi.spyOn(navigator, "userAgent", "get").mockReturnValue(userAgent);
  const store = createStore();
  return renderHook(() => useAnalytics(), {
    wrapper: createHookWrapper(store),
  });
}

function flushPromises() {
  return new Promise((resolve) => setTimeout(resolve, 0));
}

const baseProperties = {
  sessionsConnected: 2,
  live_app: "Wallet Connect v2",
  live_app_version: import.meta.env.VITE_APP_VERSION,
  userId: "user-id",
};

const analyticsOptions = { ip: "0.0.0.0" };

describe("useAnalytics", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    load.mockReturnValue(undefined);
    walletInfo.current.name = "ledger-live-desktop";
    walletInfo.current.tracking = true;
    userId.current = () => Promise.resolve("user-id");
    vi.stubEnv("VITE_PUBLIC_SEGMENT_API_KEY_DESKTOP", "desktop-key");
    vi.stubEnv("VITE_PUBLIC_SEGMENT_API_KEY_MOBILE", "mobile-key");
  });

  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllEnvs();
  });

  it.each([
    ["ledger-live-desktop", "desktop-key"],
    ["ledger-live-mobile", "mobile-key"],
  ])(
    "loads segment for %s with its write key when tracking is enabled",
    async (walletName, writeKey) => {
      renderUseAnalytics(walletName, MAC_UA);

      await waitFor(() => expect(load).toHaveBeenCalledWith({ writeKey }));
    },
  );

  describe("when tracking is disabled", () => {
    it("neither loads segment nor sends anything", async () => {
      const { result } = renderUseAnalytics(
        "ledger-live-desktop",
        MAC_UA,
        false,
      );
      await waitFor(() => expect(result.current).not.toBeNull());

      result.current.track("button_clicked");
      result.current.page("Connect");
      await flushPromises();

      expect(load).not.toHaveBeenCalled();
      expect(identify).not.toHaveBeenCalled();
      expect(track).not.toHaveBeenCalled();
      expect(page).not.toHaveBeenCalled();
    });
    it("does not request the user id when the user id never resolves", async () => {
      const getUserId = vi.fn(() => new Promise<string>(() => undefined));
      userId.current = getUserId;
      const { result } = renderUseAnalytics(
        "ledger-live-desktop",
        MAC_UA,
        false,
      );
      await waitFor(() => expect(result.current).not.toBeNull());

      result.current.track("button_clicked");
      result.current.page("Connect");
      await flushPromises();

      expect(getUserId).not.toHaveBeenCalled();
      expect(track).not.toHaveBeenCalled();
      expect(page).not.toHaveBeenCalled();
    });
  });

  describe("when no write key is configured", () => {
    it("neither loads segment nor sends anything", async () => {
      vi.stubEnv("VITE_PUBLIC_SEGMENT_API_KEY_DESKTOP", "");
      const { result } = renderUseAnalytics("ledger-live-desktop", MAC_UA);
      await waitFor(() => expect(result.current).not.toBeNull());

      result.current.track("button_clicked");
      await flushPromises();

      expect(load).not.toHaveBeenCalled();
      expect(identify).not.toHaveBeenCalled();
      expect(track).not.toHaveBeenCalled();
    });

    it("does not send anything for wallets without a write key", async () => {
      const { result } = renderUseAnalytics("other-wallet", MAC_UA);
      await waitFor(() => expect(result.current).not.toBeNull());

      result.current.track("button_clicked");
      await flushPromises();

      expect(load).not.toHaveBeenCalled();
      expect(track).not.toHaveBeenCalled();
    });
  });

  describe("when segment fails to load", () => {
    it("reports the failure and sends nothing", async () => {
      const failure = new Error("blocked");
      load.mockRejectedValue(failure);
      const { result } = renderUseAnalytics("ledger-live-desktop", MAC_UA);
      await waitFor(() => expect(result.current).not.toBeNull());

      result.current.track("button_clicked");

      await waitFor(() =>
        expect(captureException).toHaveBeenCalledWith(failure),
      );
      await flushPromises();
      expect(track).not.toHaveBeenCalled();
    });
  });

  it("waits for the pending identification before sending an event", async () => {
    let resolveIdentify: () => void = () => undefined;
    identify.mockReturnValue(
      new Promise<void>((resolve) => {
        resolveIdentify = resolve;
      }),
    );
    const { result } = renderUseAnalytics("ledger-live-desktop", MAC_UA);
    await waitFor(() => expect(identify).toHaveBeenCalledTimes(1));

    result.current.track("button_clicked");
    result.current.page("Connect");
    await flushPromises();

    expect(track).not.toHaveBeenCalled();
    expect(page).not.toHaveBeenCalled();

    resolveIdentify();

    await waitFor(() => expect(track).toHaveBeenCalledTimes(1));
    expect(page).toHaveBeenCalledTimes(1);
    identify.mockReset();
  });

  it("does not suspend while the user id is pending and sends once it resolves", async () => {
    let resolveUserId: (id: string) => void = () => undefined;
    userId.current = () =>
      new Promise<string>((resolve) => {
        resolveUserId = resolve;
      });

    const { result } = renderUseAnalytics("ledger-live-desktop", MAC_UA);

    expect(result.current).not.toBeNull();
    result.current.track("button_clicked");
    result.current.page("Connect");
    await flushPromises();
    expect(track).not.toHaveBeenCalled();
    expect(page).not.toHaveBeenCalled();

    resolveUserId("user-id");

    await waitFor(() => expect(track).toHaveBeenCalledTimes(1));
    expect(page).toHaveBeenCalledTimes(1);
  });

  it("keeps the event order when the identity is refreshed between two events", async () => {
    const resolvers: (() => void)[] = [];
    identify.mockImplementation(
      () =>
        new Promise<void>((resolve) => {
          resolvers.push(resolve);
        }),
    );
    vi.mocked(useSessionsCount).mockReturnValue(2);
    const { result, rerender } = renderUseAnalytics(
      "ledger-live-desktop",
      MAC_UA,
    );
    await waitFor(() => expect(identify).toHaveBeenCalledTimes(1));

    result.current.track("A");
    vi.mocked(useSessionsCount).mockReturnValue(3);
    rerender();
    await flushPromises();
    result.current.track("B");
    await flushPromises();

    expect(identify).toHaveBeenCalledTimes(1);
    expect(track).not.toHaveBeenCalled();

    resolvers[0]();
    await waitFor(() => expect(identify).toHaveBeenCalledTimes(2));
    await flushPromises();
    expect(track.mock.calls.map((call: unknown[]) => call[0])).toEqual(["A"]);

    resolvers[1]();
    await waitFor(() => expect(track).toHaveBeenCalledTimes(2));
    expect(track.mock.calls.map((call: unknown[]) => call[0])).toEqual([
      "A",
      "B",
    ]);
    identify.mockReset();
    vi.mocked(useSessionsCount).mockReturnValue(2);
  });

  it("refreshes the identity even when the pending identification failed", async () => {
    identify.mockRejectedValueOnce(new Error("identify failed"));
    vi.mocked(useSessionsCount).mockReturnValue(2);
    const { rerender } = renderUseAnalytics("ledger-live-desktop", MAC_UA);
    await waitFor(() => expect(identify).toHaveBeenCalledTimes(1));
    await waitFor(() => expect(captureException).toHaveBeenCalledTimes(1));

    vi.mocked(useSessionsCount).mockReturnValue(3);
    rerender();

    await waitFor(() => expect(identify).toHaveBeenCalledTimes(2));
    identify.mockReset();
    vi.mocked(useSessionsCount).mockReturnValue(2);
  });

  it("chains a refresh after a pending identification that fails", async () => {
    let rejectFirst: (error: Error) => void = () => undefined;
    identify.mockReturnValueOnce(
      new Promise<void>((_, reject) => {
        rejectFirst = reject;
      }),
    );
    const { rerender } = renderUseAnalytics("ledger-live-desktop", MAC_UA);
    await waitFor(() => expect(identify).toHaveBeenCalledTimes(1));

    vi.mocked(useSessionsCount).mockReturnValue(3);
    rerender();
    await flushPromises();
    expect(identify).toHaveBeenCalledTimes(1);

    rejectFirst(new Error("identify failed"));

    await waitFor(() => expect(identify).toHaveBeenCalledTimes(2));
    identify.mockReset();
    vi.mocked(useSessionsCount).mockReturnValue(2);
  });

  it("reports a failure to identify the user", async () => {
    const failure = new Error("identify failed");
    identify.mockRejectedValue(failure);

    renderUseAnalytics("ledger-live-desktop", MAC_UA);

    await waitFor(() => expect(captureException).toHaveBeenCalledWith(failure));
    identify.mockReset();
  });

  it("reports a failure to send an event", async () => {
    const failure = new Error("send failed");
    track.mockImplementation(() => {
      throw failure;
    });
    const { result } = renderUseAnalytics("ledger-live-desktop", MAC_UA);
    await waitFor(() => expect(result.current).not.toBeNull());

    result.current.track("button_clicked");

    await waitFor(() => expect(captureException).toHaveBeenCalledWith(failure));
    track.mockReset();
  });

  describe("on Ledger Wallet Desktop", () => {
    const desktopProperties = {
      ...baseProperties,
      platform: "desktop",
      osType: "Darwin",
    };

    it("identifies the user with platform and osType", async () => {
      renderUseAnalytics("ledger-live-desktop", MAC_UA);

      await waitFor(() =>
        expect(identify).toHaveBeenCalledWith(
          "user-id",
          desktopProperties,
          analyticsOptions,
        ),
      );
    });

    it("tracks events with platform and osType", async () => {
      const { result } = renderUseAnalytics("ledger-live-desktop", MAC_UA);
      await waitFor(() => expect(result.current).not.toBeNull());

      result.current.track("button_clicked", { button: "connect" });

      await waitFor(() =>
        expect(track).toHaveBeenCalledWith(
          "button_clicked",
          { ...desktopProperties, button: "connect" },
          analyticsOptions,
        ),
      );
    });

    it("tracks pages with platform and osType", async () => {
      const { result } = renderUseAnalytics("ledger-live-desktop", MAC_UA);
      await waitFor(() => expect(result.current).not.toBeNull());

      result.current.page("Connect", { source: "home" });

      await waitFor(() =>
        expect(page).toHaveBeenCalledWith(
          "Wallet Connect v2",
          "Connect",
          { ...desktopProperties, source: "home" },
          analyticsOptions,
        ),
      );
    });
  });

  describe("on Ledger Wallet Mobile", () => {
    const mobileProperties = {
      ...baseProperties,
      platform: "mobile",
      platformOS: "ios",
    };

    it("identifies the user with platform and platformOS", async () => {
      renderUseAnalytics("ledger-live-mobile", IPHONE_UA);

      await waitFor(() =>
        expect(identify).toHaveBeenCalledWith(
          "user-id",
          mobileProperties,
          analyticsOptions,
        ),
      );
    });

    it("tracks events with platform and platformOS", async () => {
      const { result } = renderUseAnalytics("ledger-live-mobile", IPHONE_UA);
      await waitFor(() => expect(result.current).not.toBeNull());

      result.current.track("button_clicked");

      await waitFor(() =>
        expect(track).toHaveBeenCalledWith(
          "button_clicked",
          mobileProperties,
          analyticsOptions,
        ),
      );
    });

    it("tracks pages with platform and platformOS", async () => {
      const { result } = renderUseAnalytics("ledger-live-mobile", IPHONE_UA);
      await waitFor(() => expect(result.current).not.toBeNull());

      result.current.page("Connect");

      await waitFor(() =>
        expect(page).toHaveBeenCalledWith(
          "Wallet Connect v2",
          "Connect",
          mobileProperties,
          analyticsOptions,
        ),
      );
    });
  });
});

describe("trackEvent", () => {
  const getActiveSessions = vi.fn<() => Record<string, unknown>>();
  const walletKit = { getActiveSessions } as unknown as IWalletKit;
  const sessions = (count: number) =>
    Object.fromEntries(Array.from({ length: count }, (_, i) => [`t${i}`, {}]));

  beforeEach(() => {
    vi.clearAllMocks();
    load.mockReturnValue(undefined);
    getActiveSessions.mockReturnValue(sessions(2));
    walletInfo.current.name = "ledger-live-desktop";
    walletInfo.current.tracking = true;
    userId.current = () => Promise.resolve("user-id");
    vi.stubEnv("VITE_PUBLIC_SEGMENT_API_KEY_DESKTOP", "desktop-key");
    vi.spyOn(navigator, "userAgent", "get").mockReturnValue(MAC_UA);
  });

  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllEnvs();
  });

  it("tracks the event with the user properties computed at call time", async () => {
    await trackEvent(createStore(), walletKit, "session_proposal_expired", {
      proposal_id: 12,
    });

    expect(track).toHaveBeenCalledTimes(1);
    expect(track).toHaveBeenCalledWith(
      "session_proposal_expired",
      {
        ...baseProperties,
        platform: "desktop",
        osType: "Darwin",
        proposal_id: 12,
      },
      analyticsOptions,
    );
  });

  it("identifies the user before the first event only", async () => {
    const store = createStore();

    await trackEvent(store, walletKit, "first");
    await trackEvent(store, walletKit, "second");

    expect(identify).toHaveBeenCalledTimes(1);
    expect(identify).toHaveBeenCalledWith(
      "user-id",
      expect.objectContaining({ userId: "user-id" }),
      analyticsOptions,
    );
    expect(identify.mock.invocationCallOrder[0]).toBeLessThan(
      track.mock.invocationCallOrder[0],
    );
    expect(track).toHaveBeenCalledTimes(2);
  });

  it("identifies again when the user id changes", async () => {
    const store = createStore();

    await trackEvent(store, walletKit, "first");
    userId.current = () => Promise.resolve("other-user");
    const otherStore = createStore();
    await trackEvent(otherStore, walletKit, "second");

    expect(identify).toHaveBeenCalledTimes(2);
  });

  it("reads the live sessions count on each call", async () => {
    const store = createStore();

    await trackEvent(store, walletKit, "first");
    getActiveSessions.mockReturnValue(sessions(3));
    await trackEvent(store, walletKit, "second");

    expect(track).toHaveBeenNthCalledWith(
      1,
      "first",
      expect.objectContaining({ sessionsConnected: 2 }),
      analyticsOptions,
    );
    expect(track).toHaveBeenNthCalledWith(
      2,
      "second",
      expect.objectContaining({ sessionsConnected: 3 }),
      analyticsOptions,
    );
  });

  it("snapshots the sessions count before waiting for the user id", async () => {
    let resolveUserId: (id: string) => void = () => undefined;
    const getUserId = vi.fn(
      () =>
        new Promise<string>((resolve) => {
          resolveUserId = resolve;
        }),
    );
    userId.current = getUserId;

    const tracking = trackEvent(createStore(), walletKit, "event");
    getActiveSessions.mockReturnValue(sessions(1));
    await waitFor(() => expect(getUserId).toHaveBeenCalled());
    resolveUserId("user-id");
    await tracking;

    expect(track).toHaveBeenCalledWith(
      "event",
      expect.objectContaining({ sessionsConnected: 2 }),
      analyticsOptions,
    );
  });

  it("reports to Sentry and sends nothing when reading the sessions throws", async () => {
    const error = new Error("sessions failure");
    getActiveSessions.mockImplementation(() => {
      throw error;
    });

    await expect(
      trackEvent(createStore(), walletKit, "event"),
    ).resolves.toBeUndefined();

    expect(captureException).toHaveBeenCalledWith(error);
    expect(track).not.toHaveBeenCalled();
  });

  it("lets the event properties override the user properties", async () => {
    await trackEvent(createStore(), walletKit, "event", { userId: "other" });

    expect(track).toHaveBeenCalledWith(
      "event",
      expect.objectContaining({ userId: "other" }),
      analyticsOptions,
    );
  });

  it.each([
    ["tracking is disabled", () => (walletInfo.current.tracking = false)],
    [
      "no write key is configured",
      () => vi.stubEnv("VITE_PUBLIC_SEGMENT_API_KEY_DESKTOP", ""),
    ],
  ])("sends nothing when %s", async (_, setup) => {
    setup();

    await trackEvent(createStore(), walletKit, "event");

    expect(identify).not.toHaveBeenCalled();
    expect(track).not.toHaveBeenCalled();
  });

  it("reports and swallows a failure to resolve the user id", async () => {
    const failure = new Error("no user id");
    userId.current = () => Promise.reject(failure);

    await trackEvent(createStore(), walletKit, "event");

    expect(captureException).toHaveBeenCalledWith(failure);
    expect(track).not.toHaveBeenCalled();
  });

  it("reports and swallows an asynchronous identify failure without sending the event", async () => {
    const failure = new Error("identify failed");
    identify.mockRejectedValue(failure);

    await trackEvent(createStore(), walletKit, "event");

    expect(captureException).toHaveBeenCalledWith(failure);
    expect(track).not.toHaveBeenCalled();
  });

  it("does not send a second event before the first identification completes", async () => {
    let resolveIdentify: () => void = () => undefined;
    identify.mockReturnValue(
      new Promise<void>((resolve) => {
        resolveIdentify = resolve;
      }),
    );
    const store = createStore();

    const first = trackEvent(store, walletKit, "first");
    const second = trackEvent(store, walletKit, "second");
    await flushPromises();

    expect(identify).toHaveBeenCalledTimes(1);
    expect(track).not.toHaveBeenCalled();

    resolveIdentify();
    await Promise.all([first, second]);

    expect(track.mock.calls.map((call: unknown[]) => call[0])).toEqual([
      "first",
      "second",
    ]);
  });

  it("does not send a concurrent event when the identification fails", async () => {
    let rejectIdentify: (error: Error) => void = () => undefined;
    identify.mockReturnValueOnce(
      new Promise<void>((_, reject) => {
        rejectIdentify = reject;
      }),
    );
    const store = createStore();

    const first = trackEvent(store, walletKit, "first");
    const second = trackEvent(store, walletKit, "second");
    await flushPromises();
    rejectIdentify(new Error("identify failed"));
    await Promise.all([first, second]);

    expect(track).not.toHaveBeenCalledWith(
      "second",
      expect.anything(),
      analyticsOptions,
    );
  });

  it("identifies again on the next event after an identify failure", async () => {
    identify.mockRejectedValueOnce(new Error("identify failed"));
    const store = createStore();

    await trackEvent(store, walletKit, "first");
    await trackEvent(store, walletKit, "second");

    expect(identify).toHaveBeenCalledTimes(2);
    expect(track).toHaveBeenCalledTimes(1);
    expect(track).toHaveBeenCalledWith(
      "second",
      expect.anything(),
      analyticsOptions,
    );
  });

  it.each([
    ["tracking is disabled", () => (walletInfo.current.tracking = false)],
    [
      "no write key is configured",
      () => vi.stubEnv("VITE_PUBLIC_SEGMENT_API_KEY_DESKTOP", ""),
    ],
    [
      "the SDK fails to load",
      () => load.mockRejectedValue(new Error("blocked")),
    ],
  ])("returns without requesting the user id when %s", async (_name, setup) => {
    setup();
    const getUserId = vi.fn(() => new Promise<string>(() => undefined));
    userId.current = getUserId;

    await trackEvent(createStore(), walletKit, "event");

    expect(getUserId).not.toHaveBeenCalled();
    expect(track).not.toHaveBeenCalled();
  });
});
