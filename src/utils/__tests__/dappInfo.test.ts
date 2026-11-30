import type { IWalletKit } from "@reown/walletkit";
import { describe, expect, it, vi } from "vitest";
import { getDappInfo, getSessionPairingTopic, getUrlOrigin } from "../dappInfo";

const sessionGet = vi.fn<(topic: string) => unknown>();

function createWalletKit(get: () => unknown) {
  sessionGet.mockImplementation(get);
  return {
    engine: { signClient: { session: { get: sessionGet } } },
  } as unknown as IWalletKit;
}

describe("getDappInfo", () => {
  it("returns the name and url of the session peer", () => {
    const walletKit = createWalletKit(() => ({
      peer: {
        metadata: { name: "Uniswap", url: "https://app.uniswap.org" },
      },
    }));

    expect(getDappInfo(walletKit, "topic-1")).toEqual({
      name: "Uniswap",
      url: "https://app.uniswap.org",
    });
    expect(sessionGet).toHaveBeenCalledWith("topic-1");
  });

  it("returns nothing when the session is unknown", () => {
    expect(
      getDappInfo(
        createWalletKit(() => undefined),
        "topic-1",
      ),
    ).toEqual({});
  });

  it.each([
    { name: "no peer", session: {} },
    { name: "no peer metadata", session: { peer: {} } },
  ])("returns nothing when the session has $name", ({ session }) => {
    expect(
      getDappInfo(
        createWalletKit(() => session),
        "topic-1",
      ),
    ).toEqual({});
  });

  it("returns nothing when reading the session fails", () => {
    const walletKit = createWalletKit(() => {
      throw new Error("No matching key");
    });

    expect(getDappInfo(walletKit, "topic-1")).toEqual({});
  });
});

describe("getUrlOrigin", () => {
  it.each([
    ["https://app.uniswap.org/swap?token=abc#frag", "https://app.uniswap.org"],
    ["https://app.uniswap.org:8443", "https://app.uniswap.org:8443"],
    ["not a url", undefined],
    ["", undefined],
    [undefined, undefined],
  ])("returns the origin of %s", (url, expected) => {
    expect(getUrlOrigin(url)).toBe(expected);
  });
});

describe("getSessionPairingTopic", () => {
  it("returns the pairing topic of the session", () => {
    const walletKit = createWalletKit(() => ({ pairingTopic: "pairing-1" }));

    expect(getSessionPairingTopic(walletKit, "topic-1")).toBe("pairing-1");
    expect(sessionGet).toHaveBeenCalledWith("topic-1");
  });

  it("returns undefined when the session is unknown", () => {
    expect(
      getSessionPairingTopic(
        createWalletKit(() => undefined),
        "topic-1",
      ),
    ).toBeUndefined();
  });

  it("returns undefined when the session lookup throws", () => {
    expect(
      getSessionPairingTopic(
        createWalletKit(() => {
          throw new Error("No matching key");
        }),
        "topic-1",
      ),
    ).toBeUndefined();
  });
});
