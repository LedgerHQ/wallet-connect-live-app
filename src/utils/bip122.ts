import type { BIP122AccountAddress } from "@/data/methods/BIP122.methods";
import { getCurrencyByChainId } from "@/utils/helper.util";
import type { Account, WalletAPIClient } from "@ledgerhq/wallet-api-client";

/**
 * Known Bech32/Bech32m human-readable part prefixes (HRP + "1" separator)
 * for the BIP122 networks supported by this app. Bech32 addresses are
 * case-insensitive (BIP 173/350); Base58Check addresses are case-sensitive.
 */
const BECH32_PREFIXES = ["bc1", "tb1", "bcrt1", "ltc1", "tltc1"];

function isBech32Address(address: string): boolean {
  const lower = address.toLowerCase();
  return BECH32_PREFIXES.some((prefix) => lower.startsWith(prefix));
}

/**
 * Normalise a BIP122 address for storage / comparison.
 * Bech32/Bech32m → lowercase (canonical per BIP 173/350).
 * Base58Check    → unchanged (casing is significant).
 */
export function normalizeBip122Address(address: string): string {
  return isBech32Address(address) ? address.toLowerCase() : address;
}

/**
 * Compare two BIP122 addresses using encoding-aware normalisation.
 */
export function bip122AddressesMatch(addr1: string, addr2: string): boolean {
  return normalizeBip122Address(addr1) === normalizeBip122Address(addr2);
}

export async function findBip122MessageSigner(
  accounts: Account[],
  client: WalletAPIClient,
  address: string,
  sessionAccountAddress: string,
  chainId: string,
  isPathSupported: boolean,
): Promise<{ account: Account; address: string; path?: string } | undefined> {
  const currency = getCurrencyByChainId(chainId);
  const sessionAccount = accounts.find(
    (a) =>
      a.currency === currency &&
      bip122AddressesMatch(a.address, sessionAccountAddress),
  );
  if (!sessionAccount) {
    return undefined;
  }

  if (bip122AddressesMatch(sessionAccount.address, address)) {
    return { account: sessionAccount, address: sessionAccount.address };
  }

  if (!isPathSupported) {
    return undefined;
  }

  const entry = (await fetchBip122Addresses(sessionAccount, client)).find(
    (a) => a.path && bip122AddressesMatch(a.address, address),
  );
  return entry
    ? { account: sessionAccount, address: entry.address, path: entry.path }
    : undefined;
}

export async function fetchBip122Addresses(
  account: Account,
  client: WalletAPIClient,
  intentions?: string[],
): Promise<BIP122AccountAddress[]> {
  try {
    const entries = await client.bitcoin.getAddresses(
      account.id,
      intentions as ("payment" | "ordinal")[] | undefined,
    );
    if (entries.length > 0) {
      return entries;
    }
  } catch {
    // fall through to default
  }
  return [{ address: account.address }];
}
