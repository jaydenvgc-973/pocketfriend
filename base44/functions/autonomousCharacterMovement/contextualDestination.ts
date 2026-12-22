/**
 * contextualDestination.ts
 *
 * Names where a character actually goes when no built location can serve them.
 *
 * A rabbit hole is a legitimate destination in the character's world that has no built
 * LocationReference record. Nothing here builds one, registers one or restricts which
 * destinations are allowed: the destination is read from the person's own established
 * context — occupation, biography, traits, interests and the need they are carrying — and
 * is committed by the caller through the same presence authority as every other move.
 *
 * Two circumstances reach here, and they are different:
 *   • a need that cannot be met by anything built (chooseContextualRabbitHole)
 *   • the person's own life — a routine, a craft, a habit they keep (chooseEstablishedOuting)
 * A person pursuing their own business does not first have to become deficient.
 *
 * The cap exists only because this runs inside the recurring movement pass; it is not a
 * restriction on where a character may go.
 */

const NAMING_PER_RUN = 5;
let namingUsed = 0;

export function resetContextualNamingBudget() {
  namingUsed = 0;
}

function normalize(value) {
  return String(value || '').replace(/[^a-z0-9]+/gi, ' ').trim().toLowerCase();
}

// ── A NAMED PLACE THAT ALREADY EXISTS IS NOT A RABBIT HOLE ───────────────────
// Recognition of a built location always wins. A named destination that matches a place
// this account already has is a real visit to that place — never a lookalike off-screen
// substitute for it.
function resolveNamedPlace(userLocations, name) {
  const key = normalize(name);
  if (!key) return null;
  const places = Array.isArray(userLocations) ? userLocations : [];
  return places.find((loc) => normalize(loc?.name) === key) || null;
}

// ── A GENUINE DESTINATION IS NOT A RABBIT HOLE ───────────────────────────────
// A travel-only Destination keeps its entry requirements: naming it must never stand in
// for the airport, the flight and the arrival. A lived-in World is not excluded here — its
// residents and visitors move inside it, and its own entry rules are enforced by the
// authority that commits the move.
function isRestrictedDestination(loc, char) {
  if (!loc) return false;
  const venueTypes = loc.venue_types || [];
  const livedIn = venueTypes.includes('world')
    || venueTypes.includes('shared_residence')
    || ['city', 'town', 'village', 'neighborhood', 'district', 'slum', 'state', 'country', 'campus']
      .includes(loc.parent_location_type || '');
  if (loc.location_type !== 'destination' || livedIn) return false;
  const vacationIds = Array.isArray(char.vacation_location_ids) ? char.vacation_location_ids : [];
  return !(char.vacation_mode === true && vacationIds.includes(loc.id));
}

// The name, settled against the places that actually exist.
function settleNamedPlace(rawName, char, userLocations) {
  const name = String(rawName || '').replace(/\s+/g, ' ').trim().slice(0, 80);
  if (!name) return null;
  const place = resolveNamedPlace(userLocations, name);
  if (place && isRestrictedDestination(place, char)) return null;
  return { destination_name: place ? place.name : name, location_id: place ? place.id : null };
}

function personBlock(char) {
  return [
    `name: ${char.name || char.display_name || 'this person'}`,
    char.occupation ? `occupation: ${char.occupation}` : null,
    char.personality_summary ? `personality: ${String(char.personality_summary).slice(0, 400)}` : null,
    char.backstory ? `background: ${String(char.backstory).slice(0, 600)}` : null,
    (Array.isArray(char.personality_traits) && char.personality_traits.length)
      ? `traits: ${char.personality_traits.slice(0, 8).join(', ')}`
      : null,
    (Array.isArray(char.quirks) && char.quirks.length)
      ? `quirks and habits: ${char.quirks.slice(0, 8).join(', ')}`
      : null,
    char.favorites?.favorite_hobby ? `favourite hobby: ${char.favorites.favorite_hobby}` : null,
    char.favorites?.favorite_place ? `a place they love: ${char.favorites.favorite_place}` : null,
    char.health_habits ? `health habits: ${String(char.health_habits).slice(0, 200)}` : null,
    char.current_activity ? `doing lately: ${char.current_activity}` : null,
  ].filter(Boolean).join('\n- ');
}

function needsLine(need, value) {
  if (!need?.key) return '';
  return `- ${need.key} at ${Math.round(value ?? need.value ?? 0)} (0 is urgent, 100 is fine)`;
}

/**
 * A need nothing built can serve. Used only when the movement loop found no eligible
 * destination for an urgent need.
 */
export async function chooseContextualRabbitHole(base44, char, topNeed, userLocations = []) {
  if (!topNeed?.key) return null;
  if (namingUsed >= NAMING_PER_RUN) return null;
  namingUsed += 1;

  try {
    const named = await base44.asServiceRole.integrations.Core.InvokeLLM({
      prompt: `One person in a living fictional world needs to go somewhere right now. No place that has been built can serve it, so name where they actually go.

PERSON
- ${personBlock(char)}

WHAT THEY NEED RIGHT NOW
${needsLine(topNeed)}

Name the real destination this specific person would go to, as they themselves would say it: a specific business, a kind of place, or a place their own life points at. It must follow from who they are and what they need — a performer preparing for a show goes to a rehearsal room or a recording studio, someone who reads goes to a library or a bookshop, someone hungry goes to a diner or a kitchen they use, someone doing laundry goes to a laundromat. Do not pick a place that contradicts their circumstances, their money or their obligations. Do not name a real-world celebrity or a real business that exists in the real world. Never name a far-off city or a holiday destination — this is an ordinary outing where they already are.

Also say what they will actually be doing there, in a few words.`,
      response_json_schema: {
        type: 'object',
        properties: {
          destination_name: { type: 'string' },
          activity: { type: 'string' },
        },
      },
    });

    const settled = settleNamedPlace(named?.destination_name, char, userLocations);
    if (!settled) return null;
    return {
      ...settled,
      activity: String(named?.activity || '').replace(/\s+/g, ' ').trim().slice(0, 120) || null,
    };
  } catch (err) {
    console.warn(`[autonomousMovement] contextual destination naming failed for ${char.name}: ${err.message}`);
    return null;
  }
}

/**
 * The person's own life, with no deficiency required.
 *
 * Only offered to someone who is awake, free of an obligation and carrying something of
 * their own to pursue. It may legitimately decline: a character with nothing they would
 * actually go and do stays where they are rather than being sent somewhere invented.
 */
export async function chooseEstablishedOuting(base44, char, vals, userLocations = [], nowET = new Date()) {
  if (namingUsed >= NAMING_PER_RUN) return null;

  // A life to draw on. Without one there is nothing to pursue, and nothing is invented.
  const hobby = char.favorites?.favorite_hobby || null;
  const favouritePlace = char.favorites?.favorite_place || null;
  const quirks = Array.isArray(char.quirks) ? char.quirks.filter(Boolean) : [];
  const traits = Array.isArray(char.personality_traits) ? char.personality_traits.filter(Boolean) : [];
  if (!hobby && !favouritePlace && quirks.length === 0 && traits.length === 0
      && !char.occupation && !char.health_habits && !char.current_activity) {
    return null;
  }

  // Settled long enough to have finished arriving — a person does not leave the same place
  // twice in a row within minutes.
  const arrivedMs = char.last_arrived_time ? new Date(char.last_arrived_time).getTime() : 0;
  if (arrivedMs && nowET.getTime() - arrivedMs < 90 * 60 * 1000) return null;

  namingUsed += 1;

  const clock = nowET.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit', hour12: true });
  const needs = Object.entries(vals || {})
    .filter(([, v]) => typeof v === 'number')
    .map(([k, v]) => `- ${k}: ${Math.round(v)}`)
    .join('\n');

  try {
    const named = await base44.asServiceRole.integrations.Core.InvokeLLM({
      prompt: `It is ${clock} Eastern. A person in a living fictional world has some time of their own, and no obligation they have to be at. Decide what they would actually do with it — or that they would stay where they are.

PERSON
- ${personBlock(char)}

WHERE THEY STAND ON THEIR NEEDS (0 is urgent, 100 is fine)
${needs || '- nothing pressing'}

Decide from this person's own established life: their craft, their habits, the routines they keep, what they are preparing for, what they care about. A performer with a show coming up rehearses; a musician works on music; someone who keeps a garden goes to a nursery; someone who always uses a laundromat does their laundry. It must be something this specific person would genuinely do today, at this hour.

Name the place as they would say it — a specific business, a kind of place, or a place their own life points at. Never a real-world celebrity or a real business that exists in the real world, and never a far-off city or holiday destination: this is an ordinary outing where they already are.

If nothing genuinely fits — if they would simply stay in — set staying_in to true and leave the other fields empty. Do not invent an errand.`,
      response_json_schema: {
        type: 'object',
        properties: {
          staying_in: { type: 'boolean' },
          destination_name: { type: ['string', 'null'] },
          activity: { type: ['string', 'null'] },
        },
      },
    });

    if (named?.staying_in === true) return null;
    const settled = settleNamedPlace(named?.destination_name, char, userLocations);
    if (!settled) return null;
    const activity = String(named?.activity || '').replace(/\s+/g, ' ').trim().slice(0, 120) || null;
    if (!activity) return null;
    return { ...settled, activity };
  } catch (err) {
    console.warn(`[autonomousMovement] established outing naming failed for ${char.name}: ${err.message}`);
    return null;
  }
}