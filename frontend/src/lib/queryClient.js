import { QueryClient } from "@tanstack/react-query";
import { apiStatus } from "./api";

export function makeQueryClient() {
  return new QueryClient({ defaultOptions: {
    queries: { staleTime: 20000, retry: (attempt, error) => !apiStatus(error) && attempt < 1 },
    mutations: { retry: false },
  } });
}
