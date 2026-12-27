/**
 * sceneNeedsEffects.js — WHAT A COMPLETED SCENES ACTION DOES TO LIFE NEEDS
 *
 * A strip activity that has actually happened, and a scene narrative that records something
 * as having happened, move the same Life Needs bars the rest of the app moves. Nothing here
 * invents an effect: the amounts and the rules live in one place, the established need
 * engine (computeActionNeedUpdates), and eating goes through the app's one canonical hunger
 * writer (recordEatingEvent).
 *
 * WHAT IS NEVER CREDITED:
 *   • a plan, a suggestion, or a Direct instruction — only completed events
 *   • an activity with no established effect (cleaning the bathroom is not personal hygiene)
 *   • a need whose lock is active, a world-service character, or the account holder
 *   • the same meal twice: the purchase and the narrative that describes it are one event
 */
import { base44 } from "@/api/base44Client";
import { computeActionNeedUpdates } from "./actionExpirationEngine";
import { EATING_ACTION_IDS, FOOD_ACQUISITION_ACTION_IDS } from "./sceneActionConfig";
import { purchasedMealFor, consumeMealByEventId, markPurchasedMeal } from "./sceneMealAvailability";

/** How long one established event is treated as the same event (purchase + its narrative). */
const SAME_EVENT_WINDOW_MS = 10 * 60 * 1000;
const recentWrites = new Map();

/** A stable identity for a narrative sentence, so one recorded event is read once. */
const hashOf = (text) => {
  const value = String(text || "");
  let hash = 0;
  for (let i = 0; i < value.length; i += 1) hash = (hash * 31 + value.charCodeAt(i)) | 0;
  return Math.abs(hash).toString(36);
};

const alreadyApplied = (key, now) => {
  const at = recentWrites.get(key);
  return Number.isFinite(at) && now - at < SAME_EVENT_WINDOW_MS;
};

/** The completed statement a strip activity establishes, in the words the rules read. */
const ACTION_STATEMENTS = {
  home_shower: "took a shower",
  jail_shower: "took a shower",
  home_brush_teeth: "brushed their teeth",
  home_wash_face: "washed their face",
  salon_cut: "groomed their hair",
  salon_color: "groomed their hair",
  salon_nails: "groomed their hair",
  nap: "took a nap",
  // Resting in a shelter's dormitory is resting: it restores Energy like any other rest.
  shelter_rest: "took a nap",
  sleep: "slept",
  unhoused_sleep: "slept",
  workout: "worked out",
  home_workout: "worked out",
  exercise: "worked out",
  lift: "worked out",
  cardio: "worked out",
  use_machine: "worked out",
  stretch: "worked out",
  jail_exercise: "worked out",
  school_sports: "worked out",
  hotel_gym: "worked out",
};

const DRINK_ACTION_IDS = ["buy_round", "char_buy_round", "drinks", "drink", "order_drink", "hotel_drink", "unhoused_water", "buffet_water"];

/** The meal a food activity actually is. */
export function mealSizeForAction(action) {
  if (!action?.id) return null;
  if (!EATING_ACTION_IDS.includes(action.id)) return null;
  return DRINK_ACTION_IDS.includes(action.id) ? "snack" : "meal";
}

/**
 * What a narrative sentence establishes, expressed as the completed statement the rules
 * understand. Only an explicit finished act matches — a plan, an offer or a description of
 * the room matches nothing.
 */
const NARRATIVE_STATEMENTS = [
  [/\b(showered|showering|took a shower|takes a shower|in the shower)\b/i, "took a shower"],
  [/\b(bathed|bathing|took a bath|takes a bath)\b/i, "took a bath"],
  [/\b(brushed|brushes|brushing)\b[^.!?\n]{0,20}\bteeth\b/i, "brushed their teeth"],
  [/\b(wash|washed|washing)\b[^.!?\n]{0,20}\bface\b/i, "washed their face"],
  [/\b(groomed|grooming|haircut|got their hair done)\b/i, "groomed their hair"],
  [/\b(napped|napping|took a nap|dozed off)\b/i, "took a nap"],
  [/\b(slept|fell asleep|went to bed|is sleeping)\b/i, "slept"],
  [/\b(worked out|workout|exercised|exercising|lifted weights|went for a run|did yoga)\b/i, "worked out"],
  // Cooking is a finished act of its own: it steadies the person and makes the home feel
  // good. It never moves Hunger — only eating the food does.
  [/\b(cooked|cooking|baked|baking|prepared|preparing|made|making)\b[^.!?\n]{0,25}\b(breakfast|lunch|dinner|supper|meal|food)\b/i, "cooked a meal"],
];

/** Coffee and energy drinks restore Energy. A drink is not a meal. */
const COFFEE_SENTENCE = /\b(coffee|espresso|latte|cappuccino|energy drink)\b/i;
/** A sentence that records only drinking, with no food in it. */
const DRINK_ONLY_SENTENCE = /\b(coffee|tea|drink|drank|water|juice|soda|sip|sipped|sipping)\b/i;
const FOOD_WORD = /\b(meal|breakfast|lunch|dinner|supper|food|plate|burger|sandwich|soup|pasta|pizza|salad|fries|dessert|taco|sushi|bread|fruit|bite)\b/i;

/** Eating as a narrative records it: only a finished act, never a plan or an intention. */
/** A sentence that records food being obtained or prepared — not yet eaten. */
const FOOD_ACQUIRED_SENTENCE = /\b(ordered|cooks|cooked|baking|baked|prepared|preparing|made|making|picked up|picks up|brought|brings|got|gets|grabbed|grabs|received|receives)\b[^.!?\n]{0,30}\b(takeout|breakfast|lunch|dinner|supper|meal|food|pizza|burger|sandwich|soup|pasta|salad|noodles|tacos?)\b/i;
const EATEN_SENTENCE = /\b(ate|eats|eating|finished|had)\b[^.!?\n]{0,40}\b(meal|breakfast|lunch|dinner|snack|food|plate|burger|sandwich|soup|pasta|pizza|salad|fries|dessert|coffee|drink|water|taco|sushi|bread|fruit|bite|sip)\b|\b(took|takes) a (bite|sip)\b|\b(bit|bites) into\b|\b(drank|drinks|sipping|sipped)\b/i;

const isWorldService = (character) =>
  character?.character_type === "npc_world_service" ||
  character?.is_world_service === true ||
  String(character?.name || "").toLowerCase().includes("vick servicio");

const isLocked = (character, need) =>
  character?.[`${need}_lock`] === true || character?.needs_locks?.[need] === true;

/** The account holder is not a character and has no Life Needs. */
const isUser = (person, ownerEmail) =>
  person?.isUser === true || (ownerEmail && person?.email === ownerEmail);

async function refresh(queryClient, characterId, ownerEmail) {
  queryClient?.invalidateQueries({ queryKey: ["characters", ownerEmail] });
  queryClient?.invalidateQueries({ queryKey: ["character", characterId] });
  queryClient?.invalidateQueries({ queryKey: ["activeCharacters", ownerEmail] });
}

/**
 * Apply one completed activity, or one completed narrative statement, to one person.
 * `statement` is either a strip activity's completed statement or a canonical one derived
 * from the sentence that recorded what happened.
 */
export async function applySceneNeedEvent({
  person,
  statement = null,
  action = null,
  mealSize = null,
  locationName = null,
  queryClient,
  ownerEmail,
  mealEventId = null,
  eventId = null,
}) {
  if (!person?.id || isUser(person, ownerEmail)) return null;
  const now = Date.now();

  // A meal is written by the one canonical hunger writer — it also owns the hunger locks,
  // the world-service exclusion, the satiated cap and the memory of eating.
  const meal = mealSize || (action ? mealSizeForAction(action) : null);
  if (meal) {
    // The benefit belongs to the MEAL EVENT, never to the food name, the wording, the place
    // or a clock. A prepared meal bought through the Buy modal carries the identity of that
    // purchase; a narrative carries the identity of the message that recorded it. So the same
    // meal is credited once, and two separate meals of identical food are two events.
    const purchased = purchasedMealFor(person.id);
    const resolvedMealEventId = mealEventId
      || action?.meal_event_id
      || (purchased ? purchased.meal_event_id : null)
      || (eventId ? `narrative:${eventId}:${hashOf(statement || action?.label || meal)}` : null);

    try {
      const res = await base44.functions.invoke("recordEatingEvent", {
        characterId: person.id,
        mealSize: meal,
        foodDescription: action?.label || statement || null,
        locationName: locationName || null,
        mealEventId: resolvedMealEventId,
      });
      const data = (res?.data || res) || null;
      // The purchased food has actually been eaten now: it is no longer available to consume.
      if (resolvedMealEventId && !data?.skipped) consumeMealByEventId(resolvedMealEventId);
      await refresh(queryClient, person.id, ownerEmail);
      return data;
    } catch {
      return null;
    }
  }

  if (!statement) return null;
  const character = await base44.entities.Character.get(person.id).catch(() => null);
  if (!character || isWorldService(character)) return null;

  const updates = computeActionNeedUpdates(character, statement);
  const fields = Object.entries(updates).filter(([field]) => {
    const need = field.replace(/_value$/, "");
    return !isLocked(character, need);
  });
  if (fields.length === 0) return null;

  // Each need is credited once for this event — a purchase and the narrative that describes
  // the same meal never count twice.
  const applicable = fields.filter(([field]) => {
    const key = `${person.id}:${field}`;
    if (alreadyApplied(key, now)) return false;
    recentWrites.set(key, now);
    return true;
  });
  if (applicable.length === 0) return null;

  const patch = Object.fromEntries(applicable);
  await base44.entities.Character.update(person.id, { ...patch, last_need_simulated_at: new Date().toISOString() });
  await refresh(queryClient, person.id, ownerEmail);
  return { characterName: character.name, updates: patch };
}

/** A completed strip activity, applied to everyone who actually performed or experienced it. */
/**
 * Activities that OBTAIN food rather than eat it. Ordering takeout, ordering food and
 * cooking something put food in front of the person; the food is still waiting to be eaten,
 * so the contextual Eat activity becomes available and the one canonical hunger writer
 * credits the meal when it is actually eaten. Nothing is charged again and nothing is
 * credited twice for the same meal.
 */
export function applySceneActionNeeds({ action, people = [], locationName, queryClient, ownerEmail }) {
  if (!action?.id) return Promise.resolve([]);
  const acquisition = FOOD_ACQUISITION_ACTION_IDS.includes(action.id);
  if (acquisition) {
    // The food now exists and belongs to whoever obtained it — selected, unselected, on
    // screen or off. One meal, identified by this action's own event.
    (people || []).forEach((person) => {
      if (!person?.id) return;
      markPurchasedMeal({ characterId: person.id, label: action.label, locationName, mealEventId: `action:${action.id}:${person.id}:${Date.now()}` });
    });
  }
  const statement = ACTION_STATEMENTS[action.id] || null;
  // Obtained food is not yet eaten: Hunger moves when the person eats it.
  const mealSize = acquisition ? null : mealSizeForAction(action);
  if (!statement && !mealSize) return Promise.resolve([]);
  return Promise.all((people || [])
    .filter((p, i, arr) => p?.id && arr.findIndex((x) => x.id === p.id) === i)
    .map((person) => applySceneNeedEvent({ person, statement, action, mealSize, locationName, queryClient, ownerEmail })));
}

/**
 * A scene narrative that records a completed event. Each sentence is read on its own, so
 * only the person the sentence is actually about receives its effect.
 */
export function applySceneNarrativeNeeds({ text, people = [], locationName, queryClient, ownerEmail, eventId = null }) {
  const body = String(text || "").trim();
  if (!body) return Promise.resolve([]);
  const sentences = body.split(/(?<=[.!?])\s+|\n+/).map((s) => s.trim()).filter(Boolean);
  const tasks = [];

  for (const sentence of sentences) {
    for (const person of people || []) {
      if (!person?.id || isUser(person, ownerEmail)) continue;
      const name = String(person.name || "").split(" ")[0];
      if (!name || !new RegExp(`\\b${name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\\b`, "i").test(sentence)) continue;

      if (EATEN_SENTENCE.test(sentence)) {
        // A drink on its own is a snack, and coffee also restores Energy — the same event,
        // credited once per need, in sequence so neither write overwrites the other.
        const drinkOnly = DRINK_ONLY_SENTENCE.test(sentence) && !FOOD_WORD.test(sentence);
        const coffee = COFFEE_SENTENCE.test(sentence);
        tasks.push((async () => {
          const meal = await applySceneNeedEvent({ person, mealSize: drinkOnly ? "snack" : "meal", statement: sentence, locationName, queryClient, ownerEmail, eventId });
          if (coffee) await applySceneNeedEvent({ person, statement: "drank coffee", locationName, queryClient, ownerEmail });
          return meal;
        })());
        continue;
      }
      // Food obtained or prepared is not eaten yet: it waits, and the contextual Eat
      // activity becomes available for it. Eating it later credits the meal once.
      if (FOOD_ACQUIRED_SENTENCE.test(sentence)) {
        markPurchasedMeal({
          characterId: person.id,
          label: sentence,
          locationName,
          mealEventId: `narrative:${eventId || hashOf(sentence)}:${person.id}`,
        });
      }
      const matched = NARRATIVE_STATEMENTS.find(([pattern]) => pattern.test(sentence));
      if (matched) {
        tasks.push(applySceneNeedEvent({ person, statement: matched[1], locationName, queryClient, ownerEmail }));
      }
    }
  }
  return Promise.all(tasks);
}