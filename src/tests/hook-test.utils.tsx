import {
  QueryClient,
  QueryClientProvider,
  type QueryObserverOptions,
} from "@tanstack/react-query";
import { Provider, createStore } from "jotai";
import { Suspense, type ReactNode } from "react";

export type TestStore = ReturnType<typeof createStore>;

export function createHookWrapper(
  store: TestStore,
  queryDefaults: Partial<QueryObserverOptions> = {},
) {
  const queryClient = new QueryClient({
    defaultOptions: {
      queries: { retry: false, ...queryDefaults },
    },
  });

  return function Wrapper({ children }: { children: ReactNode }) {
    return (
      <QueryClientProvider client={queryClient}>
        <Provider store={store}>
          <Suspense fallback={null}>{children}</Suspense>
        </Provider>
      </QueryClientProvider>
    );
  };
}
