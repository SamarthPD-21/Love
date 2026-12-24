"use client";

import { ScrollText, Mail, Mic } from "lucide-react";
import { TabbedRoom } from "@/components/ui/TabbedRoom";

import LettersView from "../_views/LettersView";
import OpenWhenView from "../_views/OpenWhenView";
import VoiceNotesView from "../_views/VoiceNotesView";

const TABS = [
  { id: "letters", label: "Letters", icon: ScrollText, view: LettersView },
  { id: "open-when", label: "Open When", icon: Mail, view: OpenWhenView },
  { id: "voice-notes", label: "Voice Notes", icon: Mic, view: VoiceNotesView },
];

export default function LettersPage() {
  return (
    <TabbedRoom title="Letters" subtitle="Things to tell each other." emoji="💌" tabs={TABS} />
  );
}
