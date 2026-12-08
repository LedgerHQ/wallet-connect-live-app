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

export function findBip122Account(
  accounts: Account[],
  address: string,
  chainId: string,
  approvedAccountByAddress?: ReadonlyMap<string, Account>,
): Account | undefined {
  const currency = getCurrencyByChainId(chainId);
  const directMatch = accounts.find(
    (a) => a.currency === currency && bip122AddressesMatch(a.address, address),
  );
  if (directMatch) {
    return directMatch;
  }

  const mappedAccount = approvedAccountByAddress?.get(
    normalizeBip122Address(address),
  );
  if (
    mappedAccount &&
    mappedAccount.currency === currency &&
    accounts.some((a) => a.id === mappedAccount.id)
  ) {
    return mappedAccount;
  }

  return undefined;
}

export async function resolveApprovedBip122Accounts(
  accounts: Account[],
  chainId: string,
  approvedAddresses: string[],
  storedAccountIdsByAddress: Record<string, string> | undefined,
  client: WalletAPIClient,
): Promise<{
  approvedAccounts: Account[];
  approvedAccountByAddress: Map<string, Account>;
  discoveredAccountIdsByAddress: Record<string, string>;
}> {
  const currency = getCurrencyByChainId(chainId);
  const chainAccounts = accounts.filter((a) => a.currency === currency);
  const accountsById = new Map(chainAccounts.map((a) => [a.id, a]));
  const accountsByCurrentAddress = new Map(
    chainAccounts.map((a) => [normalizeBip122Address(a.address), a]),
  );

  const approvedAccountByAddress = new Map<string, Account>();
  const discoveredAccountIdsByAddress: Record<string, string> = {};
  const unmatchedAddresses: string[] = [];

  for (const rawAddress of approvedAddresses) {
    const normalized = normalizeBip122Address(rawAddress);
    if (approvedAccountByAddress.has(normalized)) {
      continue;
    }

    const storedId = storedAccountIdsByAddress?.[normalized];
    if (storedId) {
      const account = accountsById.get(storedId);
      if (account) {
        approvedAccountByAddress.set(normalized, account);
        continue;
      }
    }

    const directAccount = accountsByCurrentAddress.get(normalized);
    if (directAccount) {
      approvedAccountByAddress.set(normalized, directAccount);
      discoveredAccountIdsByAddress[normalized] = directAccount.id;
      continue;
    }

    unmatchedAddresses.push(normalized);
  }

  if (unmatchedAddresses.length > 0) {
    const remainingUnmatched = new Set(unmatchedAddresses);

    for (const candidate of chainAccounts) {
      if (remainingUnmatched.size === 0) {
        break;
      }
      const entries = await fetchBip122Addresses(candidate, client);
      for (const entry of entries) {
        const normEntry = normalizeBip122Address(entry.address);
        if (remainingUnmatched.has(normEntry)) {
          approvedAccountByAddress.set(normEntry, candidate);
          discoveredAccountIdsByAddress[normEntry] = candidate.id;
          remainingUnmatched.delete(normEntry);
        }
      }
    }
  }

  return {
    approvedAccounts: Array.from(new Set(approvedAccountByAddress.values())),
    approvedAccountByAddress,
    discoveredAccountIdsByAddress,
  };
}

export async function findBip122MessageSigner(
  accounts: Account[],
  client: WalletAPIClient,
  address: string,
  sessionAccountAddress: string,
  chainId: string,
  isPathSupported: boolean,
  approvedAccountByAddress?: ReadonlyMap<string, Account>,
): Promise<{ account: Account; address: string; path?: string } | undefined> {
  const sessionAccount = findBip122Account(
    accounts,
    sessionAccountAddress,
    chainId,
    approvedAccountByAddress,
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
