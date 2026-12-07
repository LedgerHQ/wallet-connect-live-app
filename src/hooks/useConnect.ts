import {
  ConnectionEntry,
  recordConnectionEntryAtom,
} from "@/store/connectionEntry.store";
import { coreAtom } from "@/store/walletKit.store";
import { getErrorMessage } from "@/utils/helper.util";
import { UseNavigateResult } from "@tanstack/react-router";
import { parseUri } from "@walletconnect/utils";
import { useAtomValue, useSetAtom } from "jotai";
import { enqueueSnackbar } from "notistack";
import { useCallback, useMemo, useRef } from "react";

export type ConnectIgnoredReason =
  | "pairing-in-progress"
  | "invalid-uri"
  | "unsupported-protocol";

export type ConnectResult =
  | { status: "paired" }
  | { status: "ignored"; reason: ConnectIgnoredReason }
  | { status: "unsupported-version" }
  | { status: "failed"; error: unknown };

export function useConnect(
  navigate: UseNavigateResult<"/"> | UseNavigateResult<"/connect">,
) {
  const core = useAtomValue(coreAtom);
  const recordConnectionEntry = useSetAtom(recordConnectionEntryAtom);

  const inFlightTopics = useRef(new Set<string>());

  const pairWithEntry = useCallback(
    async (uri: string, entry: ConnectionEntry): Promise<ConnectResult> => {
      const { topic } = parseUri(uri);
      if (inFlightTopics.current.has(topic)) {
        return { status: "ignored", reason: "pairing-in-progress" };
      }
      inFlightTopics.current.add(topic);
      const restoreEntry = recordConnectionEntry({
        pairingTopic: topic,
        entry,
      });
      try {
        await core.pairing.pair({ uri });
        return { status: "paired" };
      } catch (error) {
        restoreEntry();
        throw error;
      } finally {
        inFlightTopics.current.delete(topic);
      }
    },
    [core, recordConnectionEntry],
  );

  const startProposal = useCallback(
    async (uri: string, entry: ConnectionEntry): Promise<ConnectResult> => {
      let url: URL;
      try {
        url = new URL(uri);
      } catch {
        return { status: "ignored", reason: "invalid-uri" };
      }

      switch (url.protocol) {
        // handle usual wallet connect URIs
        case "wc:": {
          return pairWithEntry(uri, entry);
        }

        // handle Ledger Live specific URIs
        case "ledgerlive:": {
          const uriParam = url.searchParams.get("uri");

          if (url.pathname === "//wc" && uriParam) {
            return startProposal(uriParam, entry);
          }
        }
      }

      return { status: "ignored", reason: "unsupported-protocol" };
    },
    [pairWithEntry],
  );

  const onConnect = useCallback(
    async (inputValue: URL, entry: ConnectionEntry): Promise<ConnectResult> => {
      const uri = inputValue.toString();
      if (uri.includes("@1")) {
        await navigate({
          to: "/protocol-not-supported",
          // Remove the invalid uri from the search params
          // to avoid showing this page again if the user reload the current page
          search: ({ uri: _, ...search }) => search,
        });
        return { status: "unsupported-version" };
      } else {
        try {
          return await startProposal(uri, entry);
        } catch (error: unknown) {
          enqueueSnackbar(getErrorMessage(error), {
            errorType: "Connection error",
            variant: "errorNotification",
            anchorOrigin: {
              vertical: "top",
              horizontal: "right",
            },
          });
          console.error(error);
          return { status: "failed", error };
        } finally {
          // Remove the uri from the search params to avoid trying to connect again if the user reload the current page
          await navigate({
            search: ({ uri: _, ...search }) => search,
          });
        }
      }
    },
    [navigate, startProposal],
  );

  return useMemo(
    () => ({
      onConnect,
    }),
    [onConnect],
  );
}
