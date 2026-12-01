import {
  ConnectionEntry,
  recordConnectionEntryAtom,
} from "@/store/connectionEntry.store";
import { coreAtom, walletKitAtom } from "@/store/walletKit.store";
import { getErrorMessage } from "@/utils/helper.util";
import { UseNavigateResult } from "@tanstack/react-router";
import { parseUri } from "@walletconnect/utils";
import { useAtomValue, useSetAtom } from "jotai";
import { enqueueSnackbar } from "notistack";
import { useCallback, useMemo } from "react";

export function useConnect(
  navigate: UseNavigateResult<"/"> | UseNavigateResult<"/connect">,
) {
  const core = useAtomValue(coreAtom);
  const walletKit = useAtomValue(walletKitAtom);
  const recordConnectionEntry = useSetAtom(recordConnectionEntryAtom);

  const pairWithEntry = useCallback(
    async (uri: string, entry: ConnectionEntry) => {
      const { commit, rollback } = recordConnectionEntry({
        pairingTopic: parseUri(uri).topic,
        entry,
        activeTopics: [
          ...core.pairing.getPairings().map((pairing) => pairing.topic),
          ...walletKit.engine.signClient.session
            .getAll()
            .map((session) => session.pairingTopic),
        ],
      });
      try {
        const pairing = await core.pairing.pair({ uri });
        commit();
        return pairing;
      } catch (error) {
        rollback();
        throw error;
      }
    },
    [core, walletKit, recordConnectionEntry],
  );

  const startProposal = useCallback(
    (uri: string, entry: ConnectionEntry) => {
      try {
        const url = new URL(uri);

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
            break;
          }
        }
      } catch (error) {
        // bad urls are just ignored
        if (error instanceof TypeError) {
          return;
        }
        throw error;
      }
    },
    [pairWithEntry],
  );

  const onConnect = useCallback(
    async (inputValue: URL, entry: ConnectionEntry): Promise<boolean> => {
      const uri = inputValue.toString();
      if (uri.includes("@1")) {
        await navigate({
          to: "/protocol-not-supported",
          // Remove the invalid uri from the search params
          // to avoid showing this page again if the user reload the current page
          search: ({ uri: _, ...search }) => search,
        });
        return false;
      } else {
        try {
          await startProposal(uri, entry);
          return true;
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
          return false;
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
