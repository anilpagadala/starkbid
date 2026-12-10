import api, { apiStatus } from "@/lib/api";

export const discoveryOptions = (filters) => ({
  queryKey: ["discovery", filters],
  queryFn: async ({ signal }) => (await api.get("/auctionitem/discovery", { params: filters, signal })).data,
});
export const lotOptions = (id) => ({
  queryKey: ["lot", id],
  queryFn: async ({ signal }) => (await api.get(`/auctionitem/public/${id}`, { signal })).data.auctionItem,
});
export const snapshotOptions = (id) => ({
  queryKey: ["snapshot", id],
  queryFn: async ({ signal }) => (await api.get(`/auctionitem/public/${id}/snapshot`, { signal })).data.auction,
  retry: (count, error) => apiStatus(error) !== 404 && count === 0,
});
export const activityOptions = (id, user, page) => ({
  queryKey: ["private", user?._id, "bid-history", id, page],
  queryFn: async ({ signal }) => (await api.get(`/auctionitem/auction/${id}/bids`, { params: { page, limit: 10 }, signal })).data,
  enabled: Boolean(user),
});
export const leaderboardOptions = {
  queryKey: ["leaderboard"],
  queryFn: async ({ signal }) => (await api.get("/user/leaderboard", { signal })).data.leaderboard,
};
