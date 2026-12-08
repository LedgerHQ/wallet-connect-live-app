import {
  type BIP122_REQUESTS,
  BIP122_QUERY_METHODS,
  BIP122_RESPONSES,
  BIP122_SIGNING_METHODS,
  bip122GetAccountAddressesSchema,
  bip122SignMessageLegacySchema,
  bip122SignMessageSchema,
  bip122SignPsbtSchema,
} from "@/data/methods/BIP122.methods";
import {
  fetchBip122Addresses,
  findBip122Account,
  findBip122MessageSigner,
} from "@/utils/bip122";
import { btcTransactionSchema, convertBtcToLiveTX } from "@/utils/converters";
import { selectDeviceApp } from "@/utils/derivedApps";
import {
  isBip122SignMessagePathSupported,
  isDerivedAppPsbtSupportEnabled,
  isPSBTSupportEnabled,
} from "@/utils/helper.util";
import {
  decodePsbt,
  getAccountAddresses,
  getBip122Network,
  validatePsbtAccount,
  validateSignInputs,
} from "@/utils/psbt";
import type {
  Account,
  WalletAPIClient,
  WalletInfo,
} from "@ledgerhq/wallet-api-client";
import type { IWalletKit } from "@reown/walletkit";
import {
  acceptRequest,
  Errors,
  formatMessage,
  isCanceledError,
  rejectRequest,
} from "./utils";

export async function handleBIP122Request(
  request: BIP122_REQUESTS,
  topic: string,
  id: number,
  chainId: string,
  context: {
    accounts: Account[];
    approvedAccountByAddress?: ReadonlyMap<string, Account>;
    client: WalletAPIClient;
    walletkit: IWalletKit;
    walletCapabilities?: string[];
    walletInfo?: WalletInfo["result"];
    sessionAddress?: string;
  },
) {
  const {
    accounts,
    approvedAccountByAddress,
    client,
    walletkit,
    walletCapabilities = [],
    walletInfo,
    sessionAddress,
  } = context;

  switch (request.method) {
    case BIP122_SIGNING_METHODS.BIP122_SIGN_MESSAGE_LEGACY: {
      const params = bip122SignMessageLegacySchema.parse(request.params);

      const accountSign = findBip122Account(accounts, params.address, chainId);
      if (accountSign) {
        try {
          const message = params.message;
          const signedMessage = await client.message.sign(
            accountSign.id,
            Buffer.from(message),
          );
          const result: BIP122_RESPONSES[typeof request.method] =
            formatMessage(signedMessage);

          await acceptRequest(walletkit, topic, id, result);
        } catch (error) {
          if (isCanceledError(error)) {
            await rejectRequest(
              walletkit,
              topic,
              id,
              Errors.userDecline,
              undefined,
              error,
            );
          } else {
            throw error;
          }
        }
      } else {
        await rejectRequest(
          walletkit,
          topic,
          id,
          Errors.unsupportedAccounts,
          5103,
        );
      }
      break;
    }
    case BIP122_SIGNING_METHODS.BIP122_SIGN_MESSAGE: {
      const params = bip122SignMessageSchema.parse(request.params);
      const signer = await findBip122MessageSigner(
        accounts,
        client,
        params.address ?? params.account,
        params.account,
        chainId,
        Boolean(walletInfo && isBip122SignMessagePathSupported(walletInfo)),
        approvedAccountByAddress,
      );
      if (signer) {
        try {
          const message = params.message;
          const signedMessage = await client.message.sign(
            signer.account.id,
            Buffer.from(message),
            signer.path ? { path: signer.path } : undefined,
          );
          const result: BIP122_RESPONSES[typeof request.method] = {
            address: signer.address,
            signature: formatMessage(signedMessage).replace("0x", ""),
          };

          await acceptRequest(walletkit, topic, id, result);
        } catch (error) {
          if (isCanceledError(error)) {
            await rejectRequest(
              walletkit,
              topic,
              id,
              Errors.userDecline,
              undefined,
              error,
            );
          } else {
            throw error;
          }
        }
      } else {
        await rejectRequest(
          walletkit,
          topic,
          id,
          Errors.unsupportedAccounts,
          5103,
        );
      }
      break;
    }
    case BIP122_SIGNING_METHODS.BIP122_SEND_TRANSFERT: {
      const btcTx = btcTransactionSchema.parse(request.params);
      const accountTX = findBip122Account(
        accounts,
        btcTx.account,
        chainId,
        approvedAccountByAddress,
      );
      if (accountTX) {
        try {
          const liveTx = convertBtcToLiveTX(btcTx);
          const hash = await client.transaction.signAndBroadcast(
            accountTX.id,
            liveTx,
          );

          const result: BIP122_RESPONSES[typeof request.method] = {
            txid: hash,
          };

          await acceptRequest(walletkit, topic, id, result);
        } catch (error) {
          if (isCanceledError(error)) {
            await rejectRequest(
              walletkit,
              topic,
              id,
              Errors.txDeclined,
              undefined,
              error,
            );
          } else {
            throw error;
          }
        }
      } else {
        await rejectRequest(walletkit, topic, id, Errors.txDeclined);
      }
      break;
    }
    case BIP122_SIGNING_METHODS.BIP122_SIGN_PSBT: {
      const params = bip122SignPsbtSchema.parse(request.params);

      // Check if wallet-api supports PSBT signing
      if (!isPSBTSupportEnabled(walletCapabilities)) {
        return rejectRequest(
          walletkit,
          topic,
          id,
          Errors.unsupportedMethods,
          5101,
        );
      }

      const account = findBip122Account(
        accounts,
        params.account,
        chainId,
        approvedAccountByAddress,
      );

      if (!account) {
        return rejectRequest(walletkit, topic, id, Errors.txDeclined);
      }

      try {
        const network = getBip122Network(chainId);

        // Decode PSBT
        const psbt = decodePsbt(params.psbt);

        // Fetch all payment addresses for the account once (covers change addresses too)
        const accountAddresses = await getAccountAddresses(account, client);

        // Validate PSBT account - check if any input belongs to the account
        const validation = validatePsbtAccount(
          psbt,
          account,
          accountAddresses,
          network,
        );
        if (!validation.isValid) {
          return rejectRequest(walletkit, topic, id, Errors.txDeclined);
        }

        // If signInputs is provided, validate them against the PSBT and account
        if (params.signInputs && params.signInputs.length > 0) {
          const signInputsValidation = validateSignInputs(
            psbt,
            params.signInputs,
            validation.account,
            accountAddresses,
            network,
          );
          if (!signInputsValidation.isValid) {
            return rejectRequest(walletkit, topic, id, Errors.txDeclined);
          }
        }

        // A PSBT meant for a derived app is never signed by the Bitcoin app instead
        const deviceApp = selectDeviceApp(psbt, chainId);
        if (deviceApp.kind === "unsupported") {
          return rejectRequest(walletkit, topic, id, Errors.txDeclined);
        }
        // 5101 = unsupported method, so dApps keep their handling; the message names the cause
        if (
          deviceApp.kind === "derived" &&
          !(walletInfo && isDerivedAppPsbtSupportEnabled(walletInfo))
        ) {
          return rejectRequest(
            walletkit,
            topic,
            id,
            Errors.walletUpdateRequired,
            5101,
          );
        }

        // Sign PSBT using wallet-api
        const signedPsbtResult = await client.bitcoin.signPsbt(
          account.id,
          params.psbt,
          params.broadcast ?? false,
          deviceApp.kind === "derived"
            ? { hwAppId: deviceApp.hwAppId }
            : undefined,
        );

        const result: BIP122_RESPONSES[typeof request.method] = {
          psbt: signedPsbtResult.psbtSigned,
          ...(signedPsbtResult.txHash && { txid: signedPsbtResult.txHash }),
        };

        await acceptRequest(walletkit, topic, id, result);
      } catch (error) {
        if (isCanceledError(error)) {
          await rejectRequest(
            walletkit,
            topic,
            id,
            Errors.txDeclined,
            undefined,
            error,
          );
        } else {
          throw error;
        }
      }
      break;
    }
    case BIP122_QUERY_METHODS.BIP122_GET_ACCOUNT_ADDRESSES: {
      // Some adapters (e.g. AppKit bitcoin adapter) send getAccountAddresses
      // without params. Fall back to the selected account for the session.
      const params =
        request.params != null
          ? bip122GetAccountAddressesSchema.parse(request.params)
          : undefined;

      const selectedAddress = params?.account ?? sessionAddress;

      const account = selectedAddress
        ? findBip122Account(
            accounts,
            selectedAddress,
            chainId,
            approvedAccountByAddress,
          )
        : undefined;

      const intentions = params?.intentions;

      if (!account) {
        await rejectRequest(walletkit, topic, id, Errors.userDecline);
        break;
      }

      const result = await fetchBip122Addresses(account, client, intentions);
      await acceptRequest(walletkit, topic, id, result);
      break;
    }
    default:
      await rejectRequest(
        walletkit,
        topic,
        id,
        Errors.unsupportedMethods,
        5101,
      );
  }
}
