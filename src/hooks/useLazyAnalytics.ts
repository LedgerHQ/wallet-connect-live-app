import { walletInfoAtom, walletUserIdAtom } from "@/store/wallet-api.store";
import { getPlatformProperties } from "@/utils/platform.util";
import type { IWalletKit } from "@reown/walletkit";
import { useStore } from "jotai";
import { useCallback } from "react";
import {
  analyticsAtom,
  analyticsOptions,
  buildUserProperties,
} from "./useAnalytics";

/**
 * Tracks analytics events without suspending on the user id or the sessions.
 *
 * The user id, the wallet info and the sessions count are resolved when an
 * event is tracked, not when the hook renders. Use `useAnalytics` instead when
 * you also need `page` tracking or the `identify` call.
 *
 * @param walletKit - WalletKit instance, read at tracking time for the number of connected sessions.
 * @returns An object with a `track` function, stable as long as `walletKit` and the jotai store do not change.
 * `track(eventName, eventProperties?)` is fire and forget: it returns nothing, merges `eventProperties`
 * over the user properties, and logs instead of throwing when tracking fails.
 */
export default function useLazyAnalytics(walletKit: IWalletKit) {
  const store = useStore();

  const track = useCallback(
    (eventName: string, eventProperties?: Record<string, unknown>) => {
      void (async () => {
        try {
          const [analytics] = store.get(analyticsAtom);
          const [userId, walletInfo] = await Promise.all([
            store.get(walletUserIdAtom),
            store.get(walletInfoAtom),
          ]);
          const userProperties = buildUserProperties({
            sessionsConnected:
              walletKit.engine.signClient.session.getAll().length,
            userId,
            platformProperties: getPlatformProperties(
              walletInfo.wallet.name,
              navigator.userAgent,
            ),
          });
          await analytics.track(
            eventName,
            { ...userProperties, ...eventProperties },
            analyticsOptions,
          );
        } catch (error) {
          console.error("Lazy analytics tracking failed", error);
        }
      })();
    },
    [store, walletKit],
  );

  return { track };
}
