import { queryClient } from "@/lib/queryClient";
import { dropWaiting } from "@/lib/saveLater";
import { disconnectSocket } from "@/lib/socket";
import { useAudioPlayerStore } from "@/stores/useAudioPlayerStore";
import { useCelebrationStore } from "@/stores/useCelebrationStore";
import { useChatStore } from "@/stores/useChatStore";
import { useToastStore } from "@/stores/useToastStore";

/** The id of the account a token was issued to. */
export function accountOf(token: string | null): string | null {
  if (!token) return null;
  try {
    const payload = token.split(".")[1].replace(/-/g, "+").replace(/_/g, "/");
    const id: unknown = JSON.parse(atob(payload)).userId;
    return typeof id === "string" ? id : null;
  } catch {
    return null;
  }
}

/** What was filtered when a memory was opened, so coming back shows the same grid. */
export const keptFilters = { album: null as string | null, search: "", favorites: false };

/** Drops everything this tab holds for the account that was signed in. */
export function dropAccountState(): void {
  disconnectSocket();
  dropWaiting();
  Object.assign(keptFilters, { album: null, search: "", favorites: false });
  queryClient.clear();
  const player = useAudioPlayerStore.getState();
  player.stopSong();
  player.setPlayerInstance(null);
  useToastStore.setState({ toasts: [] });
  useCelebrationStore.setState({ bursts: [] });
  useChatStore.setState({ draft: "", outbox: [] });
}

/** Signs this browser out. */
export function endSession(): void {
  localStorage.removeItem("home-token");
  localStorage.removeItem("home-user");
  dropAccountState();
}
