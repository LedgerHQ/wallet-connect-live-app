import { connectionEntriesAtom } from "@/store/connectionEntry.store";
import { createHookWrapper, type TestStore } from "@/tests/hook-test.utils";
import { act, renderHook } from "@/tests/test.utils";
import type { UseNavigateResult } from "@tanstack/react-router";
import { createStore } from "jotai";
import { enqueueSnackbar } from "notistack";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { useConnect } from "../useConnect";

const { mockPair, mockGetPairings, mockGetSessions } = vi.hoisted(() => ({
  mockPair: vi.fn(),
  mockGetPairings: vi.fn(),
  mockGetSessions: vi.fn(),
}));

vi.mock("@/store/walletKit.store", async () => {
  const { atom } = await import("jotai");
  return {
    coreAtom: atom({
      pairing: { pair: mockPair, getPairings: mockGetPairings },
    }),
    walletKitAtom: atom({
      engine: { signClient: { session: { getAll: mockGetSessions } } },
    }),
  };
});

vi.mock("notistack", () => ({
  enqueueSnackbar: vi.fn(),
}));

const topic =
  "7f6e504bfad60b485450578e05678ed3e8e8c4751d3c6160be17160d63ec90f9";
const wcUri = `wc:${topic}@2?relay-protocol=irn&symKey=587d5484ce2a2a6ee3ba1962fdd7e8588e06200c46823bd18fbd67def96ad303`;
const unsupportedUri = `wc:${topic}@1?bridge=https%3A%2F%2Fbridge.walletconnect.org&key=abc`;

type Navigate = UseNavigateResult<"/">;
type SearchUpdater = (search: Record<string, unknown>) => unknown;

describe("useConnect", () => {
  let store: TestStore;
  let navigate: ReturnType<typeof vi.fn>;

  const renderUseConnect = () =>
    renderHook(() => useConnect(navigate as unknown as Navigate), {
      wrapper: createHookWrapper(store),
    }).result.current;

  beforeEach(() => {
    vi.clearAllMocks();
    mockPair.mockReset();
    localStorage.clear();
    mockGetPairings.mockReturnValue([]);
    mockGetSessions.mockReturnValue([]);
    store = createStore();
    navigate = vi.fn().mockResolvedValue(undefined);
  });

  it.each(["scan", "paste", "deeplink"] as const)(
    "records the %s entry for the pairing topic and starts pairing",
    async (entry) => {
      const { onConnect } = renderUseConnect();

      await act(() => onConnect(new URL(wcUri), entry));

      expect(store.get(connectionEntriesAtom)).toEqual({ [topic]: entry });
      expect(mockPair).toHaveBeenCalledWith({ uri: wcUri });
    },
  );

  it("keeps the entries of active pairings and drops the others", async () => {
    store.set(connectionEntriesAtom, {
      "active-topic": "paste",
      "expired-topic": "deeplink",
    });
    mockGetPairings.mockReturnValue([{ topic: "active-topic" }]);
    const { onConnect } = renderUseConnect();

    await act(() => onConnect(new URL(wcUri), "scan"));

    expect(store.get(connectionEntriesAtom)).toEqual({
      "active-topic": "paste",
      [topic]: "scan",
    });
  });

  it("persists the recorded entries", async () => {
    const { onConnect } = renderUseConnect();

    await act(() => onConnect(new URL(wcUri), "paste"));

    expect(JSON.parse(localStorage.getItem("connectionEntries") ?? "")).toEqual(
      { [topic]: "paste" },
    );
  });

  it("records the entry of a Ledger Wallet wrapped uri", async () => {
    const { onConnect } = renderUseConnect();
    const wrapped = new URL(
      `ledgerlive:////wc?uri=${encodeURIComponent(wcUri)}`,
    );

    await act(() => onConnect(wrapped, "deeplink"));

    expect(store.get(connectionEntriesAtom)).toEqual({ [topic]: "deeplink" });
    expect(mockPair).toHaveBeenCalledWith({ uri: wcUri });
  });

  it.each([
    ["a Ledger Wallet uri without the wc path", "ledgerlive://other?uri=x"],
    ["a Ledger Wallet uri without uri param", "ledgerlive:////wc"],
    [
      "a Ledger Wallet uri wrapping an invalid url",
      "ledgerlive:////wc?uri=bad",
    ],
    ["an unknown protocol", "https://example.com"],
  ])("ignores %s", async (_, uri) => {
    const { onConnect } = renderUseConnect();

    await act(() => onConnect(new URL(uri), "paste"));

    expect(store.get(connectionEntriesAtom)).toEqual({});
    expect(mockPair).not.toHaveBeenCalled();
    expect(enqueueSnackbar).not.toHaveBeenCalled();
  });

  it("clears the uri search param once the pairing is started", async () => {
    const { onConnect } = renderUseConnect();
    let connected: boolean | undefined;

    await act(async () => {
      connected = await onConnect(new URL(wcUri), "paste");
    });

    expect(connected).toBe(true);

    expect(navigate).toHaveBeenCalledTimes(1);
    const { search } = navigate.mock.calls[0][0] as { search: SearchUpdater };
    expect(search({ uri: wcUri, theme: "dark" })).toEqual({ theme: "dark" });
  });

  it("redirects to the protocol not supported page for v1 uris", async () => {
    const { onConnect } = renderUseConnect();
    let connected: boolean | undefined;

    await act(async () => {
      connected = await onConnect(new URL(unsupportedUri), "scan");
    });

    expect(connected).toBe(false);

    expect(mockPair).not.toHaveBeenCalled();
    expect(store.get(connectionEntriesAtom)).toEqual({});
    const { to, search } = navigate.mock.calls[0][0] as {
      to: string;
      search: SearchUpdater;
    };
    expect(to).toBe("/protocol-not-supported");
    expect(search({ uri: unsupportedUri, lang: "en" })).toEqual({
      lang: "en",
    });
  });

  it("notifies the user when the pairing fails", async () => {
    const consoleError = vi
      .spyOn(console, "error")
      .mockImplementation(() => undefined);
    const error = new Error("pairing failed");
    mockPair.mockImplementationOnce(() => {
      throw error;
    });
    const { onConnect } = renderUseConnect();
    let connected: boolean | undefined;

    await act(async () => {
      connected = await onConnect(new URL(wcUri), "paste");
    });

    expect(connected).toBe(false);
    expect(enqueueSnackbar).toHaveBeenCalledWith(
      "pairing failed",
      expect.objectContaining({ variant: "errorNotification" }),
    );
    expect(consoleError).toHaveBeenCalledWith(error);
    expect(navigate).toHaveBeenCalledTimes(1);
    consoleError.mockRestore();
  });

  it("keeps the entry of a pairing still referenced by an active session", async () => {
    store.set(connectionEntriesAtom, {
      "session-pairing": "deeplink",
      "stale-pairing": "scan",
    });
    mockGetSessions.mockReturnValue([{ pairingTopic: "session-pairing" }]);
    const { onConnect } = renderUseConnect();

    await act(() => onConnect(new URL(wcUri), "paste"));

    expect(store.get(connectionEntriesAtom)).toEqual({
      "session-pairing": "deeplink",
      [topic]: "paste",
    });
  });

  describe("when the pairing fails", () => {
    beforeEach(() => {
      vi.spyOn(console, "error").mockImplementation(() => undefined);
    });

    it("restores the entry of the existing pairing", async () => {
      store.set(connectionEntriesAtom, { [topic]: "scan" });
      mockGetPairings.mockReturnValue([{ topic }]);
      mockPair.mockRejectedValueOnce(new Error("Pairing already exists"));
      const { onConnect } = renderUseConnect();

      await act(() => onConnect(new URL(wcUri), "paste"));

      expect(store.get(connectionEntriesAtom)).toEqual({ [topic]: "scan" });
    });

    it("removes the entry of a new pairing", async () => {
      mockPair.mockRejectedValueOnce(new Error("pairing failed"));
      const { onConnect } = renderUseConnect();

      await act(() => onConnect(new URL(wcUri), "paste"));

      expect(store.get(connectionEntriesAtom)).toEqual({});
    });
  });

  describe("with overlapping attempts on the same pairing", () => {
    type Outcome = [attempt: 0 | 1, succeeded: boolean];
    let pairings: { resolve: () => void; reject: (error: Error) => void }[];

    beforeEach(() => {
      vi.spyOn(console, "error").mockImplementation(() => undefined);
      store.set(connectionEntriesAtom, { [topic]: "deeplink" });
      mockGetPairings.mockReturnValue([{ topic }]);
      pairings = [];
      mockPair.mockImplementation(
        () =>
          new Promise<void>((resolve, reject) => {
            pairings.push({ resolve, reject });
          }),
      );
    });

    function startScanThenPaste() {
      const { onConnect } = renderUseConnect();
      let attempts: Promise<boolean>[] = [];
      act(() => {
        attempts = [
          onConnect(new URL(wcUri), "scan"),
          onConnect(new URL(wcUri), "paste"),
        ];
      });
      return attempts;
    }

    async function settle(
      attempts: Promise<boolean>[],
      [attempt, succeeded]: Outcome,
    ) {
      await act(async () => {
        if (succeeded) {
          pairings[attempt].resolve();
        } else {
          pairings[attempt].reject(new Error("pairing failed"));
        }
        await attempts[attempt];
      });
    }

    it.each<[string, Outcome[], string]>([
      [
        "both fail, the older first",
        [
          [0, false],
          [1, false],
        ],
        "deeplink",
      ],
      [
        "both fail, the newer first",
        [
          [1, false],
          [0, false],
        ],
        "deeplink",
      ],
      [
        "the older succeeds and the newer fails",
        [
          [0, true],
          [1, false],
        ],
        "scan",
      ],
      [
        "the newer succeeds and the older fails",
        [
          [1, true],
          [0, false],
        ],
        "paste",
      ],
      [
        "both succeed, the older first",
        [
          [0, true],
          [1, true],
        ],
        "paste",
      ],
      [
        "both succeed, the newer first",
        [
          [1, true],
          [0, true],
        ],
        "paste",
      ],
    ])("keeps the right entry when %s", async (_, outcomes, expected) => {
      const attempts = startScanThenPaste();

      for (const outcome of outcomes) {
        await settle(attempts, outcome);
      }

      expect(store.get(connectionEntriesAtom)).toEqual({ [topic]: expected });
    });

    it("keeps the entry of the newest attempt while it is in flight", async () => {
      const attempts = startScanThenPaste();

      await settle(attempts, [0, false]);
      expect(store.get(connectionEntriesAtom)).toEqual({ [topic]: "paste" });

      await settle(attempts, [1, false]);
      expect(store.get(connectionEntriesAtom)).toEqual({ [topic]: "deeplink" });
    });

    it("shows the older attempt in flight once the newer one failed", async () => {
      const attempts = startScanThenPaste();

      await settle(attempts, [1, false]);

      expect(store.get(connectionEntriesAtom)).toEqual({ [topic]: "scan" });
    });
  });

  it("keeps the entry of a pairing still in flight when another pairing is recorded", async () => {
    const otherTopic = "b".repeat(64);
    const otherUri = wcUri.replace(topic, otherTopic);
    const settlers: (() => void)[] = [];
    mockPair.mockImplementation(
      () =>
        new Promise<void>((resolve) => {
          settlers.push(resolve);
        }),
    );
    const { onConnect } = renderUseConnect();
    let attempts: Promise<boolean>[] = [];
    act(() => {
      attempts = [
        onConnect(new URL(wcUri), "scan"),
        onConnect(new URL(otherUri), "paste"),
      ];
    });

    expect(store.get(connectionEntriesAtom)).toEqual({
      [topic]: "scan",
      [otherTopic]: "paste",
    });

    await act(async () => {
      settlers.forEach((resolve) => resolve());
      await Promise.all(attempts);
    });

    expect(store.get(connectionEntriesAtom)).toEqual({
      [topic]: "scan",
      [otherTopic]: "paste",
    });
  });

  it("pairs even when the entry cannot be persisted", async () => {
    const consoleError = vi
      .spyOn(console, "error")
      .mockImplementation(() => undefined);
    const quotaExceeded = new DOMException("full", "QuotaExceededError");
    const setItem = vi
      .spyOn(Storage.prototype, "setItem")
      .mockImplementation(() => {
        throw quotaExceeded;
      });
    mockPair.mockRejectedValueOnce(new Error("pairing failed"));
    const { onConnect } = renderUseConnect();

    await act(() => onConnect(new URL(wcUri), "scan"));
    await act(() => onConnect(new URL(wcUri), "paste"));

    expect(mockPair).toHaveBeenCalledTimes(2);
    expect(store.get(connectionEntriesAtom)).toEqual({ [topic]: "paste" });
    expect(consoleError).toHaveBeenCalledWith(
      "Failed to persist the connection entries",
      quotaExceeded,
    );
    setItem.mockRestore();
    consoleError.mockRestore();
  });
});
