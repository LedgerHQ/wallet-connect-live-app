import type { IWalletKit } from "@reown/walletkit";

export type DappInfo = { name?: string; url?: string };

export function getDappInfo(walletKit: IWalletKit, topic: string): DappInfo {
  try {
    const metadata =
      walletKit.engine.signClient.session.get(topic)?.peer?.metadata;
    if (!metadata) return {};
    return {
      name: metadata.name,
      url: metadata.url,
    };
  } catch {
    return {};
  }
}

export function getUrlOrigin(url: string | undefined): string | undefined {
  if (!url) return undefined;
  try {
    return new URL(url).origin;
  } catch {
    return undefined;
  }
}

export function getSessionPairingTopic(
  walletKit: IWalletKit,
  topic: string,
): string | undefined {
  try {
    return walletKit.engine.signClient.session.get(topic)?.pairingTopic;
  } catch {
    return undefined;
  }
}
