import { atom, type Setter } from "jotai";
import { atomWithStorage } from "jotai/utils";

export type ConnectionEntry = "scan" | "paste" | "deeplink";

export type TrackedConnectionEntry = ConnectionEntry | "unknown";

export type ConnectionEntries = Record<string, ConnectionEntry>;

export const connectionEntriesAtom = atomWithStorage<ConnectionEntries>(
  "connectionEntries",
  {},
  undefined,
  { getOnInit: true },
);

export const getConnectionEntry = (
  entries: ConnectionEntries,
  pairingTopic: string,
): TrackedConnectionEntry => entries[pairingTopic] ?? "unknown";

const persist = (
  set: Setter,
  update: (entries: ConnectionEntries) => ConnectionEntries,
) => {
  try {
    set(connectionEntriesAtom, update);
  } catch (error) {
    console.error("Failed to persist the connection entries", error);
  }
};

export const recordConnectionEntryAtom = atom(
  null,
  (
    get,
    set,
    { pairingTopic, entry }: { pairingTopic: string; entry: ConnectionEntry },
  ) => {
    const previous = get(connectionEntriesAtom)[pairingTopic];
    persist(set, (entries) => ({ ...entries, [pairingTopic]: entry }));

    return () =>
      persist(set, ({ [pairingTopic]: _, ...others }) =>
        previous === undefined
          ? others
          : { ...others, [pairingTopic]: previous },
      );
  },
);
