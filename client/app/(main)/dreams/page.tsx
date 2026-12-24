"use client";

import { Target, Timer, Map as MapIcon } from "lucide-react";
import { TabbedRoom } from "@/components/ui/TabbedRoom";

import DreamsView from "../_views/DreamsView";
import CountdownsView from "../_views/CountdownsView";
import MapView from "../_views/MapView";

const TABS = [
  { id: "dreams", label: "Bucket List", icon: Target, view: DreamsView },
  { id: "countdowns", label: "Countdowns", icon: Timer, view: CountdownsView },
  { id: "map", label: "Travel Map", icon: MapIcon, view: MapView },
];

export default function DreamsPage() {
  return (
    <TabbedRoom title="Dreams" subtitle="Looking forward, together." emoji="🌙" tabs={TABS} />
  );
}
