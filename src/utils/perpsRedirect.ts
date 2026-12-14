import {
  RpcError,
  RpcErrorCode,
  ServerError,
  type WalletAPIClient,
} from "@ledgerhq/wallet-api-client";
import type { Verify } from "@walletconnect/types";
import { z } from "zod";

export const PERPS_DEEPLINK = "ledgerwallet://perps";

const REDIRECT_FLAG_ID = "ptxPerpsWalletConnectRedirect";

const PERPS_FLAG_ID_BY_WALLET: Record<string, string> = {
  "ledger-live-desktop": "ptxPerpsLiveApp",
  "ledger-live-mobile": "ptxPerpsLiveAppMobile",
};

const enabledFlagSchema = z.object({ enabled: z.literal(true) });

const redirectFlagSchema = z.object({
  enabled: z.literal(true),
  params: z.object({
    variant: z.enum(["banner", "modal"]),
    dappDomains: z.array(z.string()),
  }),
});

const featureFlagsResponseSchema = z.object({
  features: z.record(z.string(), z.unknown()),
});

export type PerpsRedirectVariant = "banner" | "modal";

export type PerpsRedirectConfig = {
  variant: PerpsRedirectVariant;
  dappDomains: string[];
};

/**
 * Whether the host refused a request because it does not implement it or did not grant it to
 * this live app: asking again will not change the answer.
 */
export function isUnsupportedRequestError(error: unknown): boolean {
  if (error instanceof RpcError) {
    return error.getCode() === RpcErrorCode.METHOD_NOT_FOUND;
  }
  if (error instanceof ServerError) {
    const code = error.getCode();
    return code === "NOT_IMPLEMENTED_BY_WALLET" || code === "PERMISSION_DENIED";
  }
  return false;
}

/**
 * The redirect config when Ledger Wallet enables both the redirect and its perps integration,
 * `null` otherwise, including on a Ledger Wallet that does not expose these flags.
 *
 * Rejects on any other failure of the request, so that a transient one can be retried instead
 * of being taken for disabled flags.
 */
export async function fetchPerpsRedirectConfig(
  client: WalletAPIClient,
  walletName: string,
): Promise<PerpsRedirectConfig | null> {
  const perpsFlagId = PERPS_FLAG_ID_BY_WALLET[walletName];
  if (!perpsFlagId) return null;

  let response: unknown;
  try {
    response = await client.request("custom.featureFlags.get", {
      featureFlagIds: [REDIRECT_FLAG_ID, perpsFlagId],
    });
  } catch (error) {
    if (isUnsupportedRequestError(error)) return null;
    throw error;
  }

  const parsed = featureFlagsResponseSchema.safeParse(response);
  if (!parsed.success) return null;
  const { features } = parsed.data;
  const redirect = redirectFlagSchema.safeParse(features[REDIRECT_FLAG_ID]);
  const perps = enabledFlagSchema.safeParse(features[perpsFlagId]);
  if (!redirect.success || !perps.success) return null;
  return redirect.data.params;
}

function getHostname(url: string | undefined): string | undefined {
  if (!url) return undefined;
  try {
    return new URL(url).hostname;
  } catch {
    return undefined;
  }
}

/** The origin WalletConnect verified when there is one, the URL the dApp declares otherwise. */
export function getTrustedDappUrl(
  dappUrl: string,
  verifyContext: Verify.Context | undefined,
): string {
  const verified = verifyContext?.verified;
  return verified?.validation === "VALID" ? verified.origin : dappUrl;
}

/**
 * Trusts the domain WalletConnect verified over the one the dApp declares, and never matches
 * a dApp flagged as a scam, nor one whose declared URL WalletConnect found to be wrong.
 */
export function isRedirectedDapp(
  dappUrl: string,
  verifyContext: Verify.Context | undefined,
  dappDomains: string[],
): boolean {
  const verified = verifyContext?.verified;
  if (verified?.isScam || verified?.validation === "INVALID") return false;

  const hostname = getHostname(getTrustedDappUrl(dappUrl, verifyContext));
  return hostname !== undefined && dappDomains.includes(hostname);
}

export async function openPerps(client: WalletAPIClient): Promise<void> {
  await client.request("custom.deeplink.open", { url: PERPS_DEEPLINK });
}
