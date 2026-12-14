import { walletInfoAtom, walletUserIdAtom } from "@/store/wallet-api.store";
import { walletKitAtom } from "@/store/walletKit.store";
import {
  getPlatformProperties,
  type PlatformProperties,
} from "@/utils/platform.util";
import { AnalyticsBrowser } from "@segment/analytics-next";
import * as Sentry from "@sentry/react";
import type { IWalletKit } from "@reown/walletkit";
import { atom, useAtomValue, type createStore } from "jotai";
import { useCallback, useEffect, useMemo } from "react";
import useSessions from "./useSessions";

export const analyticsOptions = { ip: "0.0.0.0" };

const APP_NAME = "Wallet Connect v2";
const version = import.meta.env.VITE_APP_VERSION;

export const analyticsAtom = atom((get) => {
  const analytics = new AnalyticsBrowser();

  // Resolves with whether events must be sent: tracking is consented, a write key exists and the SDK loaded.
  // Using .then instead of await to return instantly the analytics object
  // And not wait for the infos before allowing the user to move in the UI
  // Then load analytics only once when we get the infos
  const isTrackingEnabled = get(walletInfoAtom)
    .then(async ({ wallet: { name }, tracking }) => {
      let writeKey: string | undefined;
      if (name === "ledger-live-desktop") {
        writeKey = import.meta.env.VITE_PUBLIC_SEGMENT_API_KEY_DESKTOP;
      } else if (name === "ledger-live-mobile") {
        writeKey = import.meta.env.VITE_PUBLIC_SEGMENT_API_KEY_MOBILE;
      }

      if (!tracking || !writeKey) {
        return false;
      }

      await analytics.load({ writeKey });
      return true;
    })
    .catch((error: unknown) => {
      Sentry.captureException(error);
      return false;
    });

  // We have to return in an array or object to get the correct type in the end
  // Not sure what's happening, it's going to the implemented type of the base class `AnalyticsBuffered`
  // And then always shows `[Analytics, Context]` as the type when get the value with `useAtomValue`
  // Maybe related to the way jotai types the hook with the promise
  return [analytics, isTrackingEnabled] as const;
});

const identifiedUsers = new WeakMap<AnalyticsBrowser, string>();

async function identifyUser(
  analytics: AnalyticsBrowser,
  userId: string,
  userProperties: ReturnType<typeof buildUserProperties>,
) {
  identifiedUsers.set(analytics, userId);
  try {
    return await analytics.identify(userId, userProperties, analyticsOptions);
  } catch (error) {
    identifiedUsers.delete(analytics);
    throw error;
  }
}

function runIfTrackingEnabled(
  isTrackingEnabled: Promise<boolean>,
  action: () => Promise<unknown> | void,
) {
  void isTrackingEnabled
    .then((isEnabled) => (isEnabled ? action() : undefined))
    .catch((error: unknown) => {
      Sentry.captureException(error);
    });
}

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
 * Sends an event without a React render: the user id, the wallet info and the sessions count
 * are resolved when called, and nothing is sent when tracking is disabled or the SDK failed to load.
 * The sessions count is read before waiting for anything so it describes the state when the event occurred,
 * and the user is identified before the first event so it is attributed to them.
 *
 * Fire and forget: failures are reported to Sentry, never thrown.
 *
 * @param store - Jotai store holding the analytics, user id and wallet info atoms.
 * @param walletKit - WalletKit instance, read for the number of connected sessions.
 * @param eventName - Name of the event.
 * @param eventProperties - Properties merged over the user properties.
 */
export async function trackEvent(
  store: ReturnType<typeof createStore>,
  walletKit: IWalletKit,
  eventName: string,
  eventProperties?: Record<string, unknown>,
) {
  const sessionsConnected = walletKit.engine.signClient.session.getAll().length;
  try {
    const [analytics, isTrackingEnabled] = store.get(analyticsAtom);
    const [isEnabled, userId, walletInfo] = await Promise.all([
      isTrackingEnabled,
      store.get(walletUserIdAtom),
      store.get(walletInfoAtom),
    ]);
    if (!isEnabled) {
      return;
    }
    const userProperties = buildUserProperties({
      sessionsConnected,
      userId,
      platformProperties: getPlatformProperties(
        walletInfo.wallet.name,
        navigator.userAgent,
      ),
    });
    if (identifiedUsers.get(analytics) !== userId) {
      await identifyUser(analytics, userId, userProperties);
    }
    await analytics.track(
      eventName,
      { ...userProperties, ...eventProperties },
      analyticsOptions,
    );
  } catch (error) {
    Sentry.captureException(error);
  }
}

/**
 * Provides `track` and `page` analytics functions, and identifies the user.
 *
 * The hook suspends until the user id, the wallet info and the sessions are loaded,
 * and re-renders when the sessions count changes. If you only need to track events
 * and do not want to wait for them, use `trackEvent` instead.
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
  const [analytics, isTrackingEnabled] = useAtomValue(analyticsAtom);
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
    runIfTrackingEnabled(isTrackingEnabled, () =>
      identifyUser(analytics, userId, userProperties),
    );
  }, [analytics, isTrackingEnabled, userId, userProperties]);

  const track = useCallback(
    (eventName: string, eventProperties?: Record<string, unknown>) => {
      const allProperties = {
        ...userProperties,
        ...eventProperties,
      };
      runIfTrackingEnabled(isTrackingEnabled, () =>
        analytics.track(eventName, allProperties, analyticsOptions),
      );
    },
    [analytics, isTrackingEnabled, userProperties],
  );

  const page = useCallback(
    (pageName: string, eventProperties?: Record<string, unknown>) => {
      const allProperties = {
        ...userProperties,
        ...eventProperties,
      };
      runIfTrackingEnabled(isTrackingEnabled, () =>
        analytics.page(APP_NAME, pageName, allProperties, analyticsOptions),
      );
    },
    [analytics, isTrackingEnabled, userProperties],
  );

  return useMemo(
    () => ({
      track,
      page,
    }),
    [track, page],
  );
}
