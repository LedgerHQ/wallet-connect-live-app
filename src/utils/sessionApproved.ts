import type { WalletAPIClient } from "@ledgerhq/wallet-api-client";
import type { SessionTypes, Verify } from "@walletconnect/types";

const SESSION_APPROVED_METHOD = "custom.walletconnect.sessionApproved";

export type SessionApprovedParams = {
  topic: string;
  name: string;
  url: string;
  verifiedOrigin?: string;
  validation?: Verify.Context["verified"]["validation"];
  isScam: boolean;
};

export function buildSessionApprovedParams(
  session: Pick<SessionTypes.Struct, "topic" | "peer">,
  verifyContext: Verify.Context | undefined,
): SessionApprovedParams {
  const verified = verifyContext?.verified;
  return {
    topic: session.topic,
    name: session.peer.metadata.name,
    url: session.peer.metadata.url,
    verifiedOrigin: verified?.origin,
    validation: verified?.validation,
    isScam: verified?.isScam === true,
  };
}

/**
 * Tells Ledger Wallet which dApp the user just connected to. Never rejects: a Ledger Wallet
 * version without the handler must not break the connection.
 */
export async function notifySessionApproved(
  client: WalletAPIClient,
  params: SessionApprovedParams,
): Promise<boolean> {
  try {
    await client.request(SESSION_APPROVED_METHOD, params);
    return true;
  } catch {
    return false;
  }
}
