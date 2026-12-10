import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "react-toastify";
import api, { apiErrorMessage } from "@/lib/api";
import { useSession } from "@/features/auth/session";

export function useAccountQuery(name, path, select, enabled = true, options = {}) {
  const { data: user } = useSession();
  return useQuery({
    queryKey: ["private", user?._id, name, path],
    queryFn: async ({ signal }) => (await api.get(path, { signal })).data,
    select,
    ...options,
    enabled: Boolean(user && enabled),
  });
}

export function useAccountMutation(request, { auctions = false, scopes = [], silent = false } = {}) {
  const client = useQueryClient();
  const { data: user } = useSession();
  return useMutation({
    mutationFn: request,
    onSuccess: ({ data }) => {
      if (!silent && data.message) toast.success(data.message);
      return client.invalidateQueries({
        predicate: ({ queryKey }) => (queryKey[0] === "private" && queryKey[1] === user?._id && scopes.includes(queryKey[2]))
          || (auctions && ["discovery", "lot", "snapshot"].includes(queryKey[0])),
      });
    },
    onError: (error) => { if (!silent) toast.error(apiErrorMessage(error)); },
  });
}

export const itemList = (data) => data.items;
