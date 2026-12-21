import { createClientFromRequest } from 'npm:@base44/sdk@0.8.25';

/**
 * judgeDesignProject — the two kinds of judging, kept apart.
 *
 * Automated judging: 100 points, five criteria of 20 — functionality, colour and material
 * coordination, furniture arrangement and placement, fulfilment of the design brief, and
 * creativity and visual balance. It reads the room that was actually arranged, so no single
 * aesthetic is treated as superior.
 *
 * Character judging: the same 100-point scale, but judged by a character from their own
 * established personality, preferences and lifestyle. Two characters may disagree about the
 * same room, and neither of them is the universal standard. Other users never judge.
 *
 * The combined competition score is 50% character and 50% automated.
 */

const ESSENTIALS = {
  living: ['sofa', 'sectional', 'loveseat', 'rug', 'coffee_table', 'lighting', 'entertainment_center'],
  lounge: ['sofa', 'loveseat', 'rug', 'coffee_table', 'lighting'],
  bedroom: ['bed_frame', 'mattress', 'bedding', 'nightstand', 'dresser', 'rug', 'lighting'],
  dining: ['dining_set', 'rug', 'lighting'],
  kitchen: ['dining_set', 'lighting'],
  office: ['desk', 'accent_chair', 'bookshelf', 'lighting'],
};

const clamp20 = (n) => Math.max(0, Math.min(20, Math.round(n)));
const typeOf = (itemId) => String(itemId || '').split(':')[1] || '';
const styleOf = (itemId) => String(itemId || '').split(':')[0] || '';

function overlapRatio(a, b) {
  const aw = a.width || 10, ah = a.height || 10, bw = b.width || 10, bh = b.height || 10;
  const ox = Math.max(0, (aw + bw) / 2 - Math.abs((a.x || 0) - (b.x || 0)));
  const oy = Math.max(0, (ah + bh) / 2 - Math.abs((a.y || 0) - (b.y || 0)));
  return Math.min(1, (ox * oy) / (Math.min(aw * ah, bw * bh) || 1));
}

function automatedJudging(layers, purpose, brief) {
  const items = (layers || []).filter((l) => l && l.item_id);
  if (!items.length) {
    return { total: 0, criteria: { functionality: 0, coordination: 0, arrangement: 0, brief: 0, creativity: 0 } };
  }
  const types = new Set(items.map((i) => typeOf(i.item_id)));

  // Functionality — does the room hold what that room is for?
  const needed = (ESSENTIALS[purpose] || ESSENTIALS.living).filter((t) => types.has(t));
  const functionality = clamp20(Math.min(1, needed.length / 4) * 16
    + (types.has('sofa') || types.has('sectional') || types.has('loveseat') || types.has('accent_chair') ? 2 : 0)
    + (types.has('lighting') ? 2 : 0));

  // Colour and material coordination — a deliberate palette, not a default one.
  const colors = new Set(items.map((i) => String(i.color || '').toLowerCase()).filter(Boolean));
  let coordination = colors.size === 1 ? 14 : colors.size <= 4 ? 20 : colors.size <= 6 ? 16 : 11;
  const styles = new Set(items.map((i) => styleOf(i.item_id)));
  coordination = clamp20(coordination + (styles.size <= 3 ? 0 : styles.size <= 5 ? -2 : -4));

  // Arrangement — a room used across its floor, without pieces piled on each other.
  const floor = items.filter((i) => !['artwork', 'curtains'].includes(typeOf(i.item_id)));
  let collisions = 0;
  for (let i = 0; i < floor.length; i += 1) {
    for (let j = i + 1; j < floor.length; j += 1) {
      if (overlapRatio(floor[i], floor[j]) > 0.45) collisions += 1;
    }
  }
  const spreadX = floor.length ? Math.max(...floor.map((i) => i.x || 0)) - Math.min(...floor.map((i) => i.x || 0)) : 0;
  const spreadY = floor.length ? Math.max(...floor.map((i) => i.y || 0)) - Math.min(...floor.map((i) => i.y || 0)) : 0;
  const useOfFloor = Math.min(1, (spreadX / 55) * 0.6 + (spreadY / 40) * 0.4);
  const arrangement = clamp20(20 * (0.45 + 0.55 * useOfFloor) - Math.min(14, collisions * 3.5));

  // Fulfilment of the brief — the direction and pieces the brief asked for.
  let briefScore = 14;
  if (brief) {
    const parts = [];
    if (brief.style) {
      const matching = items.filter((i) => styleOf(i.item_id) === brief.style).length;
      parts.push(Math.min(1, matching / Math.max(1, Math.ceil(items.length * 0.4))));
    }
    if (Array.isArray(brief.required_types) && brief.required_types.length) {
      parts.push(brief.required_types.filter((t) => types.has(t)).length / brief.required_types.length);
    }
    if (parts.length) briefScore = clamp20((parts.reduce((a, b) => a + b, 0) / parts.length) * 20);
    else briefScore = 15;
  }
  const briefFinal = clamp20(briefScore);

  // Creativity and visual balance — a finished room, not a room of one kind of thing.
  const decor = items.filter((i) => ['artwork', 'accessory', 'plant', 'rug', 'curtains', 'lighting'].includes(typeOf(i.item_id))).length;
  const creativity = clamp20((Math.min(1, types.size / 8) * 0.45 + Math.min(1, decor / 4) * 0.4
    + (items.length >= 5 && items.length <= 22 ? 1 : 0.6) * 0.15) * 20);

  const criteria = { functionality, coordination, arrangement, brief: briefFinal, creativity };
  return { total: Object.values(criteria).reduce((a, b) => a + b, 0), criteria };
}

Deno.serve(async (req) => {
  try {
    const base44 = createClientFromRequest(req);
    const user = await base44.auth.me();
    if (!user) return Response.json({ error: 'Unauthorized' }, { status: 401 });

    const body = await req.json();
    const { layers = [], purpose = 'living', brief = null, character_ids = [], project_id = null } = body || {};

    const automated = automatedJudging(layers, purpose, brief);

    // Character judging — each judge is an existing character, judging as themselves.
    const characterScores = [];
    for (const characterId of (character_ids || []).slice(0, 3)) {
      const character = await base44.asServiceRole.entities.Character.get(characterId).catch(() => null);
      if (!character) continue;
      if (character.owner_email && character.owner_email !== user.email && user.role !== 'admin') continue;

      const arrangement = (layers || []).map((l) => {
        const type = typeOf(l.item_id).replace(/_/g, ' ');
        const style = styleOf(l.item_id).replace(/_/g, ' ');
        return `${type} (${style}${l.color ? `, finish ${l.color}` : ''})`;
      }).join('; ');

      const result = await base44.asServiceRole.integrations.Core.InvokeLLM({
        prompt: `You are ${character.name}. Judge this room design honestly, as yourself.

YOUR ESTABLISHED SELF
- Personality: ${character.personality_summary || 'as established'} ${(character.personality_traits || []).join(', ')}
- Preferences: ${character.favorites ? Object.entries(character.favorites).filter(([, v]) => typeof v === 'string' && v).map(([k, v]) => `${k.replace(/_/g, ' ')}: ${v}`).join('; ') || 'not established' : 'not established'}
- Lifestyle: ${character.occupation || 'not established'}; ${character.current_situation || 'as established'}
- Style identity: ${character.style_identity || 'not established'}
- Emotional state right now: ${character.emotional_state || 'calm'}

THE ROOM
Purpose: ${purpose}
Brief: ${brief?.text || 'no brief — a room of their own'}
Pieces: ${arrangement || 'nothing placed'}

Judge from your own taste and life, not from a universal design standard. A room that suits someone else may not suit you, and that is a valid judgement. Be specific about what you actually like or dislike.

Return a score out of 100 and one or two sentences in your own voice.`,
        response_json_schema: {
          type: 'object',
          properties: {
            score: { type: 'number' },
            comment: { type: 'string' },
          },
        },
      }).catch(() => null);

      if (!result) continue;
      characterScores.push({
        character_id: characterId,
        character_name: character.name || character.display_name,
        score: Math.max(0, Math.min(100, Math.round(result.score || 0))),
        comment: result.comment || '',
        judged_at: new Date().toISOString(),
      });
    }

    const characterAverage = characterScores.length
      ? Math.round(characterScores.reduce((sum, c) => sum + c.score, 0) / characterScores.length)
      : null;
    const combined = characterAverage === null
      ? automated.total
      : Math.round((characterAverage + automated.total) / 2);

    if (project_id) {
      const project = await base44.asServiceRole.entities.DesignProject.get(project_id).catch(() => null);
      if (project && (project.owner_email === user.email || user.role === 'admin')) {
        await base44.asServiceRole.entities.DesignProject.update(project_id, {
          automated_score: automated.total,
          automated_criteria: automated.criteria,
          character_scores: characterScores,
          status: 'judged',
          updated_at: new Date().toISOString(),
        });
      }
    }

    return Response.json({
      automated,
      character_scores: characterScores,
      character_average: characterAverage,
      combined_score: combined,
    });
  } catch (error) {
    console.error('[judgeDesignProject]', error);
    return Response.json({ error: error.message }, { status: 500 });
  }
});