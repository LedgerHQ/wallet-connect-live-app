import { useCallback } from "react";
import { useSuspenseQuery } from "@tanstack/react-query";
import type { IWalletKit } from "@reown/walletkit";
import type { ProposalTypes } from "@walletconnect/types";

export const queryKey = ["pendingProposals"];

export function useQueryFn(
  walletKit: IWalletKit,
): () => ProposalTypes.Struct[] {
  return useCallback(() => {
    // Even though ProposalTypes.Struct declares both namespaces as required, a dApp can omit
    // them (e.g. optionalNamespaces) and the WalletConnect client stores the proposal as received.
    return walletKit.engine.signClient.proposal.getAll().map((proposal) => ({
      ...proposal,
      requiredNamespaces: proposal.requiredNamespaces ?? {},
      optionalNamespaces: proposal.optionalNamespaces ?? {},
    }));
  }, [walletKit]);
}

export default function usePendingProposals(walletKit: IWalletKit) {
  const queryFn = useQueryFn(walletKit);

  return useSuspenseQuery({
    queryKey,
    queryFn,
  });
}
