"use client";

import { Camera, Archive, Globe } from "lucide-react";
import { TabbedRoom } from "@/components/ui/TabbedRoom";

import MemoriesView from "../_views/MemoriesView";
import MemoryJarView from "../_views/MemoryJarView";
import TimelineView from "../_views/TimelineView";

const TABS = [
  { id: "photos", label: "Photos", icon: Camera, view: MemoriesView },
  { id: "jar", label: "Memory Jar", icon: Archive, view: MemoryJarView },
  { id: "milestones", label: "Milestones", icon: Globe, view: TimelineView },
];

export default function ScrapbookPage() {
  return (
    <TabbedRoom title="Scrapbook" subtitle="Our favourite moments." emoji="📸" tabs={TABS} />
  );
}
