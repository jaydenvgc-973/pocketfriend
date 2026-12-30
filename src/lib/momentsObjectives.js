import { CHALLENGES } from "@/lib/challenges";

/**
 * momentsObjectives.js — WHAT MOMENTS MEASURES.
 *
 * The single frontend list of every objective in the five Moments sections: Progress Goals,
 * Daily Moves, Weekly Arcs and Playstyles. Achievements keep their own registry
 * (lib/achievements.js); the objectives added for DigiSideLife's other features appear in
 * both, so earning one shows up as a completed goal and as an achievement.
 *
 * The page no longer measures anything itself. Progress is written by the progress engine
 * (backend syncMomentsProgress) from the activity that actually happened, and this list only
 * supplies each objective's identity, wording and requirement, so the page can render what
 * has genuinely been achieved — whether or not it was open when it happened.
 *
 * Every id here has a matching entry in the engine. Changing a target in one place requires
 * the same change in the other.
 */

/** Progress Goals — standing goals, measured across the account's whole history. */
export const GOAL_CATEGORIES = [
  {
    key: "connection",
    label: "Connection",
    emoji: "🤝",
    goals: [
      { emoji: "❤️", label: "Receive 2 ❤️ reactions", key: "heart_reactions", target: 2 },
      { emoji: "💬", label: "Have 2 active conversations", key: "active_convos", target: 2 },
      { emoji: "🔁", label: "Chat on 3 different days", key: "days_active", target: 3 },
      { emoji: "📸", label: "Receive a photo from a character", key: "photos_received", target: 1 },
      { emoji: "🌟", label: "Start a convo with 3 different characters", key: "unique_chars_chatted", target: 3 },
    ],
  },
  {
    key: "social",
    label: "Social",
    emoji: "🎉",
    goals: [
      { emoji: "😂", label: "Make someone laugh (get 😂 reaction)", key: "laugh_reactions", target: 1 },
      { emoji: "💬", label: "Hold a long meaningful conversation (10+ messages)", key: "long_convo", target: 1 },
      { emoji: "👥", label: "Be active in 2+ conversations same day", key: "multi_convo_day", target: 1 },
      { emoji: "📩", label: "Respond to a character within 2 minutes", key: "fast_reply", target: 1 },
    ],
  },
  {
    key: "emotional",
    label: "Emotional",
    emoji: "❤️",
    goals: [
      { emoji: "💙", label: "Receive a 💙 or 🫶 reaction", key: "care_reactions", target: 1 },
      { emoji: "🌱", label: "Have a character share something personal", key: "personal_share", target: 1 },
      { emoji: "✨", label: "Receive 5 positive reactions total", key: "positive_reactions_5", target: 5 },
      { emoji: "🔓", label: "Unlock something new about a character", key: "character_photos_detailed", target: 1 },
    ],
  },
  {
    key: "life",
    label: "Life",
    emoji: "🌱",
    goals: [
      { emoji: "📍", label: "Visit 2+ different characters in a week", key: "characters_2_week", target: 2 },
      { emoji: "🎯", label: "Engage with 4+ characters total", key: "unique_chars_4", target: 4 },
      { emoji: "🔄", label: "Have a back-and-forth exchange (5+ turns)", key: "back_forth", target: 1 },
      { emoji: "📅", label: "Chat 5 different days", key: "days_active_5", target: 5 },
    ],
  },
  {
    key: "explore",
    label: "Explore",
    emoji: "🧭",
    goals: [
      { emoji: "📖", label: "Create a Story Event", key: "story_event_completed", target: 1 },
      { emoji: "⚖️", label: "Start a court case", key: "court_case_started", target: 1 },
      { emoji: "🏛️", label: "Attend court", key: "court_attended", target: 1 },
      { emoji: "💼", label: "Go to work with a character", key: "work_with_character", target: 1 },
      { emoji: "📦", label: "Move in", key: "moved_in", target: 1 },
      { emoji: "💋", label: "Experience a first kiss", key: "first_kiss", target: 1 },
      { emoji: "📻", label: "Listen to Digi Radio", key: "radio_song_completed", target: 1 },
      { emoji: "📺", label: "Watch Digi TV", key: "tv_watched", target: 2 },
      { emoji: "✈️", label: "Take a plane ride", key: "plane_ride", target: 1 },
      { emoji: "🚌", label: "Ride the bus", key: "bus_ride", target: 1 },
      { emoji: "🎪", label: "Attend a community event", key: "community_event_attended", target: 1 },
      { emoji: "🎮", label: "Play a game from the app drawer", key: "app_game_played", target: 1 },
    ],
  },
];

/** Daily Moves — measured within the Eastern day they happened in. */
export const DAILY_MOVES = Object.values(CHALLENGES).filter((c) => c.type === "daily");

/** Weekly Arcs — measured within the Eastern week they happened in. */
export const WEEKLY_ARCS = Object.values(CHALLENGES).filter((c) => c.type === "weekly");

/** Playstyles — standing play patterns, not limited to a period. */
export const PLAYSTYLE_MOVES = Object.values(CHALLENGES).filter((c) => c.type === "playstyle");

export const GOALS_FLAT = GOAL_CATEGORIES.flatMap((c) => c.goals);

/**
 * Every objective's requirement, by id — what the page expects and what the engine must
 * measure. The page shows an objective only from its own definition here, so a target can
 * never drift between what is displayed and what is recognized.
 */
export const OBJECTIVE_TARGETS = {
  ...Object.fromEntries(GOALS_FLAT.map((g) => [g.key, g.target])),
  ...Object.fromEntries(Object.values(CHALLENGES).map((c) => [c.id, c.target])),
};

export function objectivesForSection(section) {
  if (section === "goal") return GOALS_FLAT;
  if (section === "daily") return DAILY_MOVES;
  if (section === "weekly") return WEEKLY_ARCS;
  if (section === "playstyle") return PLAYSTYLE_MOVES;
  return [];
}