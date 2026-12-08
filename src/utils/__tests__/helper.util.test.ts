import { SUPPORTED_NETWORK } from "@/data/network.config";
import { afterEach, describe, expect, it } from "vitest";
import {
  BIP122_SIGN_MESSAGE_PATH_MIN_VERSIONS,
  DERIVED_APP_PSBT_MIN_VERSIONS,
  formatUrl,
  getColor,
  getCurrencyByChainId,
  getDisplayName,
  getErrorMessage,
  getNamespace,
  getSafeRedirectUrl,
  getTicker,
  getTrackedNetworks,
  isBip122SignMessagePathSupported,
  isCosmosChain,
  isCosmosSupportEnabled,
  isDerivedAppPsbtSupportEnabled,
  isEIP155Chain,
  isSolanaSupportEnabled,
  isSuiChain,
  isSuiSupportEnabled,
  isTezosChain,
  isTezosSupportEnabled,
  isXRPLSupportEnabled,
  SUI_MIN_VERSIONS,
  truncate,
} from "../helper.util";

describe("Helper Util", () => {
  it("getTicker", () => {
    const text = getTicker("polygon");
    expect(text).toEqual("MATIC");

    const textETh = getTicker("ethereum");
    expect(textETh).toEqual("ETH");
  });
  it("getNamespace", () => {
    const text = getNamespace("ethereum");

    expect(text).toEqual("eip155:1");

    const falseText = getNamespace("polygome");
    expect(falseText).toEqual("polygome");
  });
  it("getCurrencyByChainId", () => {
    const text = getCurrencyByChainId("error-title-blockchain-support");

    expect(text).toEqual("error-title-blockchain-support");

    const polygon = getCurrencyByChainId("eip155:137");

    expect(polygon).toEqual("polygon");

    const seiEvm = getCurrencyByChainId("eip155:1329");

    expect(seiEvm).toEqual("sei_evm");

    // Both registered Tezos chain-id forms resolve to the LL currency `tezos`.
    expect(getCurrencyByChainId("tezos:NetXdQprcVkpaWU")).toEqual("tezos");
    expect(getCurrencyByChainId("tezos:mainnet")).toEqual("tezos");
  });

  it("getDisplayName", () => {
    const matic = getDisplayName("polygon");
    expect(matic).toEqual(SUPPORTED_NETWORK.polygon.displayName);

    const arb = getDisplayName("arboretum");
    expect(arb).toEqual("arboretum");
  });

  it("getColor", () => {
    const matic = getColor("polygon");
    expect(matic).toEqual(SUPPORTED_NETWORK.polygon.color);
  });
});

describe("getTrackedNetworks", () => {
  it("maps known chains to currency ids", () => {
    expect(getTrackedNetworks(["eip155:1", "eip155:30"])).toEqual({
      network: ["ethereum", "rsk"],
      unsupported_network: [],
    });
  });

  it("keeps unknown chains as raw ids in both properties", () => {
    expect(
      getTrackedNetworks(["eip155:137", "eip155:324", "optionalChain:1"]),
    ).toEqual({
      network: ["polygon", "eip155:324", "optionalChain:1"],
      unsupported_network: ["eip155:324", "optionalChain:1"],
    });
  });

  it("dedupes chains that map to the same currency id", () => {
    expect(
      getTrackedNetworks([
        "solana:5eykt4UsFv8P8NJdTREpY1vzqKqZKvdp",
        "solana:4sGjMW1sUnHzSxGspuhpqLDx6wiyjNtZ",
      ]),
    ).toEqual({ network: ["solana"], unsupported_network: [] });
  });

  it("returns empty arrays for no chains", () => {
    expect(getTrackedNetworks([])).toEqual({
      network: [],
      unsupported_network: [],
    });
  });
});

describe("isEIP155Chain", () => {
  it('returns true for a chain containing "eip155" as part of the name', () => {
    expect(isEIP155Chain("eip155:12")).toBe(true);
  });

  it('returns false for a chain not containing "eip155"', () => {
    expect(isEIP155Chain("bitcoin")).toBe(false);
  });

  it("returns false for an empty string", () => {
    expect(isEIP155Chain("")).toBe(false);
  });
});

describe("formatUrl", () => {
  it("removes protocol from a URL", () => {
    const inputUrl = "https://www.example.com";
    const expectedOutput = "www.example.com";
    expect(formatUrl(inputUrl)).toBe(expectedOutput);
  });

  it("handles URLs without a protocol", () => {
    const inputUrl = "www.example.com";
    const expectedOutput = "www.example.com";
    expect(formatUrl(inputUrl)).toBe(expectedOutput);
  });

  it("handles empty string", () => {
    const inputUrl = "";
    const expectedOutput = "";
    expect(formatUrl(inputUrl)).toBe(expectedOutput);
  });
});

describe("truncate", () => {
  it("should return the same string when it's shorter than the specified length", () => {
    const inputString = "Short";
    const length = 10;
    const result = truncate(inputString, length);
    expect(result).toBe(inputString);
  });

  it("should truncate a long string in the middle", () => {
    const inputString = "ThisIsALongString";
    const length = 8;
    const result = truncate(inputString, length);
    expect(result).toBe("Thi...ng");
  });

  it("should handle the minimum possible length correctly", () => {
    const inputString = "Hello";
    const length = 0;
    const result = truncate(inputString, length);
    expect(result).toBe("...");
  });

  it("should handle an empty string", () => {
    const inputString = "";
    const length = 5;
    const result = truncate(inputString, length);
    expect(result).toBe("");
  });

  it("should handle a string with just the separator", () => {
    const inputString = "...";
    const length = 4;
    const result = truncate(inputString, length);
    expect(result).toBe("...");
  });
});

// Reusable factory for walletInfo objects used in version support tests
const createWalletInfo = (name: string, version?: string) => ({
  wallet: {
    name,
    version: version ?? "",
  },
  tracking: false,
});

describe("isSolanaSupportEnabled", () => {
  it("should return true for supported desktop versions at minimum requirement", () => {
    const walletInfo = createWalletInfo("ledger-live-desktop", "2.126.0");
    expect(isSolanaSupportEnabled(walletInfo)).toBe(true);
  });

  it("should return true for supported desktop versions above minimum requirement", () => {
    const walletInfo = createWalletInfo("ledger-live-desktop", "2.126.1");
    expect(isSolanaSupportEnabled(walletInfo)).toBe(true);

    const walletInfo2 = createWalletInfo("ledger-live-desktop", "2.127.0");
    expect(isSolanaSupportEnabled(walletInfo2)).toBe(true);
  });

  it("should return false for desktop versions below minimum requirement", () => {
    const walletInfo = createWalletInfo("ledger-live-desktop", "2.125.9");
    expect(isSolanaSupportEnabled(walletInfo)).toBe(false);
  });

  it("should return true for supported mobile versions at minimum requirement", () => {
    const walletInfo = createWalletInfo("ledger-live-mobile", "3.90.0");
    expect(isSolanaSupportEnabled(walletInfo)).toBe(true);
  });

  it("should return true for supported mobile versions above minimum requirement", () => {
    const walletInfo = createWalletInfo("ledger-live-mobile", "3.90.1");
    expect(isSolanaSupportEnabled(walletInfo)).toBe(true);

    const walletInfo2 = createWalletInfo("ledger-live-mobile", "3.91.0");
    expect(isSolanaSupportEnabled(walletInfo2)).toBe(true);
  });

  it("should return false for mobile versions below minimum requirement", () => {
    const walletInfo = createWalletInfo("ledger-live-mobile", "3.89.9");
    expect(isSolanaSupportEnabled(walletInfo)).toBe(false);
  });

  it("should return false for unsupported wallet names", () => {
    const walletInfo = createWalletInfo("other-wallet", "5.0.0");
    expect(isSolanaSupportEnabled(walletInfo)).toBe(false);
  });

  it("should return false when version is empty string", () => {
    const walletInfo = createWalletInfo("ledger-live-desktop", "");
    expect(isSolanaSupportEnabled(walletInfo)).toBe(false);
  });

  it("should handle edge cases with different version formats", () => {
    const walletInfo1 = createWalletInfo("ledger-live-desktop", "2.126.0");
    expect(isSolanaSupportEnabled(walletInfo1)).toBe(true);

    const walletInfo2 = createWalletInfo("ledger-live-mobile", "3.90.0");
    expect(isSolanaSupportEnabled(walletInfo2)).toBe(true);
  });

  it("should handle invalid version formats gracefully", () => {
    const walletInfo1 = createWalletInfo("ledger-live-desktop", "2.126");
    expect(isSolanaSupportEnabled(walletInfo1)).toBe(false);

    const walletInfo2 = createWalletInfo("ledger-live-mobile", "invalid");
    expect(isSolanaSupportEnabled(walletInfo2)).toBe(false);
  });

  it("should support version numbers with suffixes (pre-release versions)", () => {
    // Note: According to semver, pre-release versions are LOWER than their release versions
    // 2.126.0-beta.1 < 2.126.0, so if minimum is 2.126.0, pre-release should be rejected
    const walletInfoBeta = createWalletInfo(
      "ledger-live-desktop",
      "2.126.0-beta.1",
    );
    expect(isSolanaSupportEnabled(walletInfoBeta)).toBe(false);

    // However, a higher version with pre-release suffix should work
    const walletInfoBetaHigher = createWalletInfo(
      "ledger-live-desktop",
      "2.127.0-beta.1",
    );
    expect(isSolanaSupportEnabled(walletInfoBetaHigher)).toBe(true);

    // Test rc versions - same behavior
    const walletInfoRc = createWalletInfo("ledger-live-mobile", "3.90.0-rc.2");
    expect(isSolanaSupportEnabled(walletInfoRc)).toBe(false); // Less than 3.90.0

    const walletInfoRcHigher = createWalletInfo(
      "ledger-live-mobile",
      "3.91.0-rc.1",
    );
    expect(isSolanaSupportEnabled(walletInfoRcHigher)).toBe(true); // Greater than 3.90.0

    // Test alpha versions
    const walletInfoAlpha = createWalletInfo(
      "ledger-live-desktop",
      "2.127.0-alpha.3",
    );
    expect(isSolanaSupportEnabled(walletInfoAlpha)).toBe(true);

    // Test that pre-release versions below minimum are rejected
    const walletInfoBelowMin = createWalletInfo(
      "ledger-live-desktop",
      "2.125.0-beta.1",
    );
    expect(isSolanaSupportEnabled(walletInfoBelowMin)).toBe(false);
  });
});

describe("isDerivedAppPsbtSupportEnabled", () => {
  const shippedMinVersions = { ...DERIVED_APP_PSBT_MIN_VERSIONS };

  afterEach(() => {
    for (const name of Object.keys(DERIVED_APP_PSBT_MIN_VERSIONS)) {
      delete DERIVED_APP_PSBT_MIN_VERSIONS[name];
    }
  });

  it("should accept Ledger Wallet 4.30 pre-releases and reject 4.29", () => {
    Object.assign(DERIVED_APP_PSBT_MIN_VERSIONS, shippedMinVersions);

    for (const name of ["ledger-live-desktop", "ledger-live-mobile"]) {
      expect(
        isDerivedAppPsbtSupportEnabled(
          createWalletInfo(name, "4.30.0-nightly.20261120020222"),
        ),
      ).toBe(true);
      expect(
        isDerivedAppPsbtSupportEnabled(createWalletInfo(name, "4.30.0")),
      ).toBe(true);
      expect(
        isDerivedAppPsbtSupportEnabled(createWalletInfo(name, "4.29.0")),
      ).toBe(false);
    }
  });

  it("should return false for a wallet with no minimum version", () => {
    expect(
      isDerivedAppPsbtSupportEnabled(createWalletInfo("unknown-wallet", "9.0.0")),
    ).toBe(false);
  });

  it("should return true from the minimum version of each wallet", () => {
    DERIVED_APP_PSBT_MIN_VERSIONS["ledger-live-desktop"] = "4.28.0";
    DERIVED_APP_PSBT_MIN_VERSIONS["ledger-live-mobile"] = "4.29.0";

    expect(
      isDerivedAppPsbtSupportEnabled(
        createWalletInfo("ledger-live-desktop", "4.28.0"),
      ),
    ).toBe(true);
    expect(
      isDerivedAppPsbtSupportEnabled(
        createWalletInfo("ledger-live-mobile", "4.29.1"),
      ),
    ).toBe(true);
  });

  it("should return false below the minimum version", () => {
    DERIVED_APP_PSBT_MIN_VERSIONS["ledger-live-desktop"] = "4.28.0";

    expect(
      isDerivedAppPsbtSupportEnabled(
        createWalletInfo("ledger-live-desktop", "4.27.1"),
      ),
    ).toBe(false);
  });
});

describe("isBip122SignMessagePathSupported", () => {
  const shippedMinVersions = { ...BIP122_SIGN_MESSAGE_PATH_MIN_VERSIONS };

  afterEach(() => {
    for (const name of Object.keys(BIP122_SIGN_MESSAGE_PATH_MIN_VERSIONS)) {
      delete BIP122_SIGN_MESSAGE_PATH_MIN_VERSIONS[name];
    }
  });

  it("should accept Ledger Wallet 4.33 pre-releases and reject 4.32", () => {
    Object.assign(BIP122_SIGN_MESSAGE_PATH_MIN_VERSIONS, shippedMinVersions);

    for (const name of ["ledger-live-desktop", "ledger-live-mobile"]) {
      expect(
        isBip122SignMessagePathSupported(
          createWalletInfo(name, "4.33.0-nightly.20261209000000"),
        ),
      ).toBe(true);
      expect(
        isBip122SignMessagePathSupported(createWalletInfo(name, "4.33.0")),
      ).toBe(true);
      expect(
        isBip122SignMessagePathSupported(createWalletInfo(name, "4.32.0")),
      ).toBe(false);
    }
  });

  it("should return false for a wallet with no minimum version", () => {
    expect(
      isBip122SignMessagePathSupported(
        createWalletInfo("unknown-wallet", "9.0.0"),
      ),
    ).toBe(false);
  });

  it("should return true from the minimum version of each wallet", () => {
    BIP122_SIGN_MESSAGE_PATH_MIN_VERSIONS["ledger-live-desktop"] = "4.33.0-0";
    BIP122_SIGN_MESSAGE_PATH_MIN_VERSIONS["ledger-live-mobile"] = "4.33.0-0";

    expect(
      isBip122SignMessagePathSupported(
        createWalletInfo("ledger-live-desktop", "4.33.0-nightly.1"),
      ),
    ).toBe(true);
    expect(
      isBip122SignMessagePathSupported(
        createWalletInfo("ledger-live-mobile", "4.33.0"),
      ),
    ).toBe(true);
  });

  it("should return false below the minimum version", () => {
    BIP122_SIGN_MESSAGE_PATH_MIN_VERSIONS["ledger-live-desktop"] = "4.33.0-0";

    expect(
      isBip122SignMessagePathSupported(
        createWalletInfo("ledger-live-desktop", "4.32.9"),
      ),
    ).toBe(false);
  });
});

describe("isXRPLSupportEnabled", () => {
  it("returns true when required capability is present", () => {
    const caps = ["account.request", "transaction.signRaw", "wallet.open"];
    expect(isXRPLSupportEnabled(caps)).toBe(true);
  });

  it("returns false when required capability is missing", () => {
    const caps = ["account.request", "transaction.sign", "wallet.open"];
    expect(isXRPLSupportEnabled(caps)).toBe(false);
  });

  it("returns false for empty capabilities array", () => {
    expect(isXRPLSupportEnabled([])).toBe(false);
  });

  it("is case sensitive (mismatched case should return false)", () => {
    const caps = ["Transaction.SignRaw"]; // wrong casing
    expect(isXRPLSupportEnabled(caps)).toBe(false);
  });

  it("returns true regardless of capability order", () => {
    const caps = ["transaction.signRaw", "account.request"];
    expect(isXRPLSupportEnabled(caps)).toBe(true);
  });

  it("returns true when capability list contains duplicates including the required one", () => {
    const caps = [
      "transaction.signRaw",
      "transaction.signRaw",
      "account.request",
    ];
    expect(isXRPLSupportEnabled(caps)).toBe(true);
  });

  it("returns true when additional unrelated capabilities are present", () => {
    const caps = [
      "foo.bar",
      "another.capability",
      "transaction.signRaw",
      "yet.another",
    ];
    expect(isXRPLSupportEnabled(caps)).toBe(true);
  });
});

describe("isTezosChain", () => {
  it("matches both Tezos chain-id forms", () => {
    expect(isTezosChain("tezos:NetXdQprcVkpaWU")).toBe(true);
    expect(isTezosChain("tezos:mainnet")).toBe(true);
  });

  it("does not match other namespaces", () => {
    expect(isTezosChain("eip155:1")).toBe(false);
    expect(isTezosChain("solana:5eykt4UsFv8P8NJdTREpY1vzqKqZKvdp")).toBe(false);
  });
});

describe("isTezosSupportEnabled", () => {
  it("requires transaction.signRaw, message.sign and account.getPublicKey", () => {
    expect(
      isTezosSupportEnabled([
        "transaction.signRaw",
        "message.sign",
        "account.getPublicKey",
      ]),
    ).toBe(true);
  });

  it("returns false when any capability is missing", () => {
    expect(
      isTezosSupportEnabled(["transaction.signRaw", "message.sign"]),
    ).toBe(false);
    expect(
      isTezosSupportEnabled(["transaction.signRaw", "account.getPublicKey"]),
    ).toBe(false);
    expect(
      isTezosSupportEnabled(["message.sign", "account.getPublicKey"]),
    ).toBe(false);
    expect(isTezosSupportEnabled([])).toBe(false);
  });
});

describe("isCosmosChain", () => {
  it("matches the registered Babylon chain id", () => {
    expect(isCosmosChain("cosmos:bbn-1")).toBe(true);
  });

  it("does not match unregistered cosmos chains", () => {
    // Exact match only — another cosmos chain must not reach the babylon handler.
    expect(isCosmosChain("cosmos:osmosis-1")).toBe(false);
    expect(isCosmosChain("cosmos:1")).toBe(false);
  });

  it("does not match other namespaces", () => {
    expect(isCosmosChain("eip155:1")).toBe(false);
    expect(isCosmosChain("tezos:mainnet")).toBe(false);
  });
});

describe("isCosmosSupportEnabled", () => {
  it("requires transaction.signRaw and account.getPublicKey", () => {
    expect(
      isCosmosSupportEnabled([
        "transaction.signRaw",
        "account.getPublicKey",
      ]),
    ).toBe(true);
  });

  it("returns false when any capability is missing", () => {
    expect(isCosmosSupportEnabled(["transaction.signRaw"])).toBe(false);
    expect(isCosmosSupportEnabled(["account.getPublicKey"])).toBe(false);
    expect(isCosmosSupportEnabled([])).toBe(false);
  });
});

describe("isSuiChain", () => {
  it("matches the registered Sui chain ids", () => {
    expect(isSuiChain("sui:mainnet")).toBe(true);
    expect(isSuiChain("sui:testnet")).toBe(true);
  });

  it("does not match unregistered Sui networks", () => {
    expect(isSuiChain("sui:devnet")).toBe(false);
    expect(isSuiChain("sui:localnet")).toBe(false);
  });

  it("does not match other namespaces", () => {
    expect(isSuiChain("tezos:mainnet")).toBe(false);
    expect(isSuiChain("eip155:1")).toBe(false);
  });
});

describe("isSuiSupportEnabled", () => {
  const desktopMin = SUI_MIN_VERSIONS["ledger-live-desktop"];
  const mobileMin = SUI_MIN_VERSIONS["ledger-live-mobile"];

  it("returns true from the minimum desktop and mobile versions", () => {
    expect(
      isSuiSupportEnabled(createWalletInfo("ledger-live-desktop", desktopMin)),
    ).toBe(true);
    expect(
      isSuiSupportEnabled(createWalletInfo("ledger-live-mobile", mobileMin)),
    ).toBe(true);
  });

  it("returns false below the minimum version", () => {
    expect(
      isSuiSupportEnabled(createWalletInfo("ledger-live-desktop", "4.27.1")),
    ).toBe(false);
    expect(
      isSuiSupportEnabled(createWalletInfo("ledger-live-mobile", "4.26.1")),
    ).toBe(false);
  });

  it("includes the release candidates of the first Sui release, not earlier ones", () => {
    expect(
      isSuiSupportEnabled(
        createWalletInfo("ledger-live-desktop", "4.30.0-next.0"),
      ),
    ).toBe(true);
    expect(
      isSuiSupportEnabled(
        createWalletInfo("ledger-live-mobile", "4.30.0-next.3"),
      ),
    ).toBe(true);
    expect(
      isSuiSupportEnabled(
        createWalletInfo("ledger-live-desktop", "4.29.0-next.0"),
      ),
    ).toBe(false);
  });

  it("returns false for an unknown wallet or a missing version", () => {
    expect(
      isSuiSupportEnabled(createWalletInfo("other-wallet", "999.0.0")),
    ).toBe(false);
    expect(isSuiSupportEnabled(createWalletInfo("ledger-live-desktop"))).toBe(
      false,
    );
  });
});

describe("getErrorMessage", () => {
  it("returns error.message for Error instances", () => {
    const err = new Error("Something went wrong");
    expect(getErrorMessage(err)).toBe("Something went wrong");
  });

  it("returns String(value) for non-Error values", () => {
    expect(getErrorMessage("oops")).toBe("oops");
    expect(getErrorMessage(42)).toBe("42");
    expect(getErrorMessage({ foo: "bar" })).toBe('{"foo":"bar"}');
  });

  it("returns the serialization error for circular objects", () => {
    const circular: { foo: string; self?: unknown } = { foo: "bar" };
    circular.self = circular;

    expect(getErrorMessage(circular)).toBe("Could not stringify error");
  });

  describe("getSafeRedirectUrl", () => {
    it("returns valid http and custom scheme urls", () => {
      expect(
        getSafeRedirectUrl({ universal: "https://app.uniswap.org/swap" }),
      ).toBe("https://app.uniswap.org/swap");
      expect(getSafeRedirectUrl({ native: "uniswap://" })).toBe("uniswap://");
    });

    it("prefers native over universal", () => {
      expect(
        getSafeRedirectUrl({
          native: "uniswap://",
          universal: "https://app.uniswap.org",
        }),
      ).toBe("uniswap://");
    });

    it.each([
      "ledgerwallet://discover/foo",
      "ledgerlive://swap",
      "LedgerWallet://discover/foo",
      "  ledgerlive://swap",
      "javascript:alert(1)",
      "data:text/html,<script>alert(1)</script>",
      "file:///etc/passwd",
      "not a url",
    ])("rejects %s", (url) => {
      expect(getSafeRedirectUrl({ native: url })).toBeUndefined();
      expect(getSafeRedirectUrl({ universal: url })).toBeUndefined();
    });

    it("falls back to universal when native is not allowed", () => {
      expect(
        getSafeRedirectUrl({
          native: "ledgerwallet://discover/foo",
          universal: "https://app.uniswap.org/",
        }),
      ).toBe("https://app.uniswap.org/");
    });

    it("returns undefined when no redirect is provided", () => {
      expect(getSafeRedirectUrl()).toBeUndefined();
      expect(getSafeRedirectUrl({})).toBeUndefined();
    });
  });
});
