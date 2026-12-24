"use client";

import { TabbedRoom } from "@/components/ui/TabbedRoom";
import { useStudyLive } from "@/lib/study";
import { GoalsView } from "./GoalsView";
import { PracticeView } from "./PracticeView";
import { TodayView } from "./TodayView";
import { WeekView } from "./WeekView";

const TABS = [
  { id: "today", label: "Today", view: TodayView },
  { id: "week", label: "Week", view: WeekView },
  { id: "goals", label: "Goals", view: GoalsView },
  { id: "practice", label: "Practice", view: PracticeView },
];

export function StudyRoom() {
  useStudyLive();
  return <TabbedRoom title="Study" subtitle="Side by side, one task at a time." tabs={TABS} quiet />;
}
