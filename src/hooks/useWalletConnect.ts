import {
  bip122SessionAccountsAtom,
  recordBip122SessionAccountsAtom,
  removeBip122SessionAccountsAtom,
} from "@/store/bip122SessionAccounts.store";
import {
  walletAPIClientAtom,
  walletCapabilitiesAtom,
  walletInfoAtom,
} from "@/store/wallet-api.store";
import {
  connectionStatusAtom,
  coreAtom,
  loadingAtom,
  oneClickAuthPayloadAtom,
  showBackToBrowserModalAtom,
  addVerifyContextAtom,
  getVerifyContextKey,
  walletKitAtom,
} from "@/store/walletKit.store";
import { OneClickAuthPayload } from "@/types/types";
import { resolveApprovedBip122Accounts } from "@/utils/bip122";
import {
  getErrorMessage,
  getSafeRedirectUrl,
  isBIP122Chain,
  isCosmosChain,
  isCosmosSupportEnabled,
  isEIP155Chain,
  isRippleChain,
  isSolanaChain,
  isSolanaSupportEnabled,
  isSuiChain,
  isSuiSupportEnabled,
  isTezosChain,
  isTezosSupportEnabled,
  isXRPLSupportEnabled,
} from "@/utils/helper.util";
import { reportZodError } from "@/utils/sentryZod";
import { WalletKitTypes } from "@reown/walletkit";
import { useQueryClient } from "@tanstack/react-query";
import { useNavigate } from "@tanstack/react-router";
import { SignClientTypes } from "@walletconnect/types";
import { useAtom, useAtomValue, useSetAtom, useStore } from "jotai";
import { enqueueSnackbar } from "notistack";
import { useCallback, useEffect, useRef } from "react";
import { useTranslation } from "react-i18next";
import { ZodError } from "zod";
import { isWalletRequest } from "../utils/helper.util";
import {
  cancelSignatureRequests,
  isSignatureRequestCancelledError,
  withSignatureRequestGroup,
} from "../utils/signatureRequestGroup";
import { resumeSessionRequestQueue } from "../utils/sessionRequestQueue";
import { handleBIP122Request } from "./requestHandlers/BIP122";
import { handleCosmosRequest } from "./requestHandlers/Cosmos";
import { handleEIP155Request } from "./requestHandlers/EIP155";
import { handleXrpRequest } from "./requestHandlers/Ripple";
import { handleSolanaRequest } from "./requestHandlers/Solana";
import { handleSuiRequest } from "./requestHandlers/Sui";
import { handleTezosRequest } from "./requestHandlers/Tezos";
import { Errors, rejectRequest } from "./requestHandlers/utils";
import { handleWalletRequest } from "./requestHandlers/Wallet";
import useAccounts from "./useAccounts";
import { trackEvent } from "./useAnalytics";
import type { TrackEvent } from "./requestHandlers/analytics/types";
import {
  queryKey as pendingProposalsQueryKey,
  useQueryFn as usePendingProposalsQueryFn,
} from "./usePendingProposals";
import { queryKey as sessionsQueryKey } from "./useSessions";
import { useSessionRequestAnalytics } from "./useSessionRequestAnalytics";

function useWalletConnectStatus() {
  const core = useAtomValue(coreAtom);
  const [connectionStatus, setConnectionStatus] = useAtom(connectionStatusAtom);
  const { t } = useTranslation();

  useEffect(() => {
    if (core.relayer.connected && connectionStatus !== "connected") {
      setConnectionStatus("connected");
      enqueueSnackbar(t("connect.connected"), {
        connected: true,
        variant: "connectionNotification",
        anchorOrigin: {
          vertical: "top",
          horizontal: "right",
        },
      });
    }
  }, [connectionStatus, core.relayer, setConnectionStatus, t]);

  useEffect(() => {
    const onConnect = () => {
      setConnectionStatus("connected");
      enqueueSnackbar(t("connect.connected"), {
        connected: true,
        variant: "connectionNotification",
        anchorOrigin: {
          vertical: "top",
          horizontal: "right",
        },
      });
    };

    const onDisconnect = () => {
      setConnectionStatus("disconnected");
      enqueueSnackbar(t("connect.disconnected"), {
        connected: false,
        variant: "connectionNotification",
        anchorOrigin: {
          vertical: "top",
          horizontal: "right",
        },
      });
    };

    core.relayer.on("relayer_connect", onConnect);
    core.relayer.on("relayer_disconnect", onDisconnect);

    return () => {
      core.relayer.off("relayer_connect", onConnect);
      core.relayer.off("relayer_disconnect", onDisconnect);
    };
  }, [core.relayer, setConnectionStatus, t]);
}

export default function useWalletConnect() {
  const { t } = useTranslation();
  useWalletConnectStatus();

  const navigate = useNavigate({ from: "/" });
  const walletKit = useAtomValue(walletKitAtom);
  const jotaiStore = useStore();
  const recordBip122SessionAccounts = useSetAtom(
    recordBip122SessionAccountsAtom,
  );
  const removeBip122SessionAccounts = useSetAtom(
    removeBip122SessionAccountsAtom,
  );

  const queryClient = useQueryClient();

  const client = useAtomValue(walletAPIClientAtom);
  const walletInfo = useAtomValue(walletInfoAtom);
  const walletCapabilities = useAtomValue(walletCapabilitiesAtom);
  const addVerifyContext = useSetAtom(addVerifyContextAtom);
  const getPendingKeys = useCallback(
    () => [
      ...walletKit.engine.signClient.proposal.keys.map((id) =>
        getVerifyContextKey("proposal", id),
      ),
      ...walletKit.engine.signClient.auth.requests.keys.map((id) =>
        getVerifyContextKey("auth", id),
      ),
    ],
    [walletKit],
  );

  const accounts = useAccounts(client);

  const track = useCallback<TrackEvent>(
    (...args) => {
      void trackEvent(jotaiStore, walletKit, ...args);
    },
    [jotaiStore, walletKit],
  );
  // Topics of the sessions the dApp deleted, so their pending requests stop signing.
  const deletedTopicsRef = useRef(new Set<string>());
  const {
    startSessionRequestAnalytics,
    expireSessionRequestAnalytics,
    disconnectSessionRequestAnalytics,
  } = useSessionRequestAnalytics(walletKit, track);

  const proposalMetadataRef = useRef(
    new Map<number, { name: string; url: string }>(),
  );

  const onProposalExpire = useCallback(
    ({ id }: WalletKitTypes.ProposalExpire) => {
      const metadata = proposalMetadataRef.current.get(id);
      proposalMetadataRef.current.delete(id);
      track("session_proposal_expired", {
        proposal_id: id,
        dapp: metadata?.name,
        url: metadata?.url,
      });
      void queryClient.invalidateQueries({
        queryKey: pendingProposalsQueryKey,
      });
    },
    [queryClient, track],
  );

  const pendingProposalsQueryFn = usePendingProposalsQueryFn(walletKit);

  const onSessionProposal = useCallback(
    (proposal: WalletKitTypes.SessionProposal) => {
      const { name, url } = proposal.params.proposer.metadata;
      const pendingIds = walletKit.engine.signClient.proposal.keys;
      proposalMetadataRef.current.forEach((_, id) => {
        if (!pendingIds.includes(id)) {
          proposalMetadataRef.current.delete(id);
        }
      });
      proposalMetadataRef.current.set(proposal.id, { name, url });

      addVerifyContext({
        key: getVerifyContextKey("proposal", proposal.id),
        context: proposal.verifyContext,
        pendingKeys: getPendingKeys(),
      });

      void queryClient
        .invalidateQueries({
          queryKey: pendingProposalsQueryKey,
        })
        .then(() => {
          // Prefetching as we need the data in the next route to avoid redirecting to home
          return queryClient.prefetchQuery({
            queryKey: pendingProposalsQueryKey,
            queryFn: pendingProposalsQueryFn,
          });
        })
        .then(() => {
          return navigate({
            to: "/proposal/$id",
            params: { id: proposal.id.toString() },
            search: (search) => search,
          });
        });
    },
    [
      navigate,
      pendingProposalsQueryFn,
      queryClient,
      addVerifyContext,
      getPendingKeys,
      walletKit,
    ],
  );

  const setShowModal = useSetAtom(showBackToBrowserModalAtom);
  const redirectToDapp = useCallback(
    (topic: string) => {
      const session = walletKit.engine.signClient.session.get(topic);
      if (session) {
        const url = getSafeRedirectUrl(session.peer.metadata.redirect);
        if (url) {
          window.open(url);
        } else {
          setShowModal(true);
        }
      }
    },
    [setShowModal, walletKit.engine.signClient.session],
  );

  const setLoading = useSetAtom(loadingAtom);
  const onSessionRequest = useCallback(
    (requestEvent: SignClientTypes.EventArguments["session_request"]) => {
      const {
        topic,
        params: { request, chainId },
        id,
      } = requestEvent;

      // Ledger Wallet cancels the sign requests of this session if the dApp disconnects.
      const isSessionDeleted = () => deletedTopicsRef.current.has(topic);
      const requestClient = withSignatureRequestGroup(
        client,
        topic,
        isSessionDeleted,
      );
      let isCancelled = false;
      const { analyticsWalletKit, reportDisconnected } =
        startSessionRequestAnalytics({
          topic,
          id,
          chainId,
          method: request.method,
        });

      void (async () => {
        try {
          if (isWalletRequest(request)) {
            await handleWalletRequest(
              request,
              topic,
              id,
              chainId,
              accounts.data,
              requestClient,
              analyticsWalletKit,
              queryClient,
              walletInfo,
              walletCapabilities,
            );
          } else if (isEIP155Chain(chainId, request)) {
            await handleEIP155Request(
              request,
              topic,
              id,
              chainId,
              accounts.data,
              requestClient,
              analyticsWalletKit,
            );
          } else if (isBIP122Chain(chainId, request)) {
            const session = walletKit.engine.signClient.session.get(topic);
            const bip122ChainAddresses = (
              session?.namespaces.bip122?.accounts ?? []
            )
              .filter((a) => a.startsWith(chainId + ":"))
              .map((a) => a.slice(chainId.length + 1));
            const sessionAddress = bip122ChainAddresses[0];
            const storedByTopic = jotaiStore.get(bip122SessionAccountsAtom)[
              topic
            ];
            const storedAccountIdsByAddress = storedByTopic?.[chainId];
            const {
              approvedAccounts,
              approvedAccountByAddress,
              discoveredAccountIdsByAddress,
            } = await resolveApprovedBip122Accounts(
              accounts.data,
              chainId,
              bip122ChainAddresses,
              storedAccountIdsByAddress,
              requestClient,
            );

            if (Object.keys(discoveredAccountIdsByAddress).length > 0) {
              recordBip122SessionAccounts({
                topic,
                accountsByChain: {
                  ...storedByTopic,
                  [chainId]: {
                    ...storedAccountIdsByAddress,
                    ...discoveredAccountIdsByAddress,
                  },
                },
                activeTopics: walletKit.engine?.signClient?.session?.keys,
              });
            }

            await handleBIP122Request(request, topic, id, chainId, {
              accounts: approvedAccounts,
              approvedAccountByAddress,
              client: requestClient,
              walletkit: analyticsWalletKit,
              walletCapabilities,
              walletInfo,
              sessionAddress,
            });
          } else if (
            isRippleChain(chainId, request) &&
            isXRPLSupportEnabled(walletCapabilities)
          ) {
            await handleXrpRequest(
              request,
              topic,
              id,
              chainId,
              accounts.data,
              requestClient,
              analyticsWalletKit,
            );
          } else if (
            isSolanaChain(chainId, request) &&
            isSolanaSupportEnabled(walletInfo)
          ) {
            await handleSolanaRequest(
              request,
              topic,
              id,
              chainId,
              accounts.data,
              requestClient,
              analyticsWalletKit,
            );
          } else if (
            isTezosChain(chainId, request) &&
            isTezosSupportEnabled(walletCapabilities)
          ) {
            const session = walletKit.engine.signClient.session.get(topic);
            const sessionTezosAddresses = new Set(
              (session?.namespaces.tezos?.accounts ?? []).map(
                (account) => account.split(":")[2],
              ),
            );
            await handleTezosRequest(
              request,
              topic,
              id,
              chainId,
              accounts.data.filter((account) =>
                sessionTezosAddresses.has(account.address),
              ),
              requestClient,
              analyticsWalletKit,
            );
          } else if (
            isCosmosChain(chainId, request) &&
            isCosmosSupportEnabled(walletCapabilities)
          ) {
            const session = walletKit.engine.signClient.session.get(topic);
            const sessionCosmosAddresses = new Set(
              (session?.namespaces.cosmos?.accounts ?? []).map(
                (account) => account.split(":")[2],
              ),
            );
            await handleCosmosRequest(
              request,
              topic,
              id,
              chainId,
              accounts.data.filter((account) =>
                sessionCosmosAddresses.has(account.address),
              ),
              requestClient,
              analyticsWalletKit,
            );
          } else if (
            isSuiChain(chainId, request) &&
            isSuiSupportEnabled(walletInfo)
          ) {
            const session = walletKit.engine.signClient.session.get(topic);
            const sessionSuiAddresses = new Set(
              (session?.namespaces.sui?.accounts ?? []).map(
                (account) => account.split(":")[2],
              ),
            );
            await handleSuiRequest(
              request,
              topic,
              id,
              chainId,
              accounts.data.filter((account) =>
                sessionSuiAddresses.has(account.address),
              ),
              requestClient,
              analyticsWalletKit,
            );
          } else {
            console.error("Not Supported Chain");
            await rejectRequest(
              analyticsWalletKit,
              topic,
              id,
              Errors.unsupportedChains,
              5100,
            );
          }
        } catch (error) {
          // The dApp disconnected: there is nobody left to answer or to redirect to. A
          // signature completed just before (or despite) the cancellation fails on its reply.
          if (isSignatureRequestCancelledError(error) || isSessionDeleted()) {
            reportDisconnected();
            isCancelled = true;
            return;
          }

          if (error instanceof ZodError) {
            reportZodError({
              error,
              topic,
              request: { method: request.method },
              chainId,
              walletKit,
            });
          }

          const message =
            error instanceof ZodError
              ? t("error.zodRequestBlocked")
              : getErrorMessage(error);

          enqueueSnackbar(message, {
            errorType: "Session request error",
            variant: "errorNotification",
            anchorOrigin: {
              vertical: "top",
              horizontal: "right",
            },
          });

          await rejectRequest(
            analyticsWalletKit,
            topic,
            id,
            Errors.txDeclined,
            undefined,
            error,
          );
        }
      })().finally(() => {
        setLoading(false);
        if (!isCancelled && !isSessionDeleted()) redirectToDapp(topic);
        void queryClient.invalidateQueries({ queryKey: sessionsQueryKey });
      });
    },
    [
      walletCapabilities,
      walletInfo,
      accounts.data,
      client,
      walletKit,
      jotaiStore,
      recordBip122SessionAccounts,
      queryClient,
      t,
      setLoading,
      redirectToDapp,
      startSessionRequestAnalytics,
    ],
  );

  const onSessionDeleted = useCallback(
    ({ topic }: SignClientTypes.EventArguments["session_delete"]) => {
      deletedTopicsRef.current.add(topic);
      removeBip122SessionAccounts(topic);
      disconnectSessionRequestAnalytics(topic);
      // A sign request of the dApp may still wait for the user in Ledger Wallet. Once it is
      // cancelled, the queued request of another dApp can be handled.
      void cancelSignatureRequests(client, topic).finally(() =>
        resumeSessionRequestQueue(walletKit),
      );
      void queryClient.invalidateQueries({ queryKey: sessionsQueryKey });
    },
    [
      client,
      queryClient,
      walletKit,
      disconnectSessionRequestAnalytics,
      removeBip122SessionAccounts,
    ],
  );

  const onSessionRequestExpire = useCallback(
    ({ id }: WalletKitTypes.SessionRequestExpire) => {
      expireSessionRequestAnalytics(id);
    },
    [expireSessionRequestAnalytics],
  );

  const setOneClickAuthPayload = useSetAtom(oneClickAuthPayloadAtom);
  const onSessionAuthenticate = useCallback(
    (payload: OneClickAuthPayload) => {
      addVerifyContext({
        key: getVerifyContextKey("auth", payload.id),
        context: payload.verifyContext,
        pendingKeys: getPendingKeys(),
      });

      setOneClickAuthPayload(payload);
      void navigate({
        to: "/oneclickauth",
        search: (search) => search,
      });
    },
    [navigate, setOneClickAuthPayload, addVerifyContext, getPendingKeys],
  );

  useEffect(() => {
    walletKit.engine.signClient.proposal.getAll().forEach((proposal) => {
      const { name, url } = proposal.proposer.metadata;
      proposalMetadataRef.current.set(proposal.id, { name, url });
    });

    console.log("walletKit setup listeners");
    // sign
    walletKit.on("proposal_expire", onProposalExpire);
    walletKit.on("session_proposal", onSessionProposal);
    walletKit.on("session_request", onSessionRequest);
    walletKit.on("session_request_expire", onSessionRequestExpire);
    walletKit.on("session_delete", onSessionDeleted);
    walletKit.on("session_authenticate", onSessionAuthenticate);

    // auth
    // walletKit.on("auth_request", onAuthRequest);
    return () => {
      console.log("walletKit cleanup listeners");
      // sign
      walletKit.off("proposal_expire", onProposalExpire);
      walletKit.off("session_proposal", onSessionProposal);
      walletKit.off("session_request", onSessionRequest);
      walletKit.off("session_request_expire", onSessionRequestExpire);
      walletKit.off("session_delete", onSessionDeleted);
      walletKit.off("session_authenticate", onSessionAuthenticate);

      // auth
      // walletKit.off("auth_request", onAuthRequest);
    };
  }, [
    walletKit,
    onSessionProposal,
    onSessionRequest,
    onSessionRequestExpire,
    onSessionDeleted,
    onProposalExpire,
    onSessionAuthenticate,
  ]);
}
