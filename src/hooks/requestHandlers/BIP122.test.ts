/**
 * @vitest-environment node
 * PSBTs are decoded with `@ledgerhq/psbtv2`, whose `fromV0` hands a `Buffer` to bitcoinjs-lib.
 * Under jsdom, Node's `Buffer` and the global `Uint8Array` come from different realms, so
 * bitcoinjs-lib's Uint8Array check fails; in the browser the polyfilled `Buffer` shares the realm.
 */
import {
  BIP122_QUERY_METHODS,
  BIP122_SIGNING_METHODS,
} from "@/data/methods/BIP122.methods";
import { Account, WalletAPIClient } from "@ledgerhq/wallet-api-client";
import type { IWalletKit } from "@reown/walletkit";
import { PsbtV2 } from "@ledgerhq/psbtv2";
import BigNumber from "bignumber.js";
import { networks, payments, Psbt } from "bitcoinjs-lib";
import { vi } from "vitest";
import {
  isBip122SignMessagePathSupported,
  isDerivedAppPsbtSupportEnabled,
} from "@/utils/helper.util";
import { getBip122Network } from "@/utils/psbt";
import { handleBIP122Request } from "./BIP122";
import * as utils from "./utils";

vi.mock("@/utils/helper.util", async (importOriginal) => ({
  ...(await importOriginal()),
  isBip122SignMessagePathSupported: vi.fn(() => true),
  isDerivedAppPsbtSupportEnabled: vi.fn(() => true),
}));

vi.mock("./utils", async (importOriginal) => ({
  ...(await importOriginal()),
  acceptRequest: vi.fn(),
  rejectRequest: vi.fn(),
}));

const BTC_CHAIN_ID = "bip122:000000000019d6689c085ae165831e93";

// Build a P2WPKH script from a raw hash160 as Uint8Array.
// bitcoinjs-lib v7 requires Uint8Array (not Buffer subclass) for payment script fields.
const testHash160 = new Uint8Array(20).fill(0xab);
const testScript = new Uint8Array([0x00, 0x14, ...testHash160]); // OP_0 PUSH20 <hash160>
const { address: testAddress } = payments.p2wpkh({
  output: testScript,
  network: networks.bitcoin,
});

function buildTestPsbt(): string {
  const psbt = new Psbt({ network: networks.bitcoin });
  psbt.addInput({
    hash: new Uint8Array(32).fill(0x01),
    index: 0,
    witnessUtxo: { script: testScript, value: 100_000n },
  });
  psbt.addOutput({ address: testAddress!, value: 50_000n });
  return psbt.toBase64();
}

const testPsbt = buildTestPsbt();

function makeAccount(overrides: Partial<Account> = {}): Account {
  return {
    id: "bitcoin-account-id",
    name: "Bitcoin Account",
    address: testAddress!,
    currency: "bitcoin",
    blockHeight: 0,
    balance: BigNumber(0),
    spendableBalance: BigNumber(0),
    lastSyncDate: new Date(),
    ...overrides,
  };
}

function makeClient(
  signPsbtImpl: () => Promise<{ psbtSigned: string; txHash?: string }>,
  getAddressesImpl?: (accountId: string) => Promise<{ address: string }[]>,
): WalletAPIClient {
  const defaultGetAddresses = (accountId: string) => {
    const account = [makeAccount()].find((a) => a.id === accountId);
    return Promise.resolve(account ? [{ address: account.address }] : []);
  };
  return {
    bitcoin: {
      signPsbt: vi.fn(signPsbtImpl),
      getAddresses: vi.fn(getAddressesImpl ?? defaultGetAddresses),
    },
  } as unknown as WalletAPIClient;
}

const walletkit = {} as IWalletKit;
const topic = "topic";
const requestId = 0;

describe("handleBIP122Request — BIP122_SIGN_MESSAGE", () => {
  beforeEach(() => vi.clearAllMocks());

  const olderAddress = "bc1qolderaddress";
  const olderPath = "m/84'/0'/0'/0/3";
  const otherAccountAddress = "bc1qar0srrr7xfkvy5l643lydnw9re59gtzzwf5mdq";
  const walletInfo = {
    tracking: false,
    wallet: { name: "ledger-live-desktop", version: "4.30.0" },
  };

  function callSignMessage(
    options: {
      account?: string;
      address?: string;
      accounts?: Account[];
      approvedAccountByAddress?: ReadonlyMap<string, Account>;
      withWalletInfo?: boolean;
      getAddressesImpl?: () => Promise<{ address: string; path?: string }[]>;
    } = {},
  ) {
    const sign = vi.fn(() => Promise.resolve(Buffer.from("signature")));
    const getAddresses = vi.fn(
      options.getAddressesImpl ??
        (() =>
          Promise.resolve([
            { address: testAddress!, path: "m/84'/0'/0'/0/0" },
            { address: olderAddress, path: olderPath },
          ])),
    );
    const client = {
      message: { sign },
      bitcoin: { getAddresses },
    } as unknown as WalletAPIClient;
    const call = handleBIP122Request(
      {
        method: BIP122_SIGNING_METHODS.BIP122_SIGN_MESSAGE,
        params: {
          message: "hello",
          account: options.account ?? testAddress!,
          ...(options.address !== undefined && { address: options.address }),
        },
      },
      topic,
      requestId,
      BTC_CHAIN_ID,
      {
        accounts: options.accounts ?? [makeAccount()],
        ...(options.approvedAccountByAddress && {
          approvedAccountByAddress: options.approvedAccountByAddress,
        }),
        client,
        walletkit,
        ...(options.withWalletInfo !== false && { walletInfo }),
      },
    );
    return { sign, getAddresses, call };
  }

  it("signs with the current receive address without a path", async () => {
    const acceptSpy = vi.spyOn(utils, "acceptRequest");
    const { sign, getAddresses, call } = callSignMessage({
      address: testAddress!,
    });

    await call;

    expect(getAddresses).not.toHaveBeenCalled();
    expect(sign).toHaveBeenCalledWith(
      "bitcoin-account-id",
      Buffer.from("hello"),
      undefined,
    );
    expect(acceptSpy).toHaveBeenCalledWith(
      walletkit,
      topic,
      requestId,
      expect.objectContaining({ address: testAddress }),
    );
  });

  it("signs with the current receive address when address param is omitted", async () => {
    const acceptSpy = vi.spyOn(utils, "acceptRequest");
    const { sign, getAddresses, call } = callSignMessage();

    await call;

    expect(getAddresses).not.toHaveBeenCalled();
    expect(sign).toHaveBeenCalledWith(
      "bitcoin-account-id",
      Buffer.from("hello"),
      undefined,
    );
    expect(acceptSpy).toHaveBeenCalledWith(
      walletkit,
      topic,
      requestId,
      expect.objectContaining({ address: testAddress }),
    );
  });

  it("signs with another address of the session account using its path", async () => {
    const acceptSpy = vi.spyOn(utils, "acceptRequest");
    const { sign, call } = callSignMessage({ address: olderAddress });

    await call;

    expect(isBip122SignMessagePathSupported).toHaveBeenCalledWith(walletInfo);
    expect(sign).toHaveBeenCalledWith(
      "bitcoin-account-id",
      Buffer.from("hello"),
      { path: olderPath },
    );
    expect(acceptSpy).toHaveBeenCalledWith(
      walletkit,
      topic,
      requestId,
      expect.objectContaining({ address: olderAddress }),
    );
  });

  it("rejects with unsupportedAccounts when the address is not in the session account", async () => {
    const rejectSpy = vi.spyOn(utils, "rejectRequest");
    const { sign, call } = callSignMessage({ address: "bc1qunknownaddress" });

    await call;

    expect(sign).not.toHaveBeenCalled();
    expect(rejectSpy).toHaveBeenCalledWith(
      walletkit,
      topic,
      requestId,
      utils.Errors.unsupportedAccounts,
      5103,
    );
  });

  it("rejects with unsupportedAccounts when address belongs to another account", async () => {
    const rejectSpy = vi.spyOn(utils, "rejectRequest");
    const otherAccount = makeAccount({
      id: "other-bitcoin-account-id",
      address: otherAccountAddress,
    });
    const { sign, call } = callSignMessage({
      account: testAddress!,
      address: otherAccountAddress,
      accounts: [makeAccount(), otherAccount],
    });

    await call;

    expect(sign).not.toHaveBeenCalled();
    expect(rejectSpy).toHaveBeenCalledWith(
      walletkit,
      topic,
      requestId,
      utils.Errors.unsupportedAccounts,
      5103,
    );
  });

  it("rejects with unsupportedAccounts when account is not in accounts", async () => {
    const rejectSpy = vi.spyOn(utils, "rejectRequest");
    const { sign, getAddresses, call } = callSignMessage({
      account: "bc1qunknownaccount",
      address: olderAddress,
    });

    await call;

    expect(getAddresses).not.toHaveBeenCalled();
    expect(sign).not.toHaveBeenCalled();
    expect(rejectSpy).toHaveBeenCalledWith(
      walletkit,
      topic,
      requestId,
      utils.Errors.unsupportedAccounts,
      5103,
    );
  });

  it.each([
    [
      "returns an entry without a path",
      () => Promise.resolve([{ address: olderAddress }]),
    ],
    ["throws", () => Promise.reject(new Error("Unsupported method"))],
  ])(
    "rejects with unsupportedAccounts when getAddresses %s",
    async (_, getAddressesImpl) => {
      const rejectSpy = vi.spyOn(utils, "rejectRequest");
      const { sign, call } = callSignMessage({
        address: olderAddress,
        getAddressesImpl,
      });

      await call;

      expect(sign).not.toHaveBeenCalled();
      expect(rejectSpy).toHaveBeenCalledWith(
        walletkit,
        topic,
        requestId,
        utils.Errors.unsupportedAccounts,
        5103,
      );
    },
  );

  it("rejects another address with unsupportedAccounts when the wallet can't sign with a path", async () => {
    vi.mocked(isBip122SignMessagePathSupported).mockReturnValueOnce(false);
    const rejectSpy = vi.spyOn(utils, "rejectRequest");
    const { sign, getAddresses, call } = callSignMessage({
      address: olderAddress,
    });

    await call;

    expect(getAddresses).not.toHaveBeenCalled();
    expect(sign).not.toHaveBeenCalled();
    expect(rejectSpy).toHaveBeenCalledWith(
      walletkit,
      topic,
      requestId,
      utils.Errors.unsupportedAccounts,
      5103,
    );
  });

  it("rejects another address with unsupportedAccounts when walletInfo is unknown", async () => {
    const rejectSpy = vi.spyOn(utils, "rejectRequest");
    const { sign, getAddresses, call } = callSignMessage({
      address: olderAddress,
      withWalletInfo: false,
    });

    await call;

    expect(getAddresses).not.toHaveBeenCalled();
    expect(sign).not.toHaveBeenCalled();
    expect(rejectSpy).toHaveBeenCalledWith(
      walletkit,
      topic,
      requestId,
      utils.Errors.unsupportedAccounts,
      5103,
    );
  });

  it("still signs with the current receive address when the wallet can't sign with a path", async () => {
    vi.mocked(isBip122SignMessagePathSupported).mockReturnValueOnce(false);
    const { sign, call } = callSignMessage({ address: testAddress! });

    await call;

    expect(sign).toHaveBeenCalledWith(
      "bitcoin-account-id",
      Buffer.from("hello"),
      undefined,
    );
  });

  it("matches Bech32 addresses case-insensitively", async () => {
    const acceptSpy = vi.spyOn(utils, "acceptRequest");
    const { sign, call } = callSignMessage({
      account: testAddress!.toUpperCase(),
      address: olderAddress.toUpperCase(),
    });

    await call;

    expect(sign).toHaveBeenCalledWith(
      "bitcoin-account-id",
      Buffer.from("hello"),
      { path: olderPath },
    );
    expect(acceptSpy).toHaveBeenCalledWith(
      walletkit,
      topic,
      requestId,
      expect.objectContaining({ address: olderAddress }),
    );
  });

  it("rejects a case-altered Base58Check address for both current and older addresses", async () => {
    const base58Current = "1A1zP1eP5QGefi2DMPTfTL5SLmv7DivfNa";
    const base58Older = "1BoatSLRHtKNngkdXEeobR76b53LETtpyT";
    const base58Account = makeAccount({ address: base58Current });
    const getAddressesImpl = () =>
      Promise.resolve([
        { address: base58Current, path: "m/44'/0'/0'/0/0" },
        { address: base58Older, path: "m/44'/0'/0'/0/1" },
      ]);

    const rejectSpy = vi.spyOn(utils, "rejectRequest");

    const currentMismatch = callSignMessage({
      account: base58Current,
      address: base58Current.toLowerCase(),
      accounts: [base58Account],
      getAddressesImpl,
    });
    await currentMismatch.call;
    expect(currentMismatch.sign).not.toHaveBeenCalled();

    const olderMismatch = callSignMessage({
      account: base58Current,
      address: base58Older.toLowerCase(),
      accounts: [base58Account],
      getAddressesImpl,
    });
    await olderMismatch.call;
    expect(olderMismatch.sign).not.toHaveBeenCalled();

    expect(rejectSpy).toHaveBeenCalledTimes(2);
    expect(rejectSpy).toHaveBeenNthCalledWith(
      1,
      walletkit,
      topic,
      requestId,
      utils.Errors.unsupportedAccounts,
      5103,
    );
    expect(rejectSpy).toHaveBeenNthCalledWith(
      2,
      walletkit,
      topic,
      requestId,
      utils.Errors.unsupportedAccounts,
      5103,
    );
  });

  it("resolves params.account through approvedAccountByAddress after receive address rotation", async () => {
    const rotatedAccount = makeAccount({ address: testAddress! });
    const approvedAccountByAddress = new Map([[olderAddress, rotatedAccount]]);

    // Signing the rotated current receive address works without path or getAddresses
    vi.mocked(isBip122SignMessagePathSupported).mockReturnValueOnce(false);
    const currentRes = callSignMessage({
      account: olderAddress,
      address: testAddress!,
      accounts: [rotatedAccount],
      approvedAccountByAddress,
    });
    await currentRes.call;
    expect(currentRes.getAddresses).not.toHaveBeenCalled();
    expect(currentRes.sign).toHaveBeenCalledWith(
      "bitcoin-account-id",
      Buffer.from("hello"),
      undefined,
    );

    // Signing the previously approved address uses its derivation path
    const previousRes = callSignMessage({
      account: olderAddress,
      accounts: [rotatedAccount],
      approvedAccountByAddress,
    });
    await previousRes.call;
    expect(previousRes.sign).toHaveBeenCalledWith(
      "bitcoin-account-id",
      Buffer.from("hello"),
      { path: olderPath },
    );
  });
});

describe("handleBIP122Request — BIP122_SIGN_MESSAGE_LEGACY", () => {
  beforeEach(() => vi.clearAllMocks());

  it("rejects with unsupportedAccounts when no account matches the address", async () => {
    const rejectSpy = vi.spyOn(utils, "rejectRequest");

    await handleBIP122Request(
      {
        method: BIP122_SIGNING_METHODS.BIP122_SIGN_MESSAGE_LEGACY,
        params: { message: "hello", address: "bc1qunknownaddress" },
      },
      topic,
      requestId,
      BTC_CHAIN_ID,
      {
        accounts: [makeAccount()],
        client: makeClient(() => Promise.resolve({ psbtSigned: "irrelevant" })),
        walletkit,
      },
    );

    expect(rejectSpy).toHaveBeenCalledWith(
      walletkit,
      topic,
      requestId,
      utils.Errors.unsupportedAccounts,
      5103,
    );
  });
});

describe("handleBIP122Request — BIP122_SIGN_PSBT", () => {
  beforeEach(() => vi.clearAllMocks());

  it("rejects with unsupportedMethods when wallet capabilities lack PSBT support", async () => {
    const rejectSpy = vi.spyOn(utils, "rejectRequest");

    await handleBIP122Request(
      {
        method: BIP122_SIGNING_METHODS.BIP122_SIGN_PSBT,
        params: { account: testAddress!, psbt: testPsbt },
      },
      topic,
      requestId,
      BTC_CHAIN_ID,
      {
        accounts: [makeAccount()],
        client: makeClient(() => Promise.resolve({ psbtSigned: "irrelevant" })),
        walletkit,
        walletCapabilities: [],
      },
    );

    expect(rejectSpy).toHaveBeenCalledWith(
      walletkit,
      topic,
      requestId,
      utils.Errors.unsupportedMethods,
      5101,
    );
    expect(vi.spyOn(utils, "acceptRequest")).not.toHaveBeenCalled();
  });

  it("rejects with txDeclined when no account matches the address and chain", async () => {
    const rejectSpy = vi.spyOn(utils, "rejectRequest");

    await handleBIP122Request(
      {
        method: BIP122_SIGNING_METHODS.BIP122_SIGN_PSBT,
        params: { account: testAddress!, psbt: testPsbt },
      },
      topic,
      requestId,
      BTC_CHAIN_ID,
      {
        accounts: [],
        client: makeClient(() => Promise.resolve({ psbtSigned: "irrelevant" })),
        walletkit,
        walletCapabilities: ["bitcoin.signPsbt"],
      },
    );

    expect(rejectSpy).toHaveBeenCalledWith(
      walletkit,
      topic,
      requestId,
      utils.Errors.txDeclined,
    );
  });

  it("re-throws when the PSBT string cannot be decoded", async () => {
    await expect(
      handleBIP122Request(
        {
          method: BIP122_SIGNING_METHODS.BIP122_SIGN_PSBT,
          params: { account: testAddress!, psbt: "not-a-valid-psbt" },
        },
        topic,
        requestId,
        BTC_CHAIN_ID,
        {
          accounts: [makeAccount()],
          client: makeClient(() =>
            Promise.resolve({ psbtSigned: "irrelevant" }),
          ),
          walletkit,
          walletCapabilities: ["bitcoin.signPsbt"],
        },
      ),
    ).rejects.toThrow(/Invalid PSBT format/);
  });

  it("rejects with txDeclined when PSBT inputs don't belong to the account", async () => {
    const rejectSpy = vi.spyOn(utils, "rejectRequest");
    // Use an account address that is valid bech32 but different from testAddress
    // (which is derived from testHash160 and embedded in the PSBT inputs)
    const wrongAddress = "bc1qar0srrr7xfkvy5l643lydnw9re59gtzzwf5mdq";

    await handleBIP122Request(
      {
        method: BIP122_SIGNING_METHODS.BIP122_SIGN_PSBT,
        params: { account: wrongAddress, psbt: testPsbt },
      },
      topic,
      requestId,
      BTC_CHAIN_ID,
      {
        accounts: [makeAccount({ address: wrongAddress })],
        client: makeClient(
          () => Promise.resolve({ psbtSigned: "irrelevant" }),
          () => Promise.resolve([{ address: wrongAddress }]),
        ),
        walletkit,
        walletCapabilities: ["bitcoin.signPsbt"],
      },
    );

    expect(rejectSpy).toHaveBeenCalledWith(
      walletkit,
      topic,
      requestId,
      utils.Errors.txDeclined,
    );
  });

  it("rejects with txDeclined when a signInput index is out of bounds", async () => {
    const rejectSpy = vi.spyOn(utils, "rejectRequest");

    await handleBIP122Request(
      {
        method: BIP122_SIGNING_METHODS.BIP122_SIGN_PSBT,
        params: {
          account: testAddress!,
          psbt: testPsbt,
          signInputs: [{ address: testAddress!, index: 99 }],
        },
      },
      topic,
      requestId,
      BTC_CHAIN_ID,
      {
        accounts: [makeAccount()],
        client: makeClient(() => Promise.resolve({ psbtSigned: "irrelevant" })),
        walletkit,
        walletCapabilities: ["bitcoin.signPsbt"],
      },
    );

    expect(rejectSpy).toHaveBeenCalledWith(
      walletkit,
      topic,
      requestId,
      utils.Errors.txDeclined,
    );
  });

  it("accepts with the signed PSBT and no txid when broadcast is omitted", async () => {
    const acceptSpy = vi.spyOn(utils, "acceptRequest");
    const client = makeClient(() =>
      Promise.resolve({ psbtSigned: "signed-base64" }),
    );

    await handleBIP122Request(
      {
        method: BIP122_SIGNING_METHODS.BIP122_SIGN_PSBT,
        params: { account: testAddress!, psbt: testPsbt },
      },
      topic,
      requestId,
      BTC_CHAIN_ID,
      {
        accounts: [makeAccount()],
        client,
        walletkit,
        walletCapabilities: ["bitcoin.signPsbt"],
      },
    );

    expect(acceptSpy).toHaveBeenCalledWith(walletkit, topic, requestId, {
      psbt: "signed-base64",
    });
  });

  it("accepts with the signed PSBT and txid when broadcast is true", async () => {
    const acceptSpy = vi.spyOn(utils, "acceptRequest");
    const client = makeClient(() =>
      Promise.resolve({ psbtSigned: "signed-base64", txHash: "abc123" }),
    );

    await handleBIP122Request(
      {
        method: BIP122_SIGNING_METHODS.BIP122_SIGN_PSBT,
        params: { account: testAddress!, psbt: testPsbt, broadcast: true },
      },
      topic,
      requestId,
      BTC_CHAIN_ID,
      {
        accounts: [makeAccount()],
        client,
        walletkit,
        walletCapabilities: ["bitcoin.signPsbt"],
      },
    );

    expect(acceptSpy).toHaveBeenCalledWith(walletkit, topic, requestId, {
      psbt: "signed-base64",
      txid: "abc123",
    });
  });

  it("rejects with txDeclined when the user cancels during signing", async () => {
    const rejectSpy = vi.spyOn(utils, "rejectRequest");
    const cancel = new Error("User cancelled");
    const client = makeClient(() => Promise.reject(cancel));

    await handleBIP122Request(
      {
        method: BIP122_SIGNING_METHODS.BIP122_SIGN_PSBT,
        params: { account: testAddress!, psbt: testPsbt },
      },
      topic,
      requestId,
      BTC_CHAIN_ID,
      {
        accounts: [makeAccount()],
        client,
        walletkit,
        walletCapabilities: ["bitcoin.signPsbt"],
      },
    );

    expect(rejectSpy).toHaveBeenCalledWith(
      walletkit,
      topic,
      requestId,
      utils.Errors.txDeclined,
      undefined,
      expect.any(Error),
    );
  });

  it("re-throws non-cancellation errors from the signing call", async () => {
    const client = makeClient(() =>
      Promise.reject(new Error("Network failure")),
    );

    await expect(
      handleBIP122Request(
        {
          method: BIP122_SIGNING_METHODS.BIP122_SIGN_PSBT,
          params: { account: testAddress!, psbt: testPsbt },
        },
        topic,
        requestId,
        BTC_CHAIN_ID,
        {
          accounts: [makeAccount()],
          client,
          walletkit,
          walletCapabilities: ["bitcoin.signPsbt"],
        },
      ),
    ).rejects.toThrow("Network failure");
  });
});

describe("handleBIP122Request — BIP122_SIGN_PSBT device app selection", () => {
  beforeEach(() => vi.clearAllMocks());

  const TESTNET_CHAIN_ID = "bip122:000000000933ea01ad0ee984209779ba";
  const { address: testnetAddress } = payments.p2wpkh({
    output: testScript,
    network: networks.testnet,
  });
  const testnetAccount = makeAccount({
    id: "bitcoin-testnet-account-id",
    address: testnetAddress!,
    currency: "bitcoin_testnet",
  });
  const hashiKey = new Uint8Array([
    0xfc, 0x05, 0x68, 0x61, 0x73, 0x68, 0x69, 0x00,
  ]);
  const suiRecipient = new Uint8Array(32).fill(0x11);

  function buildDepositPsbt(network: networks.Network, withField: boolean) {
    const psbt = new Psbt({ network });
    psbt.setVersion(2);
    psbt.addInput({
      hash: new Uint8Array(32).fill(0x01),
      index: 0,
      witnessUtxo: { script: testScript, value: 100_000n },
    });
    psbt.addOutput({
      script: new Uint8Array([0x51, 0x20, ...new Uint8Array(32).fill(0x22)]),
      value: 60_000n,
    });
    psbt.addOutput({ script: testScript, value: 39_000n });
    if (withField) {
      psbt.addUnknownKeyValToOutput(0, { key: hashiKey, value: suiRecipient });
    }
    return psbt;
  }

  const walletInfo = {
    tracking: false,
    wallet: { name: "ledger-live-desktop", version: "1.0.0" },
  };

  function signOn(
    chainId: string,
    account: Account,
    psbt: string,
    options: {
      broadcast?: boolean;
      txHash?: string;
      withWalletInfo?: boolean;
    } = {},
  ) {
    const signPsbt = vi.fn(() =>
      Promise.resolve({ psbtSigned: "signed-base64", txHash: options.txHash }),
    );
    const client = {
      bitcoin: {
        signPsbt,
        getAddresses: vi.fn(() =>
          Promise.resolve([{ address: account.address }]),
        ),
      },
    } as unknown as WalletAPIClient;
    const run = handleBIP122Request(
      {
        method: BIP122_SIGNING_METHODS.BIP122_SIGN_PSBT,
        params: {
          account: account.address,
          psbt,
          ...(options.broadcast !== undefined && {
            broadcast: options.broadcast,
          }),
        },
      },
      topic,
      requestId,
      chainId,
      {
        accounts: [account],
        client,
        walletkit,
        walletCapabilities: ["bitcoin.signPsbt"],
        ...(options.withWalletInfo !== false && { walletInfo }),
      },
    );
    return { signPsbt, run };
  }

  it("asks for the derived app when a PSBTv0 carries the Hashi deposit field", async () => {
    const psbt = buildDepositPsbt(networks.testnet, true).toBase64();
    const { signPsbt, run } = signOn(TESTNET_CHAIN_ID, testnetAccount, psbt);
    await run;

    expect(signPsbt).toHaveBeenCalledWith(testnetAccount.id, psbt, false, {
      hwAppId: "Hashi Test",
    });
  });

  it("asks for the derived app and forwards the PSBTv2 string unchanged", async () => {
    const psbt = PsbtV2.fromV0(
      Buffer.from(buildDepositPsbt(networks.testnet, true).toBuffer()),
      true,
    )
      .serialize()
      .toString("base64");
    const { signPsbt, run } = signOn(TESTNET_CHAIN_ID, testnetAccount, psbt);
    await run;

    expect(signPsbt).toHaveBeenCalledWith(testnetAccount.id, psbt, false, {
      hwAppId: "Hashi Test",
    });
    expect(utils.acceptRequest).toHaveBeenCalledWith(
      walletkit,
      topic,
      requestId,
      { psbt: "signed-base64" },
    );
  });

  it("keeps the default app when the PSBT has no Hashi deposit field", async () => {
    const psbt = buildDepositPsbt(networks.testnet, false).toBase64();
    const { signPsbt, run } = signOn(TESTNET_CHAIN_ID, testnetAccount, psbt);
    await run;

    expect(signPsbt).toHaveBeenCalledWith(
      testnetAccount.id,
      psbt,
      false,
      undefined,
    );
  });

  it("asks for the mainnet derived app for a Hashi deposit on Bitcoin mainnet", async () => {
    const account = makeAccount();
    const psbt = buildDepositPsbt(networks.bitcoin, true).toBase64();
    const { signPsbt, run } = signOn(BTC_CHAIN_ID, account, psbt);
    await run;

    expect(signPsbt).toHaveBeenCalledWith(account.id, psbt, false, {
      hwAppId: "Hashi",
    });
  });

  it("declines a Hashi deposit on a chain with no derived app instead of using the default app", async () => {
    const LITECOIN_CHAIN_ID = "bip122:12a765e31ffd4059bada1e25190f6e98";
    const litecoin = getBip122Network(LITECOIN_CHAIN_ID);
    const { address } = payments.p2wpkh({
      output: testScript,
      network: litecoin,
    });
    const account = makeAccount({ address: address!, currency: "litecoin" });
    const psbt = buildDepositPsbt(litecoin, true).toBase64();
    const { signPsbt, run } = signOn(LITECOIN_CHAIN_ID, account, psbt);
    await run;

    expect(signPsbt).not.toHaveBeenCalled();
    expect(utils.rejectRequest).toHaveBeenCalledWith(
      walletkit,
      topic,
      requestId,
      utils.Errors.txDeclined,
    );
  });
  it("returns the signed PSBT and the txid when the dApp asks to broadcast", async () => {
    const psbt = buildDepositPsbt(networks.testnet, true).toBase64();
    const { signPsbt, run } = signOn(TESTNET_CHAIN_ID, testnetAccount, psbt, {
      broadcast: true,
      txHash: "txid",
    });
    await run;

    expect(signPsbt).toHaveBeenCalledWith(testnetAccount.id, psbt, true, {
      hwAppId: "Hashi Test",
    });
    expect(utils.acceptRequest).toHaveBeenCalledWith(
      walletkit,
      topic,
      requestId,
      { psbt: "signed-base64", txid: "txid" },
    );
  });

  it("declines a Hashi deposit when the wallet cannot open the derived app", async () => {
    vi.mocked(isDerivedAppPsbtSupportEnabled).mockReturnValueOnce(false);
    const psbt = buildDepositPsbt(networks.testnet, true).toBase64();
    const { signPsbt, run } = signOn(TESTNET_CHAIN_ID, testnetAccount, psbt);
    await run;

    expect(isDerivedAppPsbtSupportEnabled).toHaveBeenCalledWith(walletInfo);
    expect(signPsbt).not.toHaveBeenCalled();
    expect(utils.rejectRequest).toHaveBeenCalledWith(
      walletkit,
      topic,
      requestId,
      utils.Errors.walletUpdateRequired,
      5101,
    );
  });

  it("declines a Hashi deposit when the wallet info is unknown", async () => {
    const psbt = buildDepositPsbt(networks.testnet, true).toBase64();
    const { signPsbt, run } = signOn(TESTNET_CHAIN_ID, testnetAccount, psbt, {
      withWalletInfo: false,
    });
    await run;

    expect(signPsbt).not.toHaveBeenCalled();
    expect(utils.rejectRequest).toHaveBeenCalledWith(
      walletkit,
      topic,
      requestId,
      utils.Errors.walletUpdateRequired,
      5101,
    );
  });

  it("signs a PSBT without the Hashi field on a wallet that cannot open the derived app", async () => {
    vi.mocked(isDerivedAppPsbtSupportEnabled).mockReturnValue(false);
    const psbt = buildDepositPsbt(networks.testnet, false).toBase64();
    const { signPsbt, run } = signOn(TESTNET_CHAIN_ID, testnetAccount, psbt, {
      withWalletInfo: false,
    });
    await run;
    vi.mocked(isDerivedAppPsbtSupportEnabled).mockReturnValue(true);

    expect(signPsbt).toHaveBeenCalledWith(
      testnetAccount.id,
      psbt,
      false,
      undefined,
    );
  });
});

describe("handleBIP122Request — BIP122_GET_ACCOUNT_ADDRESSES", () => {
  beforeEach(() => vi.clearAllMocks());

  function callGetAccountAddresses(
    overrides: {
      params?: Partial<{ account: string; intentions: string[] }>;
      accounts?: Account[];
      getAddressesImpl?: (...args: unknown[]) => Promise<unknown>;
    } = {},
  ) {
    const client = makeClient(
      () => Promise.resolve({ psbtSigned: "irrelevant" }),
      overrides.getAddressesImpl as
        | ((accountId: string) => Promise<{ address: string }[]>)
        | undefined,
    );
    return handleBIP122Request(
      {
        method: BIP122_QUERY_METHODS.BIP122_GET_ACCOUNT_ADDRESSES,
        params: { account: testAddress!, ...overrides.params },
      },
      topic,
      requestId,
      BTC_CHAIN_ID,
      {
        accounts: overrides.accounts ?? [makeAccount()],
        client,
        walletkit,
      },
    );
  }

  it("returns the full address list from getAddresses on success", async () => {
    const acceptSpy = vi.spyOn(utils, "acceptRequest");
    const entry = {
      address: testAddress!,
      publicKey:
        "0330d54fd0dd420a6e5f8d3624f5f3482cae350f79d5f0753bf5beef9c2d91af3c",
      path: "m/84'/0'/0'/0/0",
      intention: "payment",
    };

    await callGetAccountAddresses({
      getAddressesImpl: () => Promise.resolve([entry]),
    });

    expect(acceptSpy).toHaveBeenCalledWith(walletkit, topic, requestId, [
      entry,
    ]);
  });

  it("rejects with userDecline when no account matches the address and chain", async () => {
    const rejectSpy = vi.spyOn(utils, "rejectRequest");

    await callGetAccountAddresses({ accounts: [] });

    expect(rejectSpy).toHaveBeenCalledWith(
      walletkit,
      topic,
      requestId,
      utils.Errors.userDecline,
    );
  });

  it.each([
    ["throws", () => Promise.reject(new Error("Unsupported method"))],
    ["returns empty", () => Promise.resolve([])],
  ])(
    "falls back to single-address array when getAddresses %s",
    async (_, getAddressesImpl) => {
      const acceptSpy = vi.spyOn(utils, "acceptRequest");

      await callGetAccountAddresses({ getAddressesImpl });

      expect(acceptSpy).toHaveBeenCalledWith(walletkit, topic, requestId, [
        { address: testAddress! },
      ]);
    },
  );

  it("forwards the intentions param and returns the filtered result", async () => {
    const acceptSpy = vi.spyOn(utils, "acceptRequest");
    const paymentEntry = { address: testAddress!, intention: "payment" };

    await callGetAccountAddresses({
      params: { intentions: ["payment"] },
      getAddressesImpl: () => Promise.resolve([paymentEntry]),
    });

    expect(acceptSpy).toHaveBeenCalledWith(walletkit, topic, requestId, [
      paymentEntry,
    ]);
  });

  it("falls back to the session-selected account when params are undefined (AppKit adapter)", async () => {
    const acceptSpy = vi.spyOn(utils, "acceptRequest");
    const client = makeClient(
      () => Promise.resolve({ psbtSigned: "irrelevant" }),
      () => Promise.resolve([{ address: testAddress! }]),
    );

    await handleBIP122Request(
      {
        method: BIP122_QUERY_METHODS.BIP122_GET_ACCOUNT_ADDRESSES,
        params: undefined as unknown as { account: string },
      },
      topic,
      requestId,
      BTC_CHAIN_ID,
      {
        accounts: [makeAccount()],
        client,
        walletkit,
        sessionAddress: testAddress!,
      },
    );

    expect(acceptSpy).toHaveBeenCalledWith(walletkit, topic, requestId, [
      { address: testAddress! },
    ]);
  });

  it("rejects with userDecline when params are undefined and no session account matches", async () => {
    const rejectSpy = vi.spyOn(utils, "rejectRequest");
    const client = makeClient(() =>
      Promise.resolve({ psbtSigned: "irrelevant" }),
    );

    await handleBIP122Request(
      {
        method: BIP122_QUERY_METHODS.BIP122_GET_ACCOUNT_ADDRESSES,
        params: undefined as unknown as { account: string },
      },
      topic,
      requestId,
      BTC_CHAIN_ID,
      {
        accounts: [makeAccount()],
        client,
        walletkit,
      },
    );

    expect(rejectSpy).toHaveBeenCalledWith(
      walletkit,
      topic,
      requestId,
      utils.Errors.userDecline,
    );
  });
});

describe("handleBIP122Request — user cancellation", () => {
  beforeEach(() => vi.clearAllMocks());

  it.each([
    {
      method: BIP122_SIGNING_METHODS.BIP122_SIGN_MESSAGE_LEGACY,
      params: { address: testAddress!, message: "hello" },
      expectedError: utils.Errors.userDecline,
    },
    {
      method: BIP122_SIGNING_METHODS.BIP122_SIGN_MESSAGE,
      params: { account: testAddress!, message: "hello" },
      expectedError: utils.Errors.userDecline,
    },
    {
      method: BIP122_SIGNING_METHODS.BIP122_SEND_TRANSFERT,
      params: {
        account: testAddress!,
        recipientAddress: testAddress!,
        amount: "1000",
      },
      expectedError: utils.Errors.txDeclined,
    },
  ])(
    "reports the error and rejects $method when the user cancels",
    async ({ method, params, expectedError }) => {
      const cancel = new Error("User cancelled");
      const client = {
        message: { sign: vi.fn(() => Promise.reject(cancel)) },
        transaction: {
          signAndBroadcast: vi.fn(() => Promise.reject(cancel)),
        },
      } as unknown as WalletAPIClient;

      await handleBIP122Request(
        { method, params } as Parameters<typeof handleBIP122Request>[0],
        topic,
        requestId,
        BTC_CHAIN_ID,
        { accounts: [makeAccount()], client, walletkit },
      );

      expect(utils.rejectRequest).toHaveBeenCalledWith(
        walletkit,
        topic,
        requestId,
        expectedError,
        undefined,
        expect.any(Error),
      );
    },
  );
});
