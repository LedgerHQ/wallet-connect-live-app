import type { VerifyRequestType } from "@/store/walletKit.store";
import type { ProposalTypes } from "@walletconnect/types";
import { PerpsRedirectView } from "./PerpsRedirectView";
import { usePerpsRedirectViewModel } from "./usePerpsRedirectViewModel";

type Props = Readonly<{
  proposal: ProposalTypes.Struct;
  verifyType: VerifyRequestType;
}>;

/** Invites users of a perps dApp (Hyperliquid) to the perps integration of Ledger Wallet. */
export function PerpsRedirect({ proposal, verifyType }: Props) {
  return (
    <PerpsRedirectView {...usePerpsRedirectViewModel(proposal, verifyType)} />
  );
}
