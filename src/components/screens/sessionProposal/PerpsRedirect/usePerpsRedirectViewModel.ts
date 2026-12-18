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
import { useMutation, useQuery } from "@tanstack/react-query";
import type { ProposalTypes } from "@walletconnect/types";
import { atom, useAtom, useAtomValue } from "jotai";
import { useCallback } from "react";

export const perpsRedirectQueryKey = ["perpsRedirectConfig"];

// In memory on purpose: a dismissed modal shows again on the next launch of the live app.
export const perpsRedirectDismissedAtom = atom(false);

export type PerpsRedirectViewModel = {
  variant: PerpsRedirectVariant | null;
  /** Ledger Wallet refused to open perps: the invitation stays so that the user can retry. */
  exploreFailed: boolean;
  onExplore: () => void;
  onDismiss: () => void;
};

export function usePerpsRedirectViewModel(
  proposal: ProposalTypes.Struct,
  verifyType: VerifyRequestType,
): PerpsRedirectViewModel {
  const client = useAtomValue(walletAPIClientAtom);
  const walletInfo = useAtomValue(walletInfoAtom);
  // The screen stays mounted when a new proposal replaces the current one (a new one-click
  // auth request, or another proposal id on the same route): everything below is per proposal.
  const proposalKey = getVerifyContextKey(verifyType, proposal.id);
  const verifyContext = useAtomValue(verifyContextByRequestAtom)[proposalKey];
  const [dismissed, setDismissed] = useAtom(perpsRedirectDismissedAtom);

  const walletName = walletInfo.wallet.name;
  const { data: config } = useQuery({
    queryKey: [...perpsRedirectQueryKey, walletName, proposalKey],
    queryFn: () => fetchPerpsRedirectConfig(client, walletName),
    // The flags drive a remote rollout: read them again for every proposal rather than keeping
    // the app-wide 24h cache. A query per proposal, dropped once it is no longer shown, keeps the
    // next proposal from showing the previous flags while the new ones load.
    staleTime: 0,
    gcTime: 0,
  });

  const isRedirected =
    !!config &&
    isRedirectedDapp(
      proposal.proposer.metadata.url,
      verifyContext,
      config.dappDomains,
    );
  const isDismissedModal = config?.variant === "modal" && dismissed;
  const variant = isRedirected && !isDismissedModal ? config.variant : null;

  const {
    mutate: explore,
    isError,
    variables: exploredProposalKey,
  } = useMutation({
    mutationFn: (_proposalKey: string) => openPerps(client),
    onSuccess: () => setDismissed(true),
    onError: (error) => console.warn("Could not open perps", error),
  });
  // A failure belongs to the proposal it happened on, not to the one that replaced it.
  const exploreFailed = isError && exploredProposalKey === proposalKey;

  const onDismiss = useCallback(() => setDismissed(true), [setDismissed]);
  const onExplore = useCallback(
    () => explore(proposalKey),
    [explore, proposalKey],
  );

  return { variant, exploreFailed, onExplore, onDismiss };
}
