import { create } from "zustand";

export type Outgoing = { clientId: string; text: string; createdAt: string; failed: boolean };

interface ChatState {
  /** What is typed but not sent, kept while moving between tabs. */
  draft: string;
  /** Messages the server has not taken yet. */
  outbox: Outgoing[];
}

export const useChatStore = create<ChatState>(() => ({ draft: "", outbox: [] }));
