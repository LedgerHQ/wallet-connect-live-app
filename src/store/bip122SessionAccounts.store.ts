import {
  bip122AddressesMatch,
  normalizeBip122Address,
} from "@/utils/bip122";
import { getCurrencyByChainId } from "@/utils/helper.util";
import type { Account } from "@ledgerhq/wallet-api-client";
import { atom, type Setter } from "jotai";
import { atomWithStorage } from "jotai/utils";

/**
 * Maps session topic -> BIP122 chainId -> normalized approved address -> Ledger account ID.
 *
 * Ledger Live exposes a Bitcoin account's current `freshAddress` as `account.address`.
 * When that receive address rotates after a session is approved, `session.namespaces.bip122.accounts`
 * still holds the originally approved address while `account.list()` returns the new one.
 * Persisting the approved address -> account ID association lets us keep the session scoped
 * to the approved account(s) across receive-address rotations and app reloads.
 */
export type Bip122SessionAccountsByChain = Record<
  string,
  Record<string, string>
>;
export type Bip122SessionAccounts = Record<
  string,
  Bip122SessionAccountsByChain
>;

export const bip122SessionAccountsAtom = atomWithStorage<Bip122SessionAccounts>(
  "bip122SessionAccounts",
  {},
  undefined,
  { getOnInit: true },
);

const persist = (
  set: Setter,
  update: (entries: Bip122SessionAccounts) => Bip122SessionAccounts,
) => {
  try {
    set(bip122SessionAccountsAtom, update);
  } catch (error) {
    console.error("Failed to persist BIP122 session accounts", error);
  }
};

export function extractBip122SessionAccounts(
  bip122Accounts: string[],
  accounts: Account[],
  previousMapping?: Bip122SessionAccountsByChain,
): Bip122SessionAccountsByChain {
  const byChain: Bip122SessionAccountsByChain = {};

  for (const caipAccount of bip122Accounts) {
    const [namespace, chainRef, ...rest] = caipAccount.split(":");
    const address = rest.join(":");
    if (!namespace || !chainRef || !address) continue;

    const chainId = `${namespace}:${chainRef}`;
    const currency = getCurrencyByChainId(chainId);
    const normalized = normalizeBip122Address(address);

    const matched = accounts.find(
      (a) =>
        a.currency === currency && bip122AddressesMatch(a.address, address),
    );
    const accountId = matched?.id ?? previousMapping?.[chainId]?.[normalized];
    if (!accountId) continue;

    byChain[chainId] = {
      ...byChain[chainId],
      [normalized]: accountId,
    };
  }

  return byChain;
}

export const recordBip122SessionAccountsAtom = atom(
  null,
  (
    _get,
    set,
    {
      topic,
      accountsByChain,
      activeTopics,
    }: {
      topic: string;
      accountsByChain: Bip122SessionAccountsByChain;
      activeTopics?: string[];
    },
  ) => {
    persist(set, (stored) => {
      const pruned = activeTopics
        ? Object.fromEntries(
            Object.entries(stored).filter(
              ([storedTopic]) =>
                storedTopic === topic || activeTopics.includes(storedTopic),
            ),
          )
        : stored;

      if (Object.keys(accountsByChain).length === 0) {
        const { [topic]: _, ...rest } = pruned;
        return rest;
      }

      return {
        ...pruned,
        [topic]: accountsByChain,
      };
    });
  },
);

export const removeBip122SessionAccountsAtom = atom(
  null,
  (_get, set, topic: string) => {
    persist(set, ({ [topic]: _, ...rest }) => rest);
  },
);
