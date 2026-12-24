"use client";

import { HandHeart, Flower2, BookOpen, MessageCircle } from "lucide-react";
import { AmbientHearts } from "@/components/animations/AmbientHearts";
import { TabbedRoom } from "@/components/ui/TabbedRoom";
import { useUnreadMessages } from "@/lib/chat";

import ChatView from "../_views/ChatView";
import ComfortView from "../_views/ComfortView";
import GratitudeView from "../_views/GratitudeView";
import JournalView from "../_views/JournalView";

const TABS = [
  { id: "hugs", label: "Comfort", icon: HandHeart, view: ComfortView },
  { id: "chat", label: "Chat", icon: MessageCircle, view: ChatView },
  { id: "gratitude", label: "Gratitude", icon: Flower2, view: GratitudeView },
  { id: "journal", label: "Journal", icon: BookOpen, view: JournalView },
];

export default function ComfortPage() {
  const unread = useUnreadMessages();
  const tabs = TABS.map((tab) => (tab.id === "chat" ? { ...tab, count: unread } : tab));
  return (
    <>
      <AmbientHearts />
      <TabbedRoom title="Comfort" subtitle="A place for feelings, thoughts and hugs." emoji="🫂" tabs={tabs} />
    </>
  );
}
