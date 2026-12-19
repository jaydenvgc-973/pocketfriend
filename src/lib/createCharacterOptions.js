/**
 * The option definitions and draft shape used by Create a Character.
 *
 * These are the page's own selections, extracted unchanged so the creation screen holds the
 * flow rather than every list it offers. Nothing here decides behavior: the page still reads
 * exactly the same values, and every control still sets exactly the same field.
 */

export const ETHNICITIES = ["Black / African American", "Latino / Hispanic", "White / Caucasian", "Asian", "Middle Eastern", "Mixed / Multiracial", "Other"];
export const GENDERS = ["Male", "Female", "Non-binary"];
export const AGES = ["Early 20s", "Mid 20s", "Late 20s", "Early 30s", "Mid 30s", "Late 30s", "40s+"];
// "Choose Later" is an explicit deferral: no home location is established and the
// character is never treated as homeless because of it.
export const LIVING = ["Choose Later", "Lives alone", "Lives with roommates", "Lives with partner", "Lives with family", "Between places"];
// Random creation starts someone from scratch, so it only picks a real living situation.
export const RANDOM_LIVING = LIVING.filter(l => l !== "Choose Later");
export const VIBES = ["Laid back", "Intense", "Sarcastic", "Warm", "Blunt", "Mysterious", "Chaotic", "Grounded"];

export const ARCHETYPES = [
  { label: "The Protector", desc: "Puts others first. Loyal to a fault." },
  { label: "The Rebel", desc: "Questions everything. Lives on their own terms." },
  { label: "The Caretaker", desc: "Nurturing, empathetic, always there for people." },
  { label: "The Achiever", desc: "Driven, focused, always leveling up." },
  { label: "The Seeker", desc: "Restless, curious, always chasing something." },
  { label: "The Loner", desc: "Self-contained, guarded, doesn't need much." },
  { label: "The Charmer", desc: "Magnetic, reads rooms well, socially fluid." },
  { label: "The Realist", desc: "Blunt, grounded, calls it like it is." },
];

export const ENERGY_SCALE = [
  { value: "introvert", label: "Introvert", desc: "Recharges alone. Private. Selective." },
  { value: "mostly_introvert", label: "Mostly Introvert", desc: "Prefers small circles but can engage." },
  { value: "ambivert", label: "Ambivert", desc: "Reads the room. Adapts to the situation." },
  { value: "mostly_extrovert", label: "Mostly Extrovert", desc: "Energized by people. Fairly social." },
  { value: "extrovert", label: "Extrovert", desc: "Thrives with people. Always in the mix." },
];

export const SEXUAL_ORIENTATIONS = ["Straight", "Gay", "Gay (DL)", "Bisexual", "Bisexual (DL)", "Pansexual", "Queer", "Asexual", "Prefer not to say"];

export const DL_INFO = `"Down Low" (DL) refers to someone who presents publicly as heterosexual but privately engages in same-sex relationships. It emphasizes secrecy and discretion — not just attraction. DL characters may compartmentalize their life, avoid labels, show internal conflict, and resist public visibility of same-sex connections. Rooted in AAVE; common in communities where cultural, family, or religious pressure shapes identity expression.`;

export const JOB_TYPES = [
  "Retail / Customer Service", "Food Service / Restaurant", "Healthcare / Medical",
  "Corporate / Office", "Education / Teaching", "Creative / Arts", "Tech / Software",
  "Trades / Construction", "Freelance / Self-employed", "Student", "Student & Internship",
  "Unemployed", "Crime / Illegal", "Between jobs"
];

export const PLACE_OPTIONS = [
  "Local coffee shop", "Gym", "Barber / Salon", "Church / Mosque / Temple",
  "Park / Outdoors", "Bars / Clubs", "Library", "Grocery store",
  "Friend's place", "Family home", "Laundromat", "Community center"
];

export const MEMORY_PRESETS = [
  // ── Challenges ────────────────────────────────────────────────────
  { title: "First heartbreak", description: "A relationship that ended badly and left a mark — whether they show it or not.", category: "challenges" },
  { title: "A betrayal by someone close", description: "Someone they trusted completely turned on them. They never fully forgot.", category: "challenges" },
  { title: "A moment they lost control", description: "A situation where they went further than they meant to — emotionally or otherwise.", category: "challenges" },
  { title: "A loss they haven't fully processed", description: "Someone or something they lost that still sits with them quietly.", category: "challenges" },
  { title: "A time they felt rejected or overlooked", description: "A moment where they were passed over, dismissed, or made to feel invisible.", category: "challenges" },
  { title: "A period where everything felt uncertain", description: "A stretch of life where they didn't know what came next. It changed how they plan.", category: "challenges" },
  // ── Positive Experiences ──────────────────────────────────────────
  { title: "A moment they felt truly loved", description: "A relationship, friendship, or family moment where they felt completely accepted.", category: "positive" },
  { title: "A time they were proud of themselves", description: "The moment they proved something to themselves. The thing they quietly hold onto.", category: "positive" },
  { title: "A meaningful friendship they still value", description: "A person who genuinely got them — made them feel less alone. Defines how they connect.", category: "positive" },
  { title: "A time they helped someone and it mattered", description: "They showed up for someone in a real way. That person still crosses their mind.", category: "positive" },
  { title: "A moment of joy they still remember clearly", description: "A night, a trip, a celebration — pure happiness. They go back to it sometimes.", category: "positive" },
  { title: "A goal they worked hard to achieve", description: "Something they earned through effort, not luck. It shaped what they believe they're capable of.", category: "positive" },
  { title: "A place or experience that made them feel alive", description: "A trip, a job, a moment — something that reminded them why it's worth showing up.", category: "positive" },
  { title: "A time they felt at peace with themselves", description: "A rare window where things were still and they were okay with who they were.", category: "positive" },
  // ── Growth & Resilience ───────────────────────────────────────────
  { title: "They learned from a mistake and changed", description: "Something they did wrong — and actually did the work to understand it and shift.", category: "growth" },
  { title: "They grew stronger after a difficult time", description: "Hard stretch. They came out different — more capable, more grounded, more themselves.", category: "growth" },
  { title: "They rebuilt something after losing it", description: "A job, a relationship, a sense of self — it fell apart and they built it back.", category: "growth" },
  { title: "They developed better coping skills", description: "They used to handle things poorly. They found a better way. Still a work in progress.", category: "growth" },
  { title: "They became more confident over time", description: "Wasn't always sure of themselves. Something shifted. They carry themselves differently now.", category: "growth" },
  { title: "They are learning to trust again", description: "Trust got broken somewhere. They're opening back up — slowly, carefully.", category: "growth" },
  { title: "They are working on becoming better", description: "Active self-improvement. Not perfect. But moving in the right direction.", category: "growth" },
];

export const ZODIAC_SIGNS = [
  "Aries","Taurus","Gemini","Cancer","Leo","Virgo",
  "Libra","Scorpio","Sagittarius","Capricorn","Aquarius","Pisces"
];

export const RELATIONSHIP_TYPES = [
  "mother","father","grandmother","grandfather","great-grandmother","great-grandfather",
  "aunt","uncle","sister","brother","half-sister","half-brother","step-mother","step-father",
  "step-sister","step-brother","cousin","niece","nephew","daughter","son","spouse","other",
];

export const KNOWN_CHARACTER_RELATIONSHIP_TYPES = [
  "Friend", "Partner", "Spouse", "Sibling", "Cousin", "Co-worker", "Boss", "Member", "Rival", "Ex",
];

export const defaultData = {
first_name: "", middle_name: "", last_name: "",
gender: "", age_range: "", ethnicities: [], living_situation: "",
city: "", state: "",
vibes: [], background: "", archetype: "", social_energy: "", sexual_orientation: "",
personality_override: "", situation_override: "",
memories: [],
job_title: "", workplace_type: "", work_environment: "",
occupation_description: "",
criminal_record: "",
zodiac_sign: "",
frequented_places: [],
known_character_relationships: [],
family_members: [],
birthday: "",
user_respect_level: 50,
friendship_level: 75,
romantic_level: 0,
attraction_level: 0,
chosen_family_level: 0,
voice_enabled: false,
voice_name: "",
voice_style_note: "",
religion: "None",
belief_level: "moderate",
religion_custom: "",
// traits
is_photogenic: false,
trait_oversharer: false,
trait_dry_humor: false,
trait_night_owl: false,
trait_hot_and_cold: false,
trait_flirty: false,
trait_overcorrects: false,
trait_blunt: false,
trait_easily_distracted: false,
trait_romanticizes: false,
trait_hard_to_read: false,
trait_competitive: false,
};

// The list-shaped fields this form reads directly. A draft saved before one of them
// existed has no value for it, and every read of it would throw.
const DRAFT_ARRAY_FIELDS = [
  "ethnicities",
  "vibes",
  "memories",
  "frequented_places",
  "known_character_relationships",
  "family_members",
];

/**
 * A restored draft is the user's own work, kept exactly — and completed with the fields
 * this version of the form requires. Without this, a draft saved by an earlier version
 * leaves newer fields undefined, and the first render or generate that reads one of them
 * throws and takes the screen down with it.
 */
export function normalizeDraftData(saved) {
  if (!saved || typeof saved !== "object" || Array.isArray(saved)) return defaultData;
  const merged = { ...defaultData, ...saved };
  for (const key of DRAFT_ARRAY_FIELDS) {
    if (!Array.isArray(merged[key])) merged[key] = [];
  }
  return merged;
}