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

type ConnectionEntriesUpdate = (
  entries: ConnectionEntries,
) => ConnectionEntries;

const persistConnectionEntries = (
  set: Setter,
  update: ConnectionEntriesUpdate,
) => {
  try {
    set(connectionEntriesAtom, update);
  } catch (error) {
    console.error("Failed to persist the connection entries", error);
  }
};

type Attempt = { seq: number; entry: ConnectionEntry | undefined };

type TopicAttempts = { committed: Attempt; pending: Attempt[] };

const topicAttemptsAtom = atom(() => new Map<string, TopicAttempts>());

let nextSeq = 0;

const latestAttempt = ({ committed, pending }: TopicAttempts) =>
  pending.reduce(
    (latest, attempt) => (attempt.seq > latest.seq ? attempt : latest),
    committed,
  );

export type ConnectionEntryAttempt = {
  commit: () => void;
  rollback: () => void;
};

export const recordConnectionEntryAtom = atom(
  null,
  (
    get,
    set,
    {
      pairingTopic,
      entry,
      activeTopics,
    }: {
      pairingTopic: string;
      entry: ConnectionEntry;
      activeTopics: string[];
    },
  ): ConnectionEntryAttempt => {
    const topicAttempts = get(topicAttemptsAtom);
    const attempts = topicAttempts.get(pairingTopic) ?? {
      committed: { seq: -1, entry: get(connectionEntriesAtom)[pairingTopic] },
      pending: [],
    };
    const attempt: Attempt = { seq: nextSeq++, entry };
    attempts.pending.push(attempt);
    topicAttempts.set(pairingTopic, attempts);

    persistConnectionEntries(set, (entries) => ({
      ...Object.fromEntries(
        Object.entries(entries).filter(
          ([topic]) => activeTopics.includes(topic) || topicAttempts.has(topic),
        ),
      ),
      [pairingTopic]: entry,
    }));

    const settle = (succeeded: boolean) => {
      attempts.pending = attempts.pending.filter(
        (pending) => pending !== attempt,
      );
      if (succeeded && attempt.seq > attempts.committed.seq) {
        attempts.committed = attempt;
      }
      if (attempts.pending.length === 0) {
        topicAttempts.delete(pairingTopic);
      }
      const latest = latestAttempt(attempts).entry;
      persistConnectionEntries(set, (entries) => {
        const { [pairingTopic]: _, ...others } = entries;
        return latest === undefined
          ? others
          : { ...others, [pairingTopic]: latest };
      });
    };

    return {
      commit: () => settle(true),
      rollback: () => settle(false),
    };
  },
);
