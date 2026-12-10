import axios from "axios";

const baseURL = (import.meta.env.VITE_API_BASE_URL || "/api/v1").replace(/\/+$/, "");

const api = axios.create({
  baseURL,
  withCredentials: true,
  timeout: 15000,
});

api.interceptors.request.use((request) => {
  if (!["get", "head", "options"].includes(request.method)) {
    request.headers.set("X-StarkBid-CSRF", "1");
  }
  return request;
});

export function apiErrorMessage(error, fallback = "StarkBid could not complete the request. Please try again.") {
  const message = error?.response?.data?.message;
  return typeof message === "string" && message.trim()
    ? message : fallback;
}

export const apiStatus = (error) => error?.response?.status;

export function proofMediaUrl(id) {
  return `${baseURL}/superadmin/paymentproof/${encodeURIComponent(id)}/media`;
}

export default api;
