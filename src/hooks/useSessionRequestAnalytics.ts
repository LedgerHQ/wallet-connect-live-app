import {
  connectionEntriesAtom,
  getConnectionEntry,
} from "@/store/connectionEntry.store";
import {
  getDappInfo,
  getSessionPairingTopic,
  getUrlOrigin,
} from "@/utils/dappInfo";
import type { IWalletKit } from "@reown/walletkit";
import { getSdkError } from "@walletconnect/utils";
import { useStore } from "jotai";
import { useCallback, useEffect, useRef } from "react";
import { sessionRequestReporters } from "./requestHandlers/analytics";
import { toSessionError } from "./requestHandlers/analytics/common";
import {
  getResponseCause,
  hasResponseCause,
} from "./requestHandlers/analytics/responseCause";
import type {
  SafeAnalyticsCallback,
  SessionError,
  SessionRequest,
  SessionRequestAnalyticsReporter,
  SessionRequestProperties,
  SessionRequestResponse,
  TrackEvent,
} from "./requestHandlers/analytics/types";

const hasActiveSession = (walletKit: IWalletKit, topic: string) => {
  try {
    walletKit.engine.signClient.session.get(topic);
    return true;
  } catch {
    return false;
  }
};

type PendingRequest = {
  topic: string;
  disconnect: () => void;
  expire: () => void;
};

export function useSessionRequestAnalytics(
  walletKit: IWalletKit,
  track: TrackEvent,
) {
  const store = useStore();
  const trackRef = useRef(track);
  const pendingRequestsRef = useRef(new Map<number, PendingRequest>());

  useEffect(() => {
    trackRef.current = track;
  }, [track]);

  const safeSendAnalytics: SafeAnalyticsCallback = useCallback(
    (eventName, eventProperties) => {
      try {
        trackRef.current(eventName, eventProperties);
      } catch (error) {
        console.error("Session request analytics failed", error);
      }
    },
    [],
  );

  const startSessionRequestAnalytics = useCallback(
    ({ topic, id, chainId, method }: SessionRequest) => {
      const pendingRequests = pendingRequestsRef.current;
      const dapp = getDappInfo(walletKit, topic);
      const flowId = getSessionPairingTopic(walletKit, topic);
      const properties: SessionRequestProperties = {
        dapp: dapp.name,
        url: getUrlOrigin(dapp.url),
        network: chainId,
        method,
        request_id: id,
        entry:
          flowId === undefined
            ? "unknown"
            : getConnectionEntry(store.get(connectionEntriesAtom), flowId),
        flow_id: flowId,
      };
      const reporters = sessionRequestReporters.filter((reporter) =>
        reporter.supportsMethod(method),
      );
      let settled = false;

      const settle = (
        notify: (reporter: SessionRequestAnalyticsReporter) => void,
      ) => {
        if (settled) return;
        settled = true;
        if (pendingRequests.get(id) === pending) {
          pendingRequests.delete(id);
        }
        reporters.forEach(notify);
      };

      const notifyResponse = (
        response: SessionRequestResponse,
        sessionError?: SessionError,
      ) =>
        settle((reporter) =>
          reporter.onResponse(
            safeSendAnalytics,
            response,
            properties,
            sessionError,
          ),
        );

      const pending: PendingRequest = {
        topic,
        disconnect: () =>
          notifyResponse({
            id,
            jsonrpc: "2.0",
            error: getSdkError("USER_DISCONNECTED"),
          }),
        expire: () =>
          settle((reporter) =>
            reporter.onExpire(safeSendAnalytics, properties),
          ),
      };

      const analyticsWalletKit = new Proxy(walletKit, {
        get(target, property) {
          if (property === "respondSessionRequest") {
            return async (
              params: Parameters<IWalletKit["respondSessionRequest"]>[0],
            ) => {
              const sessionError = hasResponseCause(params.response)
                ? toSessionError(getResponseCause(params.response))
                : undefined;
              const result = await target
                .respondSessionRequest(params)
                .catch((error: unknown) => {
                  if (!hasActiveSession(target, topic)) {
                    pending.disconnect();
                  }
                  throw error;
                });
              notifyResponse(params.response, sessionError);
              return result;
            };
          }
          return Reflect.get(target, property) as unknown;
        },
      });

      pendingRequests.set(id, pending);
      reporters.forEach((reporter) =>
        reporter.onStart(safeSendAnalytics, properties),
      );

      return { analyticsWalletKit, reportDisconnected: pending.disconnect };
    },
    [walletKit, store, safeSendAnalytics],
  );

  const expireSessionRequestAnalytics = useCallback((id: number) => {
    pendingRequestsRef.current.get(id)?.expire();
  }, []);

  const disconnectSessionRequestAnalytics = useCallback((topic: string) => {
    [...pendingRequestsRef.current.values()]
      .filter((pending) => pending.topic === topic)
      .forEach((pending) => pending.disconnect());
  }, []);

  return {
    startSessionRequestAnalytics,
    expireSessionRequestAnalytics,
    disconnectSessionRequestAnalytics,
  };
}
