"use client";

import { useEffect } from "react";
import { useRouter } from "next/navigation";
import dynamic from "next/dynamic";
import { Loading } from "@/components/ui/States";
import { Music, Film, Gamepad2 } from "lucide-react";
import { TabbedRoom } from "@/components/ui/TabbedRoom";
import { getSocket } from "@/lib/socket";

import SongsView from "../_views/SongsView";
import MoviesView from "../_views/MoviesView";

const GamesView = dynamic(() => import("../_views/GamesView"), { loading: () => <Loading label="Loading games" /> });

function Watchlist() {
  const router = useRouter();
  return <MoviesView onStartCinema={() => router.push("/cinema")} />;
}

const TABS = [
  { id: "playlist", label: "Playlist", icon: Music, view: SongsView },
  { id: "watchlist", label: "Watchlist", icon: Film, view: Watchlist },
  { id: "games", label: "Games", icon: Gamepad2, view: GamesView },
];

export default function LoungePage() {
  const router = useRouter();
  useEffect(() => {
    const socket = getSocket();
    if (!socket) return;

    const handleCinemaAlert = () => {
      router.push("/cinema");
    };

    socket.on("cinema_started_alert", handleCinemaAlert);
    return () => {
      socket.off("cinema_started_alert", handleCinemaAlert);
    };
  }, [router]);

  return <TabbedRoom title="Lounge" subtitle="Music, films and games." emoji="🎵" tabs={TABS} />;
}
