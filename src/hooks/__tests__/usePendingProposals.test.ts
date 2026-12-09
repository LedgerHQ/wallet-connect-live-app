import { renderHook, waitFor } from "@/tests/test.utils";
import { createHookWrapper } from "@/tests/hook-test.utils";
import type { IWalletKit } from "@reown/walletkit";
import { ProposalTypes } from "@walletconnect/types";
import { createStore } from "jotai";
import { describe, expect, it, vi } from "vitest";
import sessionProposal from "@/data/mocks/sessionProposal.example.json";
import usePendingProposals from "../usePendingProposals";

const buildWalletKit = (proposals: unknown[]) =>
  ({
    engine: {
      signClient: {
        proposal: { getAll: vi.fn(() => proposals) },
      },
    },
  }) as unknown as IWalletKit;

const renderPendingProposals = (proposals: unknown[]) =>
  renderHook(() => usePendingProposals(buildWalletKit(proposals)), {
    wrapper: createHookWrapper(createStore()),
  });

describe("usePendingProposals", () => {
  it("defaults optionalNamespaces to an empty object when the dApp omits it", async () => {
    const { optionalNamespaces: _omitted, ...withoutOptional } =
      sessionProposal;
    const requiredNamespaces = {
      eip155: {
        methods: ["personal_sign"],
        chains: ["eip155:1"],
        events: ["accountsChanged"],
      },
    };

    const { result } = renderPendingProposals([
      { ...withoutOptional, requiredNamespaces },
    ]);

    await waitFor(() => expect(result.current.data).toHaveLength(1));
    expect(result.current.data[0].optionalNamespaces).toEqual({});
    expect(result.current.data[0].requiredNamespaces).toEqual(
      requiredNamespaces,
    );
  });

  it("defaults requiredNamespaces to an empty object when the dApp omits it", async () => {
    const { requiredNamespaces: _omitted, ...withoutRequired } =
      sessionProposal;
    const optionalNamespaces = {
      eip155: {
        methods: ["personal_sign"],
        chains: ["eip155:1"],
        events: ["accountsChanged"],
      },
    };

    const { result } = renderPendingProposals([
      { ...withoutRequired, optionalNamespaces },
    ]);

    await waitFor(() => expect(result.current.data).toHaveLength(1));
    expect(result.current.data[0].requiredNamespaces).toEqual({});
    expect(result.current.data[0].optionalNamespaces).toEqual(
      optionalNamespaces,
    );
  });

  it("keeps a complete proposal unchanged", async () => {
    const proposal = sessionProposal as unknown as ProposalTypes.Struct;

    const { result } = renderPendingProposals([proposal]);

    await waitFor(() => expect(result.current.data).toHaveLength(1));
    expect(result.current.data[0]).toEqual(proposal);
  });
});
