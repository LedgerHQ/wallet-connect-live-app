import { afterEach, describe, expect, it, vi } from "vitest";
import { NotInLedgerWallet } from "@/components/NotInLedgerWallet";
import { DOWNLOAD_URL, getOpenInLedgerWalletUrl } from "@/utils/ledgerWallet";
import { render, screen } from "@/tests/test.utils";
import { fireEvent } from "@testing-library/react";
import {
  detectLedgerWalletHost,
  hasLedgerWalletBridge,
} from "@/store/wallet-api.store";

describe("Not In Ledger Wallet Screen", () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("Page should have correct DOM", async () => {
    render(<NotInLedgerWallet />);

    expect(
      await screen.findByTestId("not-in-ledger-wallet-logo"),
    ).toBeVisible();
    expect(await screen.findByText(/notInLedgerWallet.title/)).toBeVisible();
    expect(await screen.findByText(/notInLedgerWallet.desc/)).toBeVisible();
    expect(await screen.findByText(/notInLedgerWallet.open/)).toBeVisible();
    expect(await screen.findByText(/notInLedgerWallet.download/)).toBeVisible();
  });

  it("Download button should open the download page", async () => {
    const open = vi.spyOn(window, "open").mockImplementation(() => null);
    render(<NotInLedgerWallet />);

    fireEvent.click(await screen.findByTestId("not-in-ledger-wallet-download"));

    expect(open).toHaveBeenCalledWith(
      DOWNLOAD_URL,
      "_blank",
      "noopener,noreferrer",
    );
  });
});

describe("getOpenInLedgerWalletUrl", () => {
  it("should deeplink to the live app in discover", () => {
    expect(getOpenInLedgerWalletUrl("")).toEqual(
      "ledgerwallet://discover/ledger-wallet-connect",
    );
    expect(getOpenInLedgerWalletUrl("?theme=light&lang=fr")).toEqual(
      "ledgerwallet://discover/ledger-wallet-connect",
    );
  });

  it("should forward the WalletConnect uri", () => {
    const uri = "wc:abc@2?relay-protocol=irn&symKey=123";
    const url = new URL(
      getOpenInLedgerWalletUrl(`?uri=${encodeURIComponent(uri)}`),
    );

    expect(url.searchParams.get("uri")).toEqual(uri);
  });

  it("should forward the existing session request params", () => {
    const url = new URL(
      getOpenInLedgerWalletUrl(
        "?theme=dark&requestId=42&sessionTopic=topic123",
      ),
    );

    expect(url.searchParams.get("requestId")).toEqual("42");
    expect(url.searchParams.get("sessionTopic")).toEqual("topic123");
    expect(url.searchParams.has("theme")).toBe(false);
  });
});

describe("detectLedgerWalletHost", () => {
  function fakeWindow(props: Record<string, unknown> = {}) {
    const win = { ...props } as Record<string, unknown>;
    win.self = win;
    if (!("top" in props)) {
      Object.defineProperty(win, "top", { value: win });
    }
    return win as unknown as Window;
  }

  it("should detect the desktop Electron webview", () => {
    expect(detectLedgerWalletHost(fakeWindow({ ElectronWebview: {} }))).toBe(
      true,
    );
  });

  it("should detect the mobile React Native webview", () => {
    expect(detectLedgerWalletHost(fakeWindow({ ReactNativeWebView: {} }))).toBe(
      true,
    );
  });

  it("should detect an iframe embed (Ledger Enterprise)", () => {
    expect(detectLedgerWalletHost(fakeWindow({ top: {} }))).toBe(true);
  });

  it("should detect an iframe when accessing top throws", () => {
    const win = fakeWindow({ top: undefined });
    Object.defineProperty(win, "top", {
      get() {
        throw new Error("SecurityError");
      },
    });
    expect(detectLedgerWalletHost(win)).toBe(true);
  });

  it("should not detect a top level browser tab", () => {
    expect(detectLedgerWalletHost(fakeWindow())).toBe(false);
  });

  describe("hasLedgerWalletBridge", () => {
    it("is true on Ledger Wallet desktop and mobile", () => {
      expect(hasLedgerWalletBridge(fakeWindow({ ElectronWebview: {} }))).toBe(
        true,
      );
      expect(
        hasLedgerWalletBridge(fakeWindow({ ReactNativeWebView: {} })),
      ).toBe(true);
    });

    it("is false in an iframe without a bridge (Ledger Enterprise)", () => {
      expect(hasLedgerWalletBridge(fakeWindow({ top: {} }))).toBe(false);
    });
  });
});
