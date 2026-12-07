import { EIP155_SIGNING_METHODS } from "@/data/methods/EIP155Data.methods";
import { OneClickAuthPayload } from "@/types/types";
import { describe, expect, it } from "vitest";
import { convertPayloadToFakeProposal } from "../oneClickAuth";

const buildPayload = (chains: string[]): OneClickAuthPayload =>
  ({
    id: 42,
    topic: "pairing-topic",
    params: {
      expiryTimestamp: 1234,
      requester: {
        publicKey: "pk",
        metadata: { name: "dApp", description: "", url: "", icons: [] },
      },
      authPayload: { chains },
    },
  }) as unknown as OneClickAuthPayload;

describe("convertPayloadToFakeProposal", () => {
  it("returns null without payload", () => {
    expect(convertPayloadToFakeProposal(undefined)).toBeNull();
  });

  it("maps the payload fields to a proposal", () => {
    const payload = buildPayload(["eip155:1"]);

    expect(convertPayloadToFakeProposal(payload)).toEqual({
      id: 42,
      expiryTimestamp: 1234,
      relays: [],
      proposer: payload.params.requester,
      requiredNamespaces: {},
      optionalNamespaces: {
        eip155: {
          chains: ["eip155:1"],
          methods: Object.values(EIP155_SIGNING_METHODS),
          events: [],
        },
      },
      pairingTopic: "pairing-topic",
    });
  });

  it("keeps only requested chains, not every supported chain", () => {
    const proposal = convertPayloadToFakeProposal(
      buildPayload(["eip155:1", "eip155:137"]),
    );

    expect(proposal?.optionalNamespaces.eip155.chains).toEqual([
      "eip155:1",
      "eip155:137",
    ]);
    expect(proposal?.optionalNamespaces.eip155.chains).not.toContain(
      "eip155:56",
    );
  });

  it("drops requested chains that are not supported", () => {
    const proposal = convertPayloadToFakeProposal(
      buildPayload(["eip155:1", "eip155:99999999"]),
    );

    expect(proposal?.optionalNamespaces.eip155.chains).toEqual(["eip155:1"]);
  });
});
