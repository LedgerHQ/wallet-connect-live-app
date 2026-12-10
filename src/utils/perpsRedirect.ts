import type { WalletAPIClient } from "@ledgerhq/wallet-api-client";
import type { Verify } from "@walletconnect/types";
import { z } from "zod";

export const PERPS_DEEPLINK = "ledgerwallet://perps";

const FEATURE_FLAGS_METHOD = "custom.featureFlags.get";
const DEEPLINK_OPEN_METHOD = "custom.deeplink.open";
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
 * The redirect config when Ledger Wallet enables both the redirect and its perps integration,
 * `null` otherwise, including on a Ledger Wallet that does not expose these flags.
 */
export async function fetchPerpsRedirectConfig(
  client: WalletAPIClient,
  walletName: string,
): Promise<PerpsRedirectConfig | null> {
  const perpsFlagId = PERPS_FLAG_ID_BY_WALLET[walletName];
  if (!perpsFlagId) return null;

  try {
    const response = await client.request(FEATURE_FLAGS_METHOD, {
      featureFlagIds: [REDIRECT_FLAG_ID, perpsFlagId],
    });
    const { features } = featureFlagsResponseSchema.parse(response);
    const redirect = redirectFlagSchema.safeParse(features[REDIRECT_FLAG_ID]);
    const perps = enabledFlagSchema.safeParse(features[perpsFlagId]);
    if (!redirect.success || !perps.success) return null;
    return redirect.data.params;
  } catch {
    return null;
  }
}

function getHostname(url: string | undefined): string | undefined {
  if (!url) return undefined;
  try {
    return new URL(url).hostname;
  } catch {
    return undefined;
  }
}

/**
 * Trusts the domain WalletConnect verified over the one the dApp declares, and never matches
 * a dApp flagged as a scam.
 */
export function isRedirectedDapp(
  dappUrl: string,
  verifyContext: Verify.Context | undefined,
  dappDomains: string[],
): boolean {
  const verified = verifyContext?.verified;
  if (verified?.isScam) return false;

  const hostname =
    verified?.validation === "VALID"
      ? getHostname(verified.origin)
      : getHostname(dappUrl);

  return hostname !== undefined && dappDomains.includes(hostname);
}

export async function openPerps(client: WalletAPIClient): Promise<void> {
  await client.request(DEEPLINK_OPEN_METHOD, { url: PERPS_DEEPLINK });
}
