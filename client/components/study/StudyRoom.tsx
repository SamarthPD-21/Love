"use client";

import dynamic from "next/dynamic";
import { Loading } from "@/components/ui/States";
import { TabbedRoom } from "@/components/ui/TabbedRoom";
import { TodayView } from "./TodayView";

// The other tabs are fetched when first opened.
const loading = () => <Loading label="Loading" />;
const WeekView = dynamic(() => import("./WeekView").then((m) => m.WeekView), { loading });
const GoalsView = dynamic(() => import("./GoalsView").then((m) => m.GoalsView), { loading });
const PracticeView = dynamic(() => import("./PracticeView").then((m) => m.PracticeView), { loading });

const TABS = [
  { id: "today", label: "Today", view: TodayView },
  { id: "week", label: "Week", view: WeekView },
  { id: "goals", label: "Goals", view: GoalsView },
  { id: "practice", label: "Practice", view: PracticeView },
];

export function StudyRoom() {
  return <TabbedRoom title="Study" subtitle="Side by side, one task at a time." tabs={TABS} quiet />;
}
