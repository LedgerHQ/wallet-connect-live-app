import { walletInfoAtom, walletUserIdAtom } from "@/store/wallet-api.store";
import { walletKitAtom } from "@/store/walletKit.store";
import {
  getPlatformProperties,
  type PlatformProperties,
} from "@/utils/platform.util";
import { AnalyticsBrowser } from "@segment/analytics-next";
import { atom, useAtomValue } from "jotai";
import { useCallback, useEffect, useMemo } from "react";
import useSessions from "./useSessions";

export const analyticsOptions = { ip: "0.0.0.0" };

const APP_NAME = "Wallet Connect v2";
const version = import.meta.env.VITE_APP_VERSION;

export const analyticsAtom = atom((get) => {
  const analytics = new AnalyticsBrowser();

  // Using .then instead of await to return instantly the analytics object
  // And not wait for the infos before allowing the user to move in the UI
  // Then load analytics only once when we get the infos
  void get(walletInfoAtom).then(({ wallet: { name }, tracking }) => {
    let writeKey: string | undefined;
    if (name === "ledger-live-desktop") {
      writeKey = import.meta.env.VITE_PUBLIC_SEGMENT_API_KEY_DESKTOP;
    } else if (name === "ledger-live-mobile") {
      writeKey = import.meta.env.VITE_PUBLIC_SEGMENT_API_KEY_MOBILE;
    }

    if (tracking && writeKey) {
      analytics.load({ writeKey });
    }
  });

  // We have to return in an array or object to get the correct type in the end
  // Not sure what's happening, it's going to the implemented type of the base class `AnalyticsBuffered`
  // And then always shows `[Analytics, Context]` as the type when get the value with `useAtomValue`
  // Maybe related to the way jotai types the hook with the promise
  return [analytics];
});

export function buildUserProperties({
  sessionsConnected,
  userId,
  platformProperties,
}: {
  sessionsConnected: number;
  userId: string;
  platformProperties: PlatformProperties;
}) {
  return {
    sessionsConnected,
    live_app: APP_NAME,
    live_app_version: version,
    userId,
    ...platformProperties,
  };
}

/**
 * Provides `track` and `page` analytics functions, and identifies the user.
 *
 * The hook suspends until the user id, the wallet info and the sessions are loaded,
 * and re-renders when the sessions count changes. If you only need to track events
 * and do not want to wait for them, use `useLazyAnalytics` instead.
 *
 * Takes no parameters.
 *
 * @returns An object with:
 * - `track(eventName, eventProperties?)`: sends an event with the user properties merged with `eventProperties`.
 * - `page(pageName, eventProperties?)`: sends a page view with the user properties merged with `eventProperties`.
 *
 * Both functions change when the user id, the platform or the sessions count change.
 * The user is identified with these user properties whenever they change.
 */
export default function useAnalytics() {
  const [analytics] = useAtomValue(analyticsAtom);
  const userId = useAtomValue(walletUserIdAtom);
  const walletInfo = useAtomValue(walletInfoAtom);
  const walletKit = useAtomValue(walletKitAtom);
  const sessions = useSessions(walletKit);
  const sessionsConnected = sessions.data.length;

  const walletName = walletInfo.wallet.name;

  const platformProperties = useMemo(
    () => getPlatformProperties(walletName, navigator.userAgent),
    [walletName],
  );

  const userProperties = useMemo(
    () =>
      buildUserProperties({ sessionsConnected, userId, platformProperties }),
    [sessionsConnected, userId, platformProperties],
  );

  useEffect(() => {
    void analytics.identify(userId, userProperties, analyticsOptions);
  }, [analytics, userId, userProperties]);

  const track = useCallback(
    (eventName: string, eventProperties?: Record<string, unknown>) => {
      const allProperties = {
        ...userProperties,
        ...eventProperties,
      };
      void analytics.track(eventName, allProperties, analyticsOptions);
    },
    [analytics, userProperties],
  );

  const page = useCallback(
    (pageName: string, eventProperties?: Record<string, unknown>) => {
      const allProperties = {
        ...userProperties,
        ...eventProperties,
      };
      void analytics.page(APP_NAME, pageName, allProperties, analyticsOptions);
    },
    [analytics, userProperties],
  );

  return useMemo(
    () => ({
      track,
      page,
    }),
    [track, page],
  );
}
