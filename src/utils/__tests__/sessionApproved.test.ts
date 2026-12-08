import type { WalletAPIClient } from "@ledgerhq/wallet-api-client";
import type { Verify } from "@walletconnect/types";
import { describe, expect, it, vi } from "vitest";
import {
  buildSessionApprovedParams,
  notifySessionApproved,
} from "../sessionApproved";

const session = {
  topic: "topic-1",
  peer: {
    publicKey: "key",
    metadata: {
      name: "Hyperliquid",
      description: "",
      url: "https://app.hyperliquid.xyz",
      icons: [],
    },
  },
};

const verifyContext: Verify.Context = {
  verified: {
    origin: "https://app.hyperliquid.xyz",
    validation: "VALID",
    verifyUrl: "https://verify.walletconnect.org",
  },
};

describe("buildSessionApprovedParams", () => {
  it("sends the dApp metadata with the Verify API verdict", () => {
    expect(buildSessionApprovedParams(session, verifyContext)).toEqual({
      topic: "topic-1",
      name: "Hyperliquid",
      url: "https://app.hyperliquid.xyz",
      verifiedOrigin: "https://app.hyperliquid.xyz",
      validation: "VALID",
      isScam: false,
    });
  });

  it("flags a scam verdict", () => {
    const scamContext: Verify.Context = {
      verified: { ...verifyContext.verified, isScam: true },
    };

    expect(buildSessionApprovedParams(session, scamContext).isScam).toBe(true);
  });

  it("leaves the verdict out when there is no verify context", () => {
    expect(buildSessionApprovedParams(session, undefined)).toEqual({
      topic: "topic-1",
      name: "Hyperliquid",
      url: "https://app.hyperliquid.xyz",
      verifiedOrigin: undefined,
      validation: undefined,
      isScam: false,
    });
  });
});

describe("notifySessionApproved", () => {
  const params = buildSessionApprovedParams(session, verifyContext);

  it("sends the custom request to Ledger Wallet", async () => {
    const request = vi.fn().mockResolvedValue(undefined);
    const client = { request } as unknown as WalletAPIClient;

    await expect(notifySessionApproved(client, params)).resolves.toBe(true);
    expect(request).toHaveBeenCalledWith(
      "custom.walletconnect.sessionApproved",
      params,
    );
  });

  it("resolves false when Ledger Wallet does not handle the request", async () => {
    const request = vi.fn().mockRejectedValue(new Error("Method not found"));
    const client = { request } as unknown as WalletAPIClient;

    await expect(notifySessionApproved(client, params)).resolves.toBe(false);
  });
});
