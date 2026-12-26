"use client";

import { Suspense, useRef, type ComponentType } from "react";
import { usePathname, useSearchParams } from "next/navigation";
import { RoomHeader } from "./RoomHeader";
import { SegmentedControl, type SegmentItem } from "./SegmentedControl";
import { Loading } from "./States";
import { warm } from "@/lib/rooms";

interface TabbedRoomProps {
  title: string;
  subtitle: string;
  emoji?: string;
  tabs: (SegmentItem & { view: ComponentType })[];
  quiet?: boolean;
}

/** A room with tabs. The address is the only record of which tab is open. */
function Room({ title, subtitle, emoji, tabs, quiet }: TabbedRoomProps) {
  const panel = useRef<HTMLDivElement>(null);
  const pathname = usePathname();
  const asked = useSearchParams().get("tab");
  const tab = tabs.find((t) => t.id === asked) ?? tabs[0];
  const View = tab.view;

  return (
    <div className="space-y-4">
      <RoomHeader title={title} subtitle={subtitle} emoji={emoji} />
      <SegmentedControl
        items={tabs}
        activeId={tab.id}
        onIntent={(id) => warm(id === tabs[0].id ? pathname : `${pathname}?tab=${id}`)}
        quiet={quiet}
        // Changes the address at once; Next keeps useSearchParams in step, back included.
        onChange={(id) => {
          if (id === tab.id) return;
          if (panel.current?.querySelector("[data-pending]") && !confirm("Discard pending changes and switch tabs?")) return;
          window.history.pushState(null, "", id === tabs[0].id ? pathname : `${pathname}?tab=${id}`);
        }}
      />
      <div ref={panel} key={tab.id} className="panel-enter relative">
        <View />
      </div>
    </div>
  );
}

export function TabbedRoom(props: TabbedRoomProps) {
  return (
    <Suspense fallback={<Loading label={`Loading ${props.title}`} />}>
      <Room {...props} />
    </Suspense>
  );
}
