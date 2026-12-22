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
 * The cap exists only because this runs inside the recurring movement pass; it is not a
 * restriction on where a character may go.
 */

const NAMING_PER_RUN = 5;
let namingUsed = 0;

export function resetContextualNamingBudget() {
  namingUsed = 0;
}

export async function chooseContextualRabbitHole(base44, char, topNeed) {
  if (!topNeed?.key) return null;
  if (namingUsed >= NAMING_PER_RUN) return null;
  namingUsed += 1;

  const person = [
    `name: ${char.name || char.display_name || 'this person'}`,
    char.occupation ? `occupation: ${char.occupation}` : null,
    char.personality_summary ? `personality: ${String(char.personality_summary).slice(0, 400)}` : null,
    char.backstory ? `background: ${String(char.backstory).slice(0, 600)}` : null,
    (Array.isArray(char.personality_traits) && char.personality_traits.length)
      ? `traits: ${char.personality_traits.slice(0, 8).join(', ')}`
      : null,
    (Array.isArray(char.interest_tags) && char.interest_tags.length)
      ? `interests: ${char.interest_tags.slice(0, 10).join(', ')}`
      : null,
    char.current_activity ? `doing lately: ${char.current_activity}` : null,
  ].filter(Boolean).join('\n- ');

  try {
    const named = await base44.asServiceRole.integrations.Core.InvokeLLM({
      prompt: `One person in a living fictional world needs to go somewhere right now. No place that has been built can serve it, so name where they actually go.

PERSON
- ${person}

WHAT THEY NEED RIGHT NOW
- ${topNeed.key} at ${Math.round(topNeed.value)} (0 is urgent, 100 is fine)

Name the real destination this specific person would go to, as they themselves would say it: a specific business, a kind of place, or a place their own life points at. It must follow from who they are and what they need — a performer preparing for a show goes to a rehearsal room or a recording studio, someone who reads goes to a library or a bookshop, someone hungry goes to a diner or a kitchen they use, someone doing laundry goes to a laundromat. Do not pick a place that contradicts their circumstances, their money or their obligations. Do not name a real-world celebrity or a real business that exists in the real world.

Also say what they will actually be doing there, in a few words.`,
      response_json_schema: {
        type: 'object',
        properties: {
          destination_name: { type: 'string' },
          activity: { type: 'string' },
        },
      },
    });

    const destination_name = String(named?.destination_name || '').replace(/\s+/g, ' ').trim().slice(0, 80);
    if (!destination_name) return null;
    return {
      destination_name,
      activity: String(named?.activity || '').replace(/\s+/g, ' ').trim().slice(0, 120) || null,
    };
  } catch (err) {
    console.warn(`[autonomousMovement] contextual destination naming failed for ${char.name}: ${err.message}`);
    return null;
  }
}