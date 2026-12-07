import { EIP155_SIGNING_METHODS } from "@/data/methods/EIP155Data.methods";
import { EIP155_CHAINS } from "@/data/network.config";
import { OneClickAuthPayload } from "@/types/types";
import { ProposalTypes } from "@walletconnect/types";

const supportedMethods = Object.values(EIP155_SIGNING_METHODS);
const supportedChains = Object.values(EIP155_CHAINS).map(
  (network) => network.namespace,
);

export const convertPayloadToFakeProposal = (
  payload?: OneClickAuthPayload,
): ProposalTypes.Struct | null => {
  if (!payload) return null;

  return {
    id: payload.id,
    expiryTimestamp: payload.params.expiryTimestamp,
    relays: [],
    proposer: payload.params.requester,
    requiredNamespaces: {},
    optionalNamespaces: {
      eip155: {
        chains: payload.params.authPayload.chains.filter((chain) =>
          supportedChains.includes(chain),
        ),
        methods: supportedMethods,
        events: [],
      },
    },
    pairingTopic: payload.topic,
  };
};
