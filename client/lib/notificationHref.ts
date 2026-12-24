import type { AppNotification } from "@/types";

/* ── Deep-link maps (shared by the bell and Home's recent activity) ── */

const TYPE_HREF: Record<string, string> = {
  letter_created:    "/letters",
  letter_deleted:    "/letters",
  letter_unlocked:   "/letters",
  memory_created:    "/scrapbook",
  memory_deleted:    "/scrapbook",
  memory_commented:  "/scrapbook",
  voice_created:     "/letters?tab=voice-notes",
  jar_note_created:  "/scrapbook?tab=jar",
  hug_sent:          "/comfort",
  cheer_received:    "/comfort?tab=chat",
  countdown_created: "/dreams?tab=countdowns",
  gratitude_added:   "/comfort?tab=gratitude",
  milestone_added:   "/scrapbook?tab=milestones",
  song_added:        "/lounge",
  map_pin_added:     "/dreams?tab=map",
  profile_updated:   "/profile",
};

const ENTITY_HREF: Record<string, string> = {
  Letter:       "/letters",
  Memory:       "/scrapbook",
  VoiceNote:    "/letters?tab=voice-notes",
  MemoryJarNote: "/scrapbook?tab=jar",
  Relationship: "/profile",
  Countdown:    "/dreams?tab=countdowns",
  Milestone:    "/scrapbook?tab=milestones",
  Gratitude:    "/comfort?tab=gratitude",
  Chat:         "/comfort?tab=chat",
  Song:         "/lounge",
  MapPin:       "/dreams?tab=map",
  User:         "/comfort",
};

export function getNotificationHref(notif: AppNotification): string {
  const typeBase = TYPE_HREF[notif.type];
  if (typeBase) {
    if (notif.entityId) {
      if (notif.entityType === "Letter") return `/letters/${notif.entityId}`;
      if (notif.entityType === "Memory") return `/scrapbook/${notif.entityId}`;
    }
    return typeBase;
  }
  if (notif.entityType && ENTITY_HREF[notif.entityType]) {
    const base = ENTITY_HREF[notif.entityType];
    if (notif.entityId) {
      if (notif.entityType === "Letter") return `/letters/${notif.entityId}`;
      if (notif.entityType === "Memory") return `/scrapbook/${notif.entityId}`;
    }
    return base;
  }
  return "/";
}
