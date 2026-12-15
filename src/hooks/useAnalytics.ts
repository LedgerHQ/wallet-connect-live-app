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

  // Resolves with the loaded client in a box (AnalyticsBrowser is thenable, so it cannot be resolved directly),
  // or null when events must not be sent:
  // tracking is not consented, no write key exists or the SDK failed to load.
  // Using .then instead of await to return instantly the atom value
  // And not wait for the infos before allowing the user to move in the UI
  // Then load analytics only once when we get the infos
  const clientPromise = get(walletInfoAtom)
    .then(async ({ wallet: { name }, tracking }) => {
      let writeKey: string | undefined;
      if (name === "ledger-live-desktop") {
        writeKey = import.meta.env.VITE_PUBLIC_SEGMENT_API_KEY_DESKTOP;
      } else if (name === "ledger-live-mobile") {
        writeKey = import.meta.env.VITE_PUBLIC_SEGMENT_API_KEY_MOBILE;
      }

      if (!tracking || !writeKey) {
        return null;
      }

      await analytics.load({ writeKey });
      return { client: analytics };
    })
    .catch((error: unknown) => {
      Sentry.captureException(error);
      return null;
    });

  // The promise is wrapped in an object so that jotai does not unwrap it and suspend on it
  return { clientPromise };
});

type AnalyticsClient = AnalyticsBrowser;
type ClientPromise = Promise<{ client: AnalyticsClient } | null>;
type UserProperties = ReturnType<typeof buildUserProperties>;

const identifications = new WeakMap<
  AnalyticsClient,
  { userId: string; promise: Promise<unknown> }
>();

async function callIdentify(
  client: AnalyticsClient,
  userId: string,
  userProperties: UserProperties,
) {
  return client.identify(userId, userProperties, analyticsOptions);
}

function identify(
  client: AnalyticsClient,
  userId: string,
  userProperties: UserProperties,
  refresh: boolean,
) {
  const current = identifications.get(client);
  if (!refresh && current?.userId === userId) {
    return current.promise;
  }
  const promise: Promise<unknown> = callIdentify(
    client,
    userId,
    userProperties,
  ).catch((error: unknown) => {
    if (identifications.get(client)?.promise === promise) {
      identifications.delete(client);
    }
    throw error;
  });
  identifications.set(client, { userId, promise });
  return promise;
}

async function ensureIdentified(
  clientPromise: ClientPromise,
  userId: string,
  userProperties: UserProperties,
  refresh: boolean,
) {
  const loaded = await clientPromise;
  if (!loaded) {
    return null;
  }
  await identify(loaded.client, userId, userProperties, refresh);
  return loaded;
}

/**
 * Single entry point of every analytics event. Waits for the client to be ready, then for the identification
 * of the user (started if needed), and only then runs `send`. Nothing is sent when tracking is disabled,
 * the SDK failed to load or the identification failed. Failures are reported to Sentry, never thrown.
 */
async function sendAnalytics(
  clientPromise: ClientPromise,
  userId: string,
  userProperties: UserProperties,
  send: (client: AnalyticsClient) => Promise<unknown> | void,
) {
  try {
    const loaded = await ensureIdentified(
      clientPromise,
      userId,
      userProperties,
      false,
    );
    if (loaded) {
      await send(loaded.client);
    }
  } catch (error) {
    Sentry.captureException(error);
  }
}

/**
 * Identifies the user again with the given properties, even if already identified.
 * Does nothing when tracking is disabled or the SDK failed to load. Failures are reported to Sentry, never thrown.
 */
async function refreshIdentity(
  clientPromise: ClientPromise,
  userId: string,
  userProperties: UserProperties,
) {
  try {
    await ensureIdentified(clientPromise, userId, userProperties, true);
  } catch (error) {
    Sentry.captureException(error);
  }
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
    const { clientPromise } = store.get(analyticsAtom);
    const [userId, walletInfo] = await Promise.all([
      store.get(walletUserIdAtom),
      store.get(walletInfoAtom),
    ]);
    const userProperties = buildUserProperties({
      sessionsConnected,
      userId,
      platformProperties: getPlatformProperties(
        walletInfo.wallet.name,
        navigator.userAgent,
      ),
    });
    await sendAnalytics(clientPromise, userId, userProperties, (client) =>
      client.track(
        eventName,
        { ...userProperties, ...eventProperties },
        analyticsOptions,
      ),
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
  const { clientPromise } = useAtomValue(analyticsAtom);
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
    void refreshIdentity(clientPromise, userId, userProperties);
  }, [clientPromise, userId, userProperties]);

  const track = useCallback(
    (eventName: string, eventProperties?: Record<string, unknown>) => {
      const allProperties = {
        ...userProperties,
        ...eventProperties,
      };
      void sendAnalytics(clientPromise, userId, userProperties, (client) =>
        client.track(eventName, allProperties, analyticsOptions),
      );
    },
    [clientPromise, userId, userProperties],
  );

  const page = useCallback(
    (pageName: string, eventProperties?: Record<string, unknown>) => {
      const allProperties = {
        ...userProperties,
        ...eventProperties,
      };
      void sendAnalytics(clientPromise, userId, userProperties, (client) =>
        client.page(APP_NAME, pageName, allProperties, analyticsOptions),
      );
    },
    [clientPromise, userId, userProperties],
  );

  return useMemo(
    () => ({
      track,
      page,
    }),
    [track, page],
  );
}
