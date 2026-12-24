"use client";

import { useEffect, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import api from "@/lib/api";

interface Point {
  lat: number;
  lng: number;
}

interface LocationStatus {
  sharing: boolean;
  noPartner: boolean;
  partnerName: string | null;
  partnerSharing: boolean;
  partnerLocation: Point | null;
}

/** Who is sharing, and the partner's position if they are. Asks the browser for nothing. */
export function useLocationStatus() {
  return useQuery<LocationStatus>({
    queryKey: ["location"],
    queryFn: async () => (await api.get("/location/partner")).data,
    staleTime: 0,
    refetchInterval: 30000,
  });
}

const DENIED = "Sharing is on, but this device didn't give a location. Check the browser's location permission.";

/** One position, sent once. Call only after sharing has been switched on. */
export function sendLocation(onProblem: (message: string) => void) {
  if (!navigator.geolocation) return onProblem("This browser can't share a location.");
  navigator.geolocation.getCurrentPosition(
    ({ coords }) => {
      api
        .put("/location", { lat: coords.latitude, lng: coords.longitude })
        .catch(() => onProblem("Couldn't send your location. It will be sent when you next open Home."));
    },
    () => onProblem(DENIED)
  );
}

// Haversine formula, in km
function distanceKm(a: Point, b: Point) {
  const rad = Math.PI / 180;
  const h =
    Math.sin(((b.lat - a.lat) * rad) / 2) ** 2 +
    Math.cos(a.lat * rad) * Math.cos(b.lat * rad) * Math.sin(((b.lng - a.lng) * rad) / 2) ** 2;
  return 6371 * 2 * Math.atan2(Math.sqrt(h), Math.sqrt(1 - h));
}

/** Watches and sends this device's position, only while the person has sharing on. */
export function useDistance() {
  const queryClient = useQueryClient();
  const status = useLocationStatus();
  const [mine, setMine] = useState<Point | null>(null);
  const [denied, setDenied] = useState(false);
  const sharing = status.data?.sharing === true;

  useEffect(() => {
    if (!sharing || !navigator.geolocation) return;
    const watchId = navigator.geolocation.watchPosition(
      ({ coords }) => {
        const point = { lat: coords.latitude, lng: coords.longitude };
        setMine(point);
        setDenied(false);
        api
          .put("/location", point)
          .then((res) => {
            // Switched off somewhere else: stop watching.
            if (res.data.stored === false) queryClient.invalidateQueries({ queryKey: ["location"] });
          })
          .catch((err) => console.error("Failed to update location:", err));
      },
      () => setDenied(true),
      { enableHighAccuracy: true, timeout: 15000, maximumAge: 10000 }
    );
    return () => navigator.geolocation.clearWatch(watchId);
  }, [sharing, queryClient]);

  const theirs = status.data?.partnerLocation;
  return {
    ...status,
    denied,
    distance: sharing && mine && theirs ? distanceKm(mine, theirs) : null,
  };
}
