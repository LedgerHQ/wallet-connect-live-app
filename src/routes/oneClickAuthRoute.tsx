import { Navigate, createRoute } from "@tanstack/react-router";
import SessionProposal from "@/components/screens/SessionProposal";
import { rootRoute } from "@/routes/root";
import { useAtomValue } from "jotai";
import { oneClickAuthPayloadAtom } from "@/store/walletKit.store";
import { convertPayloadToFakeProposal } from "@/utils/oneClickAuth";
import { useMemo } from "react";

export const oneClickAuthRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: "/oneclickauth",
  component: function Proposal() {
    const oneClickAuthPayload = useAtomValue(oneClickAuthPayloadAtom);
    const proposal = useMemo(
      () => convertPayloadToFakeProposal(oneClickAuthPayload),
      [oneClickAuthPayload],
    );

    if (!proposal) {
      return (
        <Navigate from="/oneclickauth" to="/" search={(search) => search} />
      );
    }

    return (
      <SessionProposal
        proposal={proposal}
        oneClickAuthPayload={oneClickAuthPayload}
      />
    );
  },
});
