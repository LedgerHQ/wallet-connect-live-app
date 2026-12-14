import useAnalytics from "@/hooks/useAnalytics";
import { walletAPIClientAtom, walletInfoAtom } from "@/store/wallet-api.store";
import {
  getVerifyContextKey,
  verifyContextByRequestAtom,
  type VerifyRequestType,
} from "@/store/walletKit.store";
import {
  fetchPerpsRedirectConfig,
  getTrustedDappUrl,
  isRedirectedDapp,
  openPerps,
  type PerpsRedirectVariant,
} from "@/utils/perpsRedirect";
import { getUrlOrigin } from "@/utils/dappInfo";
import { useMutation, useQuery } from "@tanstack/react-query";
import type { ProposalTypes } from "@walletconnect/types";
import { atom, useAtom, useAtomValue } from "jotai";
import { useCallback, useEffect, useMemo, useRef } from "react";

export const perpsRedirectQueryKey = ["perpsRedirectConfig"];

export const PERPS_REDIRECT_EVENTS = {
  viewed: "perps_redirect_viewed",
  ctaClicked: "perps_redirect_cta_clicked",
  dismissed: "perps_redirect_dismissed",
} as const;

const PAGE = "Wallet Connect Session Request";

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

  const analytics = useAnalytics();
  const { name: dapp, url: dappUrl } = proposal.proposer.metadata;
  // The URL that made the dApp eligible, and its origin only: a declared URL's path or query
  // may identify the user. A custom scheme (`walletconnect://…`) has no origin: leave it out.
  const origin = getUrlOrigin(getTrustedDappUrl(dappUrl, verifyContext));
  const url = origin === "null" ? undefined : origin;
  const eventProperties = useMemo(
    () => ({ variant, dapp, url, page: PAGE }),
    [variant, dapp, url],
  );

  // One `viewed` per display, and at most one `dismissed` for it, even if the dialog reports
  // its closing twice or the effect runs again (new analytics properties, React strict mode).
  const displayedRef = useRef<string | null>(null);
  const dismissTrackedRef = useRef(false);
  useEffect(() => {
    if (!variant) {
      displayedRef.current = null;
      return;
    }
    const display = `${proposalKey}:${variant}`;
    if (displayedRef.current === display) return;
    displayedRef.current = display;
    dismissTrackedRef.current = false;
    analytics.track(PERPS_REDIRECT_EVENTS.viewed, eventProperties);
  }, [analytics, eventProperties, proposalKey, variant]);

  const onDismiss = useCallback(() => {
    if (!dismissTrackedRef.current) {
      dismissTrackedRef.current = true;
      analytics.track(PERPS_REDIRECT_EVENTS.dismissed, eventProperties);
    }
    setDismissed(true);
  }, [analytics, eventProperties, setDismissed]);

  const onExplore = useCallback(() => {
    analytics.track(PERPS_REDIRECT_EVENTS.ctaClicked, eventProperties);
    explore(proposalKey);
  }, [analytics, eventProperties, explore, proposalKey]);

  return { variant, exploreFailed, onExplore, onDismiss };
}
