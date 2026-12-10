import { walletAPIClientAtom, walletInfoAtom } from "@/store/wallet-api.store";
import {
  getVerifyContextKey,
  verifyContextByRequestAtom,
  type VerifyRequestType,
} from "@/store/walletKit.store";
import {
  fetchPerpsRedirectConfig,
  isRedirectedDapp,
  openPerps,
  type PerpsRedirectVariant,
} from "@/utils/perpsRedirect";
import { useQuery } from "@tanstack/react-query";
import type { ProposalTypes } from "@walletconnect/types";
import { atom, useAtom, useAtomValue } from "jotai";
import { useCallback } from "react";

export const perpsRedirectQueryKey = ["perpsRedirectConfig"];

// In memory on purpose: a dismissed modal shows again on the next launch of the live app.
export const perpsRedirectDismissedAtom = atom(false);

export type PerpsRedirectViewModel = {
  variant: PerpsRedirectVariant | null;
  onExplore: () => void;
  onDismiss: () => void;
};

export function usePerpsRedirectViewModel(
  proposal: ProposalTypes.Struct,
  verifyType: VerifyRequestType,
): PerpsRedirectViewModel {
  const client = useAtomValue(walletAPIClientAtom);
  const walletInfo = useAtomValue(walletInfoAtom);
  const verifyContext = useAtomValue(verifyContextByRequestAtom)[
    getVerifyContextKey(verifyType, proposal.id)
  ];
  const [dismissed, setDismissed] = useAtom(perpsRedirectDismissedAtom);

  const walletName = walletInfo.wallet.name;
  const { data: config } = useQuery({
    queryKey: [...perpsRedirectQueryKey, walletName],
    queryFn: () => fetchPerpsRedirectConfig(client, walletName),
  });

  const isRedirected =
    !!config &&
    isRedirectedDapp(
      proposal.proposer.metadata.url,
      verifyContext,
      config.dappDomains,
    );

  const variant: PerpsRedirectVariant | null = !isRedirected
    ? null
    : config.variant === "modal" && dismissed
      ? null
      : config.variant;

  const onDismiss = useCallback(() => setDismissed(true), [setDismissed]);

  const onExplore = useCallback(() => {
    setDismissed(true);
    openPerps(client).catch((error: unknown) => {
      console.warn("Could not open perps", error);
    });
  }, [client, setDismissed]);

  return { variant, onExplore, onDismiss };
}
