import { createClientFromRequest } from 'npm:@base44/sdk@0.8.25';

/**
 * progressSceneRelationships
 *
 * What two people actually did together in a Scene is what moves their relationship. This
 * advances the EXISTING character-to-character relationship meters (the same
 * fictional_relationships entries the world list, profiles and scene prompts already read)
 * by the small amount the moment warrants — it never replaces them, never invents a
 * connection that is not there, and never writes on another account's people.
 *
 * Bounded by design: a single moment can move a meter by a few points at most, so no scene
 * beat can leap a relationship to a new state. The designation shown for the connection is
 * derived from the Friendship meter itself, so it can never drift out of step with it.
 */

const BOUND = 6;

const clamp = (value, min = 0, max = 100) => Math.max(min, Math.min(max, Math.round(value)));
const num = (value, fallback) => (Number.isFinite(Number(value)) ? Number(value) : fallback);

const FRIENDSHIP_DESIGNATIONS = [
  [92, 'best friend'], [80, 'close friend'], [65, 'friend'], [50, 'friendly'],
  [30, 'acquaintance'], [15, 'someone they have met'], [0, 'stranger'],
];
const designationFor = (friendship) => (FRIENDSHIP_DESIGNATIONS.find(([min]) => friendship >= min) || [0, 'stranger'])[1];

const FAMILY_TYPES = new Set([
  'family', 'mother', 'father', 'mom', 'dad', 'parent', 'son', 'daughter', 'child',
  'sister', 'brother', 'sibling', 'half-sister', 'half-brother', 'stepsister', 'stepbrother',
  'step-mother', 'step-father', 'stepmother', 'stepfather', 'grandmother', 'grandfather',
  'grandma', 'grandpa', 'grandparent', 'granddaughter', 'grandson', 'grandchild',
  'aunt', 'uncle', 'niece', 'nephew', 'cousin', 'wife', 'husband', 'spouse',
  'mother-in-law', 'father-in-law', 'sister-in-law', 'brother-in-law',
  'son-in-law', 'daughter-in-law', 'guardian', 'ward',
]);
const isFamily = (type) => FAMILY_TYPES.has(String(type || '').trim().toLowerCase());

const FEMALE_TO_FEMALE = { mother: 'daughter', mom: 'daughter', sister: 'sister', daughter: 'daughter', aunt: 'niece', grandmother: 'granddaughter', grandma: 'granddaughter', niece: 'niece', wife: 'wife' };
const MALE_TO_MALE = { father: 'son', dad: 'son', brother: 'brother', son: 'son', uncle: 'nephew', grandfather: 'grandson', grandpa: 'grandson', nephew: 'nephew', husband: 'husband' };
const FEMALE_TO_MALE = { mother: 'son', mom: 'son', sister: 'brother', daughter: 'son', aunt: 'nephew', grandmother: 'grandson', grandma: 'grandson', niece: 'nephew', wife: 'husband' };
const MALE_TO_FEMALE = { father: 'daughter', dad: 'daughter', brother: 'sister', son: 'daughter', uncle: 'niece', grandfather: 'granddaughter', grandpa: 'granddaughter', nephew: 'niece', husband: 'wife' };
const NEUTRAL = { mother: 'child', mom: 'child', father: 'child', dad: 'child', parent: 'child', son: 'parent', daughter: 'parent', child: 'parent', sister: 'sibling', brother: 'sibling', sibling: 'sibling', grandmother: 'grandchild', grandfather: 'grandchild', grandma: 'grandchild', grandpa: 'grandchild', grandparent: 'grandchild', granddaughter: 'grandparent', grandson: 'grandparent', grandchild: 'grandparent', aunt: 'niece or nephew', uncle: 'niece or nephew', niece: 'aunt or uncle', nephew: 'aunt or uncle', cousin: 'cousin', wife: 'spouse', husband: 'spouse', spouse: 'spouse' };

function reciprocalLabel(type, gender) {
  const t = String(type || '').trim().toLowerCase();
  const g = String(gender || '').trim().toLowerCase();
  if (g === 'female' && FEMALE_TO_FEMALE[t]) return FEMALE_TO_FEMALE[t];
  if (g === 'male' && MALE_TO_MALE[t]) return MALE_TO_MALE[t];
  if (g === 'female' && FEMALE_TO_MALE[t]) return FEMALE_TO_MALE[t];
  if (g === 'male' && MALE_TO_FEMALE[t]) return MALE_TO_FEMALE[t];
  return NEUTRAL[t] || t || 'family member';
}

Deno.serve(async (req) => {
  try {
    const base44 = createClientFromRequest(req);
    const user = await base44.auth.me().catch(() => null);
    if (!user) return Response.json({ success: false, error: 'Unauthorized' }, { status: 401 });

    const body = await req.json().catch(() => ({}));
    const ids = Array.isArray(body?.character_ids) ? [...new Set(body.character_ids.filter(Boolean))] : [];
    const summary = String(body?.summary || '').trim();
    if (ids.length < 2 || !summary) {
      return Response.json({ success: true, updated: [], reason: 'nothing_to_advance' });
    }

    const db = base44.asServiceRole;
    const loaded = [];
    for (const id of ids.slice(0, 6)) {
      const found = await db.entities.Character.filter({ id }, null, 1).catch(() => []);
      if (found?.[0]) loaded.push(found[0]);
    }
    // Only people this account owns are written from here; anyone else is read-only context.
    const writable = loaded.filter((c) => c.owner_email === user.email && c.status !== 'deceased' && c.life_status !== 'deceased');
    if (writable.length < 2) return Response.json({ success: true, updated: [], reason: 'not_enough_owned_participants' });

    // Every unordered pair of people who were actually in this scene.
    const pairs = [];
    for (let i = 0; i < loaded.length; i += 1) {
      for (let j = i + 1; j < loaded.length; j += 1) {
        const a = loaded[i];
        const b = loaded[j];
        const owned = writable.some((c) => c.id === a.id) || writable.some((c) => c.id === b.id);
        if (!owned) continue;
        // A disposable test character never forms a bond with an actual character.
        const aTest = a.is_test_character === true || a.diagnostic_only === true;
        const bTest = b.is_test_character === true || b.diagnostic_only === true;
        if (aTest !== bTest) continue;
        if (a.is_sitter === true || b.is_sitter === true) continue;
        pairs.push({ a, b });
      }
    }
    if (!pairs.length) return Response.json({ success: true, updated: [], reason: 'no_eligible_pairs' });

    const existingBetween = (x, y) => (x.fictional_relationships || []).find((r) => r.related_character_id === y.id) || null;

    const readout = pairs.map(({ a, b }) => {
      const ab = existingBetween(a, b);
      return `- ${a.name} and ${b.name}${ab?.relationship_type ? ` (${ab.relationship_type})` : ''}: friendship ${num(ab?.friendship_level, 25)}, trust ${num(ab?.trust_level, 25)}, respect ${num(ab?.respect_level, 50)}, attraction ${num(ab?.attraction_level, 0)}, tension ${num(ab?.tension_level, 0)}`;
    }).join('\n');

    let judged = [];
    try {
      const res = await db.integrations.Core.InvokeLLM({
        prompt: `Two or more people just shared a moment in a scene. Decide how much that moment actually changed how each pair feels about one another.

What happened:
${summary}

Where: ${String(body?.location_name || 'not stated')}

Their current meters:
${readout}

Rules:
- Judge ONLY from what is written above. Do not assume warmth, intimacy or conflict that did not happen.
- A small, ordinary moment moves a meter by 0 to 2 points. A genuinely meaningful one moves it by 3 to ${BOUND}. Nothing may exceed ${BOUND}.
- An argument lowers trust and raises tension. Affection raises friendship, trust and possibly attraction. A neutral exchange may change nothing at all — return 0.
- Respect moves only when someone's competence, integrity or character was actually shown.
- Attraction moves only on something genuinely romantic or physical between adults who are free to feel it. Otherwise 0.
- Never assign a negative change from mere silence or from an activity that had no emotional content.
- Use the exact names given above.

Return one entry per pair.`,
        response_json_schema: {
          type: 'object',
          properties: {
            pairs: {
              type: 'array',
              items: {
                type: 'object',
                properties: {
                  name_a: { type: 'string' },
                  name_b: { type: 'string' },
                  friendship: { type: 'number' },
                  trust: { type: 'number' },
                  respect: { type: 'number' },
                  attraction: { type: 'number' },
                  tension: { type: 'number' },
                  what_changed: { type: 'string' },
                },
                required: ['name_a', 'name_b'],
              },
            },
          },
          required: ['pairs'],
        },
      });
      judged = Array.isArray(res?.pairs) ? res.pairs : [];
    } catch (err) {
      console.warn('[progressSceneRelationships] judgement failed:', err?.message);
      return Response.json({ success: false, error: 'The moment could not be judged.' }, { status: 500 });
    }

    const bounded = (v) => Math.max(-BOUND, Math.min(BOUND, num(v, 0)));
    const updated = [];
    const now = new Date().toISOString();

    for (const pair of pairs) {
      const judgedPair = judged.find((j) => {
        const na = String(j?.name_a || '').trim().toLowerCase();
        const nb = String(j?.name_b || '').trim().toLowerCase();
        const a = pair.a.name?.trim().toLowerCase();
        const b = pair.b.name?.trim().toLowerCase();
        return (na === a && nb === b) || (na === b && nb === a);
      });
      if (!judgedPair) continue;

      const deltas = {
        friendship: bounded(judgedPair.friendship),
        trust: bounded(judgedPair.trust),
        respect: bounded(judgedPair.respect),
        attraction: bounded(judgedPair.attraction),
        tension: bounded(judgedPair.tension),
      };
      if (Object.values(deltas).every((d) => d === 0)) continue;

      const note = String(judgedPair.what_changed || '').trim();

      for (const [self, other] of [[pair.a, pair.b], [pair.b, pair.a]]) {
        if (self.owner_email !== user.email) continue;

        // Re-read immediately before writing so nothing else written meanwhile is lost.
        const freshArr = await db.entities.Character.filter({ id: self.id }, null, 1).catch(() => []);
        const fresh = freshArr?.[0];
        if (!fresh) continue;

        const rels = fresh.fictional_relationships || [];
        const index = rels.findIndex((r) => r.related_character_id === other.id);
        // A connection that was never recorded begins where a new acquaintance honestly is,
        // never at a flat 50, and grows from this moment onward.
        const base = index === -1
          ? {
              person_name: other.name,
              related_character_id: other.id,
              relationship_type: 'acquaintance',
              source: 'scene_progression',
              detected_at: now,
              friendship_level: 25,
              trust_level: 25,
              respect_level: 50,
              attraction_level: 0,
              tension_level: 0,
              familiarity_level: 20,
              is_family: false,
            }
          : rels[index];

        const next = {
          ...base,
          friendship_level: clamp(num(base.friendship_level, 25) + deltas.friendship),
          trust_level: clamp(num(base.trust_level, 25) + deltas.trust),
          respect_level: clamp(num(base.respect_level, 50) + deltas.respect),
          attraction_level: clamp(num(base.attraction_level, 0) + deltas.attraction),
          tension_level: clamp(num(base.tension_level, 0) + deltas.tension),
          familiarity_level: clamp(num(base.familiarity_level, 20) + (deltas.friendship > 0 ? 1 : 0)),
          last_interaction_summary: note || String(body?.location_name || '') || base.last_interaction_summary || '',
          last_interaction_at: now,
        };
        // The designation follows the Friendship meter, never a separate stored opinion.
        next.designation = designationFor(next.friendship_level);
        if (isFamily(next.relationship_type)) {
          next.label_from_target_perspective = reciprocalLabel(next.relationship_type, other.gender);
          next.is_family = true;
        }

        const nextRels = index === -1
          ? [...rels, next]
          : rels.map((r, i) => (i === index ? next : r));

        await db.entities.Character.update(self.id, { fictional_relationships: nextRels })
          .catch((err) => console.warn('[progressSceneRelationships] write failed:', self.name, err?.message));

        updated.push({ character: self.name, with: other.name, designation: next.designation, deltas });
      }
    }

    return Response.json({ success: true, updated });
  } catch (error) {
    console.error('[progressSceneRelationships]', error?.message);
    return Response.json({ success: false, error: error?.message }, { status: 500 });
  }
});