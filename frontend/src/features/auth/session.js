import { useEffect, useRef } from "react";
import { useDispatch } from "react-redux";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import api, { apiStatus } from "@/lib/api";
import { setSessionExpired, setSignedOut } from "@/store/ui";

const key = ["session"];
const confirmedUser = ({ user, sessionExpiresAt }) => user && { ...user, sessionExpiresAt };
const privateQueries = (query) => query.queryKey[0] === "private";

export function useSession() {
  const client = useQueryClient();
  const dispatch = useDispatch();
  return useQuery({
    queryKey: key,
    async queryFn({ signal }) {
      try {
        return confirmedUser((await api.get("/user/me", { signal })).data);
      } catch (error) {
        if (apiStatus(error) === 401) {
          if (client.getQueryData(key)) dispatch(setSessionExpired(true));
          return null;
        }
        throw error;
      }
    },
    staleTime: 30000,
    retry: false,
  });
}

async function clearPrivate(queryClient) {
  await queryClient.cancelQueries({ predicate: privateQueries });
  queryClient.removeQueries({ predicate: privateQueries });
}

export function useSessionRuntime() {
  const client = useQueryClient();
  const dispatch = useDispatch();
  const session = useSession();
  const actor = useRef(undefined);
  useEffect(() => {
    const expiresAt = Date.parse(session.data?.sessionExpiresAt);
    const delay = expiresAt - Date.now();
    if (!Number.isFinite(delay) || delay < 0) return;
    const timer = setTimeout(() => { void client.invalidateQueries({ queryKey: key, exact: true }); }, delay + 100);
    return () => clearTimeout(timer);
  }, [client, session.data?.sessionExpiresAt]);
  useEffect(() => {
    if (!session.isSuccess) return;
    const next = session.data?._id ?? null;
    if (actor.current !== undefined && actor.current !== next) {
      const former = actor.current;
      void client.cancelQueries({ predicate: (query) => privateQueries(query) && query.queryKey[1] === former }).then(() =>
        client.removeQueries({ predicate: (query) => privateQueries(query) && query.queryKey[1] === former }));
    }
    actor.current = next;
  }, [client, dispatch, session.data, session.isSuccess]);
  useEffect(() => {
    const tagging = api.interceptors.request.use((request) => {
      request.sessionActor = client.getQueryData(key)?._id;
      return request;
    });
    const interceptor = api.interceptors.response.use(undefined, (error) => {
      const url = error.config?.url;
      if (apiStatus(error) === 401 && error.config?.sessionActor && client.getQueryData(key)?._id === error.config.sessionActor
        && !["/user/me", "/user/login", "/user/register", "/user/logout"].includes(url)) {
        dispatch(setSessionExpired(true));
        client.setQueryData(key, null);
      }
      return Promise.reject(error);
    });
    return () => {
      api.interceptors.request.eject(tagging);
      api.interceptors.response.eject(interceptor);
    };
  }, [client, dispatch]);
}

export function useSessionAction(action) {
  const client = useQueryClient();
  const dispatch = useDispatch();
  return useMutation({
    async mutationFn(input) {
      try {
        const { data } = await api.post(`/user/${action}`, input);
        return action === "logout" ? null : confirmedUser(data);
      } catch (error) {
        if (action === "logout" && apiStatus(error) === 401) return null;
        throw error;
      }
    },
    async onSuccess(user) {
      await client.cancelQueries({ queryKey: key, exact: true });
      await clearPrivate(client);
      dispatch(setSessionExpired(false));
      dispatch(setSignedOut(action === "logout"));
      client.setQueryData(key, user);
    },
  });
}

export function returnPath(state, fallback = "/") {
  const path = state?.returnTo;
  return typeof path === "string" && path.startsWith("/") && !path.startsWith("//") && !path.includes("\\") ? path : fallback;
}

export function roleHome(user) {
  return { Bidder: "/buyer", Auctioneer: "/seller", "Super Admin": "/dashboard" }[user.role] || "/";
}

export function useAccountAction(method, url, sessionChange = false) {
  const client = useQueryClient();
  const dispatch = useDispatch();
  const { data: owner } = useSession();
  return useMutation({
    mutationFn: async (body) => (await api.request({ method, url, data: body })).data,
    async onSuccess(data) {
      if (!owner || client.getQueryData(key)?._id !== owner._id) return;
      if (sessionChange === "end") {
        await client.cancelQueries({ queryKey: key, exact: true });
        await clearPrivate(client);
        dispatch(setSessionExpired(false));
        client.setQueryData(key, null);
      } else if (data.user) {
        await client.cancelQueries({ queryKey: key, exact: true });
        if (sessionChange) await clearPrivate(client);
        client.setQueryData(key, { ...data.user, sessionExpiresAt: data.sessionExpiresAt ?? owner.sessionExpiresAt });
      }
    },
  });
}
