import { connectionEntriesAtom } from "@/store/connectionEntry.store";
import { createHookWrapper, type TestStore } from "@/tests/hook-test.utils";
import { act, renderHook } from "@/tests/test.utils";
import type { UseNavigateResult } from "@tanstack/react-router";
import { createStore } from "jotai";
import { enqueueSnackbar } from "notistack";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { useConnect, type ConnectResult } from "../useConnect";

const { mockPair } = vi.hoisted(() => ({
  mockPair: vi.fn(),
}));

vi.mock("@/store/walletKit.store", async () => {
  const { atom } = await import("jotai");
  return {
    coreAtom: atom({ pairing: { pair: mockPair } }),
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
  const deferred = () => {
    let resolve!: (value?: unknown) => void;
    let reject!: (reason?: unknown) => void;
    const promise = new Promise((res, rej) => {
      resolve = res;
      reject = rej;
    });
    return { promise, resolve, reject };
  };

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

  it("keeps the entries of the other pairings", async () => {
    store.set(connectionEntriesAtom, { "other-topic": "deeplink" });
    const { onConnect } = renderUseConnect();

    await act(() => onConnect(new URL(wcUri), "scan"));

    expect(store.get(connectionEntriesAtom)).toEqual({
      "other-topic": "deeplink",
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

    await act(() => onConnect(new URL(wcUri), "paste"));

    expect(navigate).toHaveBeenCalledTimes(1);
    const { search } = navigate.mock.calls[0][0] as { search: SearchUpdater };
    expect(search({ uri: wcUri, theme: "dark" })).toEqual({ theme: "dark" });
  });

  it("redirects to the protocol not supported page for v1 uris", async () => {
    const { onConnect } = renderUseConnect();

    await act(() => onConnect(new URL(unsupportedUri), "scan"));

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

  it("notifies the user and forgets the entry when the pairing fails", async () => {
    const consoleError = vi
      .spyOn(console, "error")
      .mockImplementation(() => undefined);
    const error = new Error("pairing failed");
    mockPair.mockRejectedValueOnce(error);
    const { onConnect } = renderUseConnect();

    await act(() => onConnect(new URL(wcUri), "paste"));

    expect(enqueueSnackbar).toHaveBeenCalledWith(
      "pairing failed",
      expect.objectContaining({ variant: "errorNotification" }),
    );
    expect(consoleError).toHaveBeenCalledWith(error);
    expect(navigate).toHaveBeenCalledTimes(1);
    expect(store.get(connectionEntriesAtom)).toEqual({});
    consoleError.mockRestore();
  });

  it("restores the previous entry when a new pairing of the same topic fails", async () => {
    const consoleError = vi
      .spyOn(console, "error")
      .mockImplementation(() => undefined);
    store.set(connectionEntriesAtom, { [topic]: "scan", other: "deeplink" });
    mockPair.mockRejectedValueOnce(new Error("pairing failed"));
    const { onConnect } = renderUseConnect();

    await act(() => onConnect(new URL(wcUri), "paste"));

    expect(store.get(connectionEntriesAtom)).toEqual({
      [topic]: "scan",
      other: "deeplink",
    });
    consoleError.mockRestore();
  });

  describe("overlapping attempts on the same topic", () => {
    it("pairs once and ignores the repeated reads while the pairing is pending", async () => {
      const pending = deferred();
      mockPair.mockReturnValueOnce(pending.promise);
      const { onConnect } = renderUseConnect();

      let first!: Promise<ConnectResult>;
      let second!: Promise<ConnectResult>;
      let third!: Promise<ConnectResult>;
      await act(async () => {
        first = onConnect(new URL(wcUri), "scan");
        second = onConnect(new URL(wcUri), "scan");
        third = onConnect(new URL(wcUri), "scan");
        await Promise.all([second, third]);
      });

      expect(mockPair).toHaveBeenCalledTimes(1);

      await act(async () => {
        pending.resolve();
        await first;
      });

      expect(store.get(connectionEntriesAtom)).toEqual({ [topic]: "scan" });
    });

    it("forgets the entry once when the pending pairing fails", async () => {
      const consoleError = vi
        .spyOn(console, "error")
        .mockImplementation(() => undefined);
      const pending = deferred();
      mockPair.mockReturnValueOnce(pending.promise);
      const { onConnect } = renderUseConnect();

      let first!: Promise<ConnectResult>;
      let second!: Promise<ConnectResult>;
      await act(async () => {
        first = onConnect(new URL(wcUri), "scan");
        second = onConnect(new URL(wcUri), "scan");
        await second;
      });

      expect(store.get(connectionEntriesAtom)).toEqual({ [topic]: "scan" });

      await act(async () => {
        pending.reject(new Error("pairing failed"));
        await first;
      });

      expect(store.get(connectionEntriesAtom)).toEqual({});
      expect(enqueueSnackbar).toHaveBeenCalledTimes(1);
      consoleError.mockRestore();
    });

    it("keeps the committed entry when a later sequential pairing fails", async () => {
      const consoleError = vi
        .spyOn(console, "error")
        .mockImplementation(() => undefined);
      mockPair.mockResolvedValueOnce(undefined);
      mockPair.mockRejectedValueOnce(new Error("Pairing already exists"));
      const { onConnect } = renderUseConnect();

      await act(() => onConnect(new URL(wcUri), "scan"));
      await act(() => onConnect(new URL(wcUri), "scan"));

      expect(mockPair).toHaveBeenCalledTimes(2);
      expect(store.get(connectionEntriesAtom)).toEqual({ [topic]: "scan" });
      consoleError.mockRestore();
    });

    it("releases the topic after a failure so it can be paired again", async () => {
      const consoleError = vi
        .spyOn(console, "error")
        .mockImplementation(() => undefined);
      mockPair.mockRejectedValueOnce(new Error("pairing failed"));
      mockPair.mockResolvedValueOnce(undefined);
      const { onConnect } = renderUseConnect();

      await act(() => onConnect(new URL(wcUri), "scan"));
      await act(() => onConnect(new URL(wcUri), "scan"));

      expect(mockPair).toHaveBeenCalledTimes(2);
      expect(store.get(connectionEntriesAtom)).toEqual({ [topic]: "scan" });
      consoleError.mockRestore();
    });

    it("does not block pairings of other topics", async () => {
      const otherTopic =
        "1f6e504bfad60b485450578e05678ed3e8e8c4751d3c6160be17160d63ec90f9";
      const otherUri = wcUri.replace(topic, otherTopic);
      const pending = deferred();
      mockPair.mockReturnValueOnce(pending.promise);
      const { onConnect } = renderUseConnect();

      let first!: Promise<ConnectResult>;
      await act(async () => {
        first = onConnect(new URL(wcUri), "scan");
        await onConnect(new URL(otherUri), "paste");
      });

      expect(mockPair).toHaveBeenCalledTimes(2);
      expect(store.get(connectionEntriesAtom)).toEqual({
        [topic]: "scan",
        [otherTopic]: "paste",
      });

      await act(async () => {
        pending.resolve();
        await first;
      });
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
    const { onConnect } = renderUseConnect();

    await act(() => onConnect(new URL(wcUri), "scan"));

    expect(mockPair).toHaveBeenCalledWith({ uri: wcUri });
    expect(consoleError).toHaveBeenCalledWith(
      "Failed to persist the connection entries",
      quotaExceeded,
    );
    setItem.mockRestore();
    consoleError.mockRestore();
  });

  describe("connection result", () => {
    const connect = async (uri: string) => {
      const { onConnect } = renderUseConnect();
      let result: ConnectResult | undefined;
      await act(async () => {
        result = await onConnect(new URL(uri), "scan");
      });
      return result;
    };

    it("resolves paired when the pairing is started", async () => {
      expect(await connect(wcUri)).toEqual({ status: "paired" });
    });

    it("resolves unsupported-version for a protocol version that is not supported", async () => {
      expect(await connect(unsupportedUri)).toEqual({
        status: "unsupported-version",
      });
    });

    it("resolves failed with the error when the pairing fails", async () => {
      const consoleError = vi
        .spyOn(console, "error")
        .mockImplementation(() => undefined);
      const error = new Error("pairing failed");
      mockPair.mockRejectedValueOnce(error);

      expect(await connect(wcUri)).toEqual({ status: "failed", error });
      consoleError.mockRestore();
    });

    it("resolves ignored for an unknown protocol", async () => {
      expect(await connect("https://example.com")).toEqual({
        status: "ignored",
        reason: "unsupported-protocol",
      });
    });

    it("resolves ignored for an invalid wrapped url", async () => {
      expect(await connect("ledgerlive:////wc?uri=bad")).toEqual({
        status: "ignored",
        reason: "invalid-uri",
      });
    });

    it("resolves ignored while the same topic is pending", async () => {
      const pending = deferred();
      mockPair.mockReturnValueOnce(pending.promise);
      const { onConnect } = renderUseConnect();

      let first!: Promise<ConnectResult>;
      let second: ConnectResult | undefined;
      await act(async () => {
        first = onConnect(new URL(wcUri), "scan");
        second = await onConnect(new URL(wcUri), "scan");
      });

      expect(second).toEqual({
        status: "ignored",
        reason: "pairing-in-progress",
      });

      await act(async () => {
        pending.resolve();
        await first;
      });
    });
  });
});
