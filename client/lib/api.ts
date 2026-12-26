import axios, { type InternalAxiosRequestConfig } from "axios";
import { apiUrl, findServer } from "@/lib/backend";
import { accountOf, endSession } from "@/lib/session";

const api = axios.create({
  headers: {
    "Content-Type": "application/json",
  },
});

// Attach auth token to every request
api.interceptors.request.use((config) => {
  config.baseURL = apiUrl();
  if (typeof window !== "undefined") {
    const token = localStorage.getItem("home-token");
    if (token) {
      config.headers.Authorization = `Bearer ${token}`;
    }
  }
  return config;
});

// When a server doesn't answer, look for one that does and ask it again. Only reads and sign-in are sent
// twice: anything else may have been saved before the connection dropped, so the person decides.
type SentConfig = InternalAxiosRequestConfig & { resent?: boolean };
api.interceptors.response.use(undefined, async (error) => {
  const config: SentConfig | undefined = error.config;
  const unanswered = error.response ? [502, 503, 504].includes(error.response.status) : !axios.isCancel(error);
  if (!config || !unanswered || config.resent) return Promise.reject(error);
  const search = findServer();
  // Drawing from the jar is a GET that takes a note out, so it is never sent twice.
  const safe = (config.method === "get" && config.url !== "/memory-jar/draw") || config.url === "/auth/login";
  if (!safe || !(await search) || config.signal?.aborted) return Promise.reject(error);
  return api.request({ ...config, resent: true } as SentConfig);
});

// Handle 401 responses (expired/invalid token)
api.interceptors.response.use(
  (response) => {
    // An answer that arrives after someone else signed in here belongs to nobody, and is not kept.
    const sent = response.config.headers?.Authorization;
    if (sent && !response.config.url?.includes("/auth/") && typeof window !== "undefined"
      && accountOf(String(sent).slice(7)) !== accountOf(localStorage.getItem("home-token"))) {
      return Promise.reject(new axios.CanceledError());
    }
    return response;
  },
  (error) => {
    const isAuthRoute = error.config?.url?.includes("/auth/");
    if (error.response?.status === 401 && !isAuthRoute && typeof window !== "undefined") {
      // A request sent just before the token was replaced says nothing about the new one.
      const token = localStorage.getItem("home-token");
      const sent = error.config?.headers?.Authorization;
      if (token && sent && sent !== `Bearer ${token}`) return Promise.reject(error);
      endSession();
      window.location.href = "/login";
    }
    return Promise.reject(error);
  }
);

export default api;
