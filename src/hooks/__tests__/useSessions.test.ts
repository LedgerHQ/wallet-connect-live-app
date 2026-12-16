import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, renderHook, waitFor } from "@testing-library/react";
import type { IWalletKit } from "@reown/walletkit";
import { createElement, type ReactNode } from "react";
import { describe, expect, it } from "vitest";
import useSessions, { queryKey, useSessionsCount } from "../useSessions";

function setup(getAll: () => unknown[]) {
  const walletKit = {
    engine: { signClient: { session: { getAll } } },
  } as unknown as IWalletKit;
  const queryClient = new QueryClient({
    defaultOptions: { queries: { staleTime: Infinity } },
  });
  const wrapper = ({ children }: { children: ReactNode }) =>
    createElement(QueryClientProvider, { client: queryClient }, children);
  return { walletKit, queryClient, wrapper };
}

describe("useSessions", () => {
  it("returns the sessions of the wallet kit", async () => {
    const { walletKit, wrapper } = setup(() => [{ topic: "a" }]);

    const { result } = renderHook(() => useSessions(walletKit), { wrapper });

    await waitFor(() => expect(result.current.data).toEqual([{ topic: "a" }]));
  });
});

describe("useSessionsCount", () => {
  it("returns the sessions count immediately without suspending", () => {
    const { walletKit, wrapper } = setup(() => [{}, {}]);

    const { result } = renderHook(() => useSessionsCount(walletKit), {
      wrapper,
    });

    expect(result.current).toBe(2);
  });

  it("updates when the sessions query is updated", async () => {
    const { walletKit, queryClient, wrapper } = setup(() => [{}]);
    const { result } = renderHook(() => useSessionsCount(walletKit), {
      wrapper,
    });
    expect(result.current).toBe(1);

    act(() => {
      queryClient.setQueryData(queryKey, [{}, {}, {}]);
    });

    await waitFor(() => expect(result.current).toBe(3));
  });
});
