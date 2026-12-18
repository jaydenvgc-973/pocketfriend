import { createClientFromRequest } from 'npm:@base44/sdk@0.8.25';

/**
 * progressSceneRelationships
 *
 * What two people actually did together — in a Scene (joined or observed) or on Character
 * World Phone — is what moves their relationship. This advances the EXISTING character-to-
 * character relationship meters (the same fictional_relationships entries the world list,
 * profiles and scene prompts already read). It never replaces them, never invents a connection
 * that is not there.
 *
 * EACH PERSON JUDGES FOR THEMSELVES. A moment is evaluated once per direction: what A felt
 * toward B is A's own reaction, formed from A's personality, established relationship,
 * memories and circumstances. It is not a shared score, and reciprocal designations never
 * force identical emotional values.
 *
 * SOCIAL PULL AND ROMANTIC INTEREST ARE DISTINCT.
 *   • attraction_level is Social Pull: interpersonal pull toward a person, which grows from
 *     any genuine social connection. It is not sexual or romantic interest.
 *   • romantic_level is this person's own romantic interest. It rises, falls or stays exactly
 *     as it is according to that person's own feelings, experiences and circumstances. Social
 *     Pull is never a gate on romantic development.
 *   • Sexual orientation is never evaluated, changed or inferred unless Social Pull toward
 *     that person has already reached 85. Reaching 85 only PERMITS that evaluation; it never
 *     requires an orientation change, a romantic change or a designation change.
 *
 * ESTABLISHED DESIGNATIONS ARE NEVER REPLACED BY FRIENDSHIP. Family, coworker, classmate,
 * romantic and every other independently established relationship type is preserved. Only a
 * purely friendship-derived label follows the Friendship meter.
 *
 * ── AUTHORIZATION: THE INTERACTION IS WHAT IS VERIFIED ────────────────────────
 * Account ownership decides who may MANUALLY edit a character record. It does not decide
 * whether two characters may develop a relationship through something that actually happened.
 * This function therefore validates the originating interaction, never the caller's ownership
 * of the people in it and never whether they appear in a World Phone contact graph.
 *
 *   • A NAMED INTERACTION. A message id is accepted from any caller — session or autonomous
 *     process — but only after the message itself is verified: real, not excluded from canon,
 *     a two-person exchange of exactly this pair, and (for an autonomous process, which has no
 *     session to appeal to) still the conversation's current interaction. A stale or unrelated
 *     exchange therefore fails.
 *
 *   • A LIVE SCENE, JOINED OR OBSERVED. A signed-in account may advance a moment it took part
 *     in or watched, whoever owns the characters. What is checked is that the moment was real:
 *     the pathway is an established scene pathway, any declared place is a real location, and
 *     the named people were actually in one place together. A participant whose presence was
 *     never recorded is treated as unknown, never as absent — legacy records are not evidence
 *     that someone was elsewhere.
 *
 *   • AN AUTONOMOUS PROCESS with no session must name the interaction it just created. A bare
 *     request with neither a session nor an interaction is refused.
 *
 * ── ONE INTERACTION IS EVALUATED ONCE, FOREVER ───────────────────────────────
 * Duplicate prevention does not live in a bounded list on the character record. Each evaluated
 * direction is recorded in the relationship evaluation ledger, keyed by the interaction's own
 * identity, so an interaction judged long ago is still found after any number of later ones —
 * and a judgement that moved nothing is recorded too, so a retry can never come back later and
 * claim credit. Overlapping runs resolve to a single winner through a claim record.
 *
 * ── WHETHER A WRITE LANDED IS EVIDENCE, NOT AN INFERENCE ─────────────────────
 * Each direction of a relationship carries its own applied_interactions evidence, written INSIDE
 * the same document write as the meter values. There is therefore no window in which the meters
 * moved without the evidence, or the evidence appeared without the meters, and "was this
 * interaction applied?" is answered from that interaction's identity rather than from whatever
 * the meters happen to be now. A later interaction cannot erase the answer while it still matters,
 * and a value that coincidentally matches an earlier one proves nothing.
 *
 * ── CONCURRENT INTERACTIONS KEEP THEIR OWN PROGRESSION ───────────────────────
 * The verdict is fixed, but it is always applied to the meters as they stand at the moment of the
 * write, and each write is read back. If a competing write replaced it, the verdict is applied
 * again on the newer values — so a legitimate interaction is neither lost to a competing one nor
 * applied twice.
 */

const BOUND = 6;
const SOCIAL_PULL_ORIENTATION_THRESHOLD = 85;

const clamp = (value, min = 0, max = 100) => Math.max(min, Math.min(max, Math.round(value)));
const num = (value, fallback) => (Number.isFinite(Number(value)) ? Number(value) : fallback);

const FRIENDSHIP_DESIGNATIONS = [
  [92, 'best friend'], [80, 'close friend'], [65, 'friend'], [50, 'friendly'],
  [30, 'acquaintance'], [15, 'someone they have met'], [0, 'stranger'],
];
const designationFor = (friendship) => (FRIENDSHIP_DESIGNATIONS.find(([min]) => friendship >= min) || [0, 'stranger'])[1];

/** Labels that are only ever a reading of the Friendship meter — safe to follow it. */
const FRIENDSHIP_DERIVED = new Set([
  'stranger', 'acquaintance', 'friendly', 'friend', 'close friend', 'best friend',
  'someone they have met',
]);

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

/** A person who takes part in the world's relationships. Deceased people take no part. */
const isParticipant = (c) => !!c
  && c.status !== 'deceased'
  && c.life_status !== 'deceased'
  && c.is_sitter !== true;

/** A disposable fixture a test created for itself is never bonded to an actual character. */
const isDisposableFixture = (c) => c?.is_disposable === true || !!c?.test_fixture_origin;

/** The two people a real exchange actually involves. */
function pairOf(message) {
  return [...new Set([
    ...(Array.isArray(message?.participant_character_ids) ? message.participant_character_ids : []),
    message?.sender_character_id,
    message?.receiver_character_id,
  ].filter(Boolean))];
}

/** A message that is a real, usable two-person exchange between exactly this pair. */
async function verifyMessage(db, { messageId, ids, requireCurrent }) {
  const found = await db.entities.Message.filter({ id: messageId }, null, 1).catch(() => null);
  const message = Array.isArray(found) ? found[0] : null;
  if (!message) return { ok: false, reason: 'referenced_interaction_not_found' };
  if (message.canon_excluded === true || message.recovery_signal === true) {
    return { ok: false, reason: 'referenced_interaction_not_valid' };
  }
  const pair = pairOf(message);
  if (pair.length !== 2) return { ok: false, reason: 'referenced_interaction_has_no_pair' };
  if (ids.length !== 2 || !ids.every((id) => pair.includes(id))) {
    return { ok: false, reason: 'participants_do_not_match_interaction' };
  }
  if (requireCurrent && message.conversation_id) {
    const latest = await db.entities.Message
      .filter({ conversation_id: message.conversation_id }, '-timestamp', 1)
      .catch(() => []);
    const current = Array.isArray(latest) ? latest[0] : null;
    if (!current || current.id !== message.id) {
      return { ok: false, reason: 'referenced_interaction_is_not_current' };
    }
  }
  return { ok: true };
}

// The identity of an interaction is never derived here. It arrives with the interaction.

/** The established scene pathways a live interaction can arrive from. */
const SCENE_SOURCES = new Set(['scene', 'observe', 'scene_moment']);

/**
 * AUTHORIZATION — see the header. Ownership is never the question. The interaction is.
 * `participants` are the loaded character records, used only to confirm that the people named
 * were actually in one place together.
 */
async function authorize({ db, user, ids, messageId, source, locationId, participants }) {
  // ── A NAMED INTERACTION ─────────────────────────────────────────────────────
  // Accepted from any caller, but only when the message itself holds up.
  if (messageId) {
    const verified = await verifyMessage(db, { messageId, ids, requireCurrent: !user });
    if (!verified.ok) return verified;
    return { ok: true, basis: `${user ? 'account' : 'autonomous'}_verified_interaction:${source || 'unspecified'}` };
  }

  // ── AN AUTONOMOUS PROCESS WITH NO SESSION ───────────────────────────────────
  if (!user) {
    return {
      ok: false,
      reason: 'unverified_internal_call',
      detail: 'An internal call must name the message it is advancing.',
    };
  }

  // ── A LIVE SCENE, JOINED OR OBSERVED ────────────────────────────────────────
  const pathway = String(source || '').trim().toLowerCase();
  if (!SCENE_SOURCES.has(pathway)) {
    return {
      ok: false,
      reason: 'unrecognized_interaction_source',
      detail: 'A signed-in call without an interaction must come from an established scene pathway.',
    };
  }

  const declaredPlace = String(locationId || '').trim();
  if (declaredPlace) {
    const place = await db.entities.LocationReference.filter({ id: declaredPlace }, null, 1).catch(() => null);
    if (place === null) return { ok: false, reason: 'interaction_place_unverifiable' };
    if (!Array.isArray(place) || place.length === 0) return { ok: false, reason: 'interaction_place_not_found' };
  }

  const resolvedPlaces = (participants || [])
    .map((c) => String(c?.resolved_current_location_id || '').trim())
    .filter(Boolean);

  // A participant whose presence was never recorded is unknown, never absent. Legacy records
  // are grandfathered: missing presence metadata is not evidence that someone was elsewhere.
  const unknownPresence = resolvedPlaces.length < (participants || []).length;

  let together;
  if (declaredPlace) {
    together = resolvedPlaces.includes(declaredPlace) || unknownPresence;
  } else {
    const counts = new Map();
    for (const place of resolvedPlaces) counts.set(place, (counts.get(place) || 0) + 1);
    together = [...counts.values()].some((n) => n >= 2) || unknownPresence;
  }

  if (!together) {
    return {
      ok: false,
      reason: 'participants_were_not_together',
      detail: 'The named people were not in one place together, so there was no interaction to advance.',
    };
  }

  return { ok: true, basis: declaredPlace ? 'scene_presence' : 'shared_presence' };
}

// ── DUPLICATE EVALUATION LEDGER ───────────────────────────────────────────────
// The ledger, not a bounded list, is the authority. One record per direction per interaction,
// kept forever, so an interaction judged long ago is still found after any number of later
// ones. It grows by one small record per judgement and never touches the character record.
const LEDGER = 'RelationshipEvaluationLedger';

// A claim older than this was left behind by an interrupted run. It is recoverable, never final.
const CLAIM_STALE_MS = 10 * 60 * 1000;
const FINAL_OUTCOMES = new Set(['changed', 'unchanged']);

async function ledgerRows(db, sourceId, targetId, eventId) {
  const rows = await db.entities.RelationshipEvaluationLedger.filter({
    source_character_id: sourceId,
    target_character_id: targetId,
    event_id: eventId,
  }, 'created_date', 10);
  return rows || [];
}

/**
 * The winner among simultaneous claims, chosen deterministically from the claim tokens rather
 * than from the order the records happened to be written in.
 */
function winnerOf(rows, token) {
  const pending = rows.filter((r) => r.outcome === 'pending');
  if (!pending.length) return null;
  const sorted = pending
    .slice()
    .sort((a, b) => String(a.claim_token || '').localeCompare(String(b.claim_token || '')));
  return sorted[0].claim_token === token ? sorted[0] : null;
}

/**
 * Claim the right to judge this direction of this interaction.
 *
 *   { claimed: true, claimId }   — this run may write
 *   { claimed: false, final: true } — already judged (changed or unchanged); never again
 *   { claimed: false, busy: true }  — a live run holds it
 *
 * A pending claim left by an interrupted run is recoverable once it is stale, so an unfinished
 * legitimate evaluation is never permanently lost. Ordering between simultaneous records is
 * resolved from their claim tokens, and the completion marker on the relationship itself is the
 * guarantee that nothing is applied twice even if two runs both believe they may write.
 */
async function claimEvaluation(db, { sourceId, targetId, eventId, source }) {
  try {
    const token = `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
    const now = new Date().toISOString();

    const existing = await ledgerRows(db, sourceId, targetId, eventId);
    if (existing.some((r) => FINAL_OUTCOMES.has(r.outcome))) {
      return { ok: true, claimed: false, final: true };
    }

    if (existing.length === 0) {
      const created = await db.entities.RelationshipEvaluationLedger.create({
        source_character_id: sourceId,
        target_character_id: targetId,
        event_id: eventId,
        interaction_source: source || '',
        outcome: 'pending',
        claim_token: token,
        evaluated_at: now,
      });
      const after = await ledgerRows(db, sourceId, targetId, eventId);
      const rows = after.length ? after : [created];
      const won = winnerOf(rows, token);
      return won
        ? { ok: true, claimed: true, claimId: won.id, row: won, sourceId, targetId, eventId, takeover: false }
        : { ok: true, claimed: false, busy: true };
    }

    // Pending claims only: take over the oldest one that has gone stale.
    const stale = existing
      .filter((r) => r.outcome === 'pending' && (Date.now() - new Date(r.evaluated_at || r.created_date).getTime()) > CLAIM_STALE_MS)
      .sort((a, b) => new Date(a.evaluated_at || a.created_date) - new Date(b.evaluated_at || b.created_date));
    if (!stale.length) return { ok: true, claimed: false, busy: true };

    await db.entities.RelationshipEvaluationLedger.update(stale[0].id, { claim_token: token, evaluated_at: now });
    const after = await ledgerRows(db, sourceId, targetId, eventId);
    const won = winnerOf(after, token);
    // A takeover is a recovery: the row may carry an intent left by the run that died, and that
    // intent is what decides whether its write already happened.
    return won
      ? { ok: true, claimed: true, claimId: won.id, row: won, sourceId, targetId, eventId, takeover: true }
      : { ok: true, claimed: false, busy: true };
  } catch (err) {
    return { ok: false, error: err?.message };
  }
}

// ── DURABLE APPLICATION EVIDENCE ──────────────────────────────────────────────
// The meters of one direction, in the shape they are stored, kept for the audit snapshot.
function metersOf(rel) {
  const r = rel || {};
  return {
    friendship: num(r.friendship_level, 25),
    trust: num(r.trust_level, 25),
    respect: num(r.respect_level, 50),
    social_pull: num(r.attraction_level, 0),
    romantic: num(r.romantic_level, 0),
    tension: num(r.tension_level, 0),
    familiarity: num(r.familiarity_level, 20),
  };
}

// How many applied interactions one direction keeps as proof. Bounded on purpose: the evidence
// never grows without limit, and recovery never depends on a value that a later interaction
// could coincidentally reproduce.
const EVIDENCE_RING = 12;

/**
 * The applied-interaction evidence carried by one direction of a relationship.
 *
 * These entries are written INSIDE the same document write as the meter values. There is
 * therefore no window in which the meters moved without the evidence, or the evidence appeared
 * without the meters — which is what makes "was this specific interaction applied?" answerable
 * after an interruption instead of inferred from whatever the meters happen to be now.
 */
function appliedEvidenceOf(rel) {
  return Array.isArray(rel?.applied_interactions) ? rel.applied_interactions.filter(Boolean) : [];
}

/** Was THIS interaction applied to THIS direction? Answered from identity, never from values. */
function wasApplied(rel, eventId) {
  return appliedEvidenceOf(rel).some((e) => e.event_id === eventId);
}

/** The evidence ring with this interaction at its head, bounded. */
function withAppliedEvidence(rel, entry) {
  return [entry, ...appliedEvidenceOf(rel).filter((e) => e.event_id !== entry.event_id)]
    .slice(0, EVIDENCE_RING);
}

/**
 * Record the direction's final outcome and close every other pending claim for the same
 * interaction and direction, so a completed evaluation leaves no stale claim behind for a later
 * run to take over. `applied_at` is written only when the relationship write actually succeeded.
 */
async function completeEvaluation(db, { claim, outcome, applied, snapshot, resolution }) {
  if (!claim?.claimId) return;
  const now = new Date().toISOString();
  const patch = {
    outcome,
    ...(outcome === 'pending' ? {} : { completed_at: now }),
    ...(applied ? { applied_at: now, applied_snapshot: snapshot || null } : {}),
    ...(resolution ? { recovery_resolution: resolution } : {}),
  };
  await db.entities.RelationshipEvaluationLedger
    .update(claim.claimId, patch)
    .catch((err) => console.warn('[progressSceneRelationships] ledger outcome write failed:', err?.message));

  if (outcome === 'pending') return;
  try {
    const rows = await ledgerRows(db, claim.sourceId, claim.targetId, claim.eventId);
    for (const row of rows) {
      if (row.id === claim.claimId || row.outcome !== 'pending') continue;
      await db.entities.RelationshipEvaluationLedger
        .update(row.id, { outcome, completed_at: now })
        .catch(() => {});
    }
  } catch (err) {
    console.warn('[progressSceneRelationships] sibling claim closure failed:', err?.message);
  }
}

Deno.serve(async (req) => {
  try {
    const base44 = createClientFromRequest(req);
    // Works from a signed-in session and from another backend function's call (scheduled
    // beats, World Phone continuation), where there is no user token.
    const user = await base44.auth.me().catch(() => null);

    const body = await req.json().catch(() => ({}));
    const ids = Array.isArray(body?.character_ids) ? [...new Set(body.character_ids.filter(Boolean))] : [];
    const summary = String(body?.summary || '').trim();
    const source = String(body?.source || '').trim();
    const messageId = String(body?.message_id || '').trim();
    const locationId = String(body?.location_id || '').trim();
    if (ids.length < 2 || !summary) {
      return Response.json({ success: true, updated: [], reason: 'nothing_to_advance' });
    }

    // ONE INTERACTION, ONE IDENTITY.
    // The identity is established by whatever originated the interaction and carried here. It is
    // never re-derived from the summary, the participants or the location: two separate
    // interactions that read identically must stay separate, and a retry of one interaction must
    // keep its own identity even after its summary was regenerated.
    const eventId = String(body?.event_id || '').trim() || messageId;
    if (!eventId) {
      return Response.json({
        success: false,
        error: 'This interaction carries no identity, so it cannot be judged without risking duplicate progression.',
        reason: 'missing_interaction_identity',
      }, { status: 400 });
    }

    const db = base44.asServiceRole;

    // ── PARTICIPANTS ──────────────────────────────────────────────────────────
    const loaded = [];
    for (const id of ids.slice(0, 6)) {
      const found = await db.entities.Character.filter({ id }, null, 1).catch(() => []);
      if (found?.[0]) loaded.push(found[0]);
    }
    if (loaded.length < 2) return Response.json({ success: true, updated: [], reason: 'not_enough_participants' });

    // ── AUTHORIZATION ─────────────────────────────────────────────────────────
    const auth = await authorize({ db, user, ids, messageId, source, locationId, participants: loaded });
    if (!auth.ok) {
      console.warn(`[progressSceneRelationships] DENIED | ${auth.reason} | ids=${ids.join(',')}`);
      return Response.json({ success: false, error: 'Not authorized to advance this interaction.', reason: auth.reason }, { status: 403 });
    }

    // Every unordered pair of people who were actually in this moment.
    const pairs = [];
    for (let i = 0; i < loaded.length; i += 1) {
      for (let j = i + 1; j < loaded.length; j += 1) {
        const a = loaded[i];
        const b = loaded[j];
        if (!isParticipant(a) || !isParticipant(b)) continue;
        // A disposable test character never forms a bond with an actual character.
        if (isDisposableFixture(a) !== isDisposableFixture(b)) continue;
        pairs.push({ a, b });
      }
    }
    if (!pairs.length) return Response.json({ success: true, updated: [], reason: 'no_eligible_pairs' });

    const existingBetween = (x, y) => (x.fictional_relationships || []).find((r) => r.related_character_id === y.id) || null;

    // What each person already feels toward the other, plus who they are. Each direction is
    // its own judgement — the readout never merges the two into one shared score.
    const readoutFor = (self, other) => {
      const rel = existingBetween(self, other);
      const selfView = `${self.name} — personality: ${String(self.personality_summary || self.communication_style || 'not recorded').slice(0, 300)} | about ${other.name}: relationship ${rel?.relationship_type || 'none recorded'}, friendship ${num(rel?.friendship_level, 25)}, trust ${num(rel?.trust_level, 25)}, respect ${num(rel?.respect_level, 50)}, social pull ${num(rel?.attraction_level, 0)}, romantic ${num(rel?.romantic_level, 0)}, tension ${num(rel?.tension_level, 0)}`;
      return selfView;
    };
    const readout = pairs.map(({ a, b }) => `${readoutFor(a, b)}\n  ${readoutFor(b, a)}`).join('\n');

    let judged = [];
    try {
      const res = await db.integrations.Core.InvokeLLM({
        prompt: `Two or more people just shared a moment. Decide, SEPARATELY FOR EACH PERSON, how much that moment actually changed how that person feels about the other.

What happened:
${summary}

Where: ${String(body?.location_name || 'not stated')}

Who they are and what each currently feels:
${readout}

Rules:
- Judge each direction on its own. What ${pairs[0].a.name} felt is not what ${pairs[0].b.name} felt. Do not copy one person's reaction onto the other, do not assume a feeling is mutual, and never give two people the same numbers merely because they shared the moment. One person may be moved while the other feels nothing; one may soften while the other hardens.
- Base each reaction on that person's own personality, established relationship, history and what they actually did or heard here. A guarded person may warm slowly; a direct person may react plainly; someone already hurt may harden.
- Judge ONLY from what is written above. Do not assume warmth, intimacy or conflict that did not happen.
- A small, ordinary moment moves a meter by 0 to 2 points. A genuinely meaningful one moves it by 3 to ${BOUND}. Nothing may exceed ${BOUND}. Nothing must increase: 0 is a valid and common answer.
- An argument lowers trust and raises tension. Kindness raises friendship and trust. A neutral exchange may change nothing at all — return 0 for every value.
- Respect moves only when someone's competence, integrity or character was actually shown.
- "social_pull" is how drawn this person is to the other as a person — socially and personally. It can grow from any genuine connection (interest, ease, admiration, enjoying someone's company). It is NOT sexual or romantic interest. It is not driven by the other person's gender, and anyone's sexual orientation has only a very small influence on how it develops.
- "romantic" is this person's own romantic interest in the other. Social pull is NOT a requirement for romantic feeling: a person whose social pull is low may still develop, lose or keep romantic feelings, and a high social pull never creates them. Romantic interest may rise, fall or stay exactly as it is according to this person's own feelings, established romantic history and what actually happened here. If nothing genuinely romantic happened, return 0.
- Sexual orientation is never evaluated, changed, inferred or mentioned for a person whose social pull toward the other is below ${SOCIAL_PULL_ORIENTATION_THRESHOLD}. At or above ${SOCIAL_PULL_ORIENTATION_THRESHOLD} such an evaluation is permitted, never required — and it never requires a change of orientation, romantic interest or relationship designation.
- Never assign a negative change from mere silence or from an activity with no emotional content.
- Use the exact names given above. One entry per person per pair.

Return one entry for each person, about the other person.`,
        response_json_schema: {
          type: 'object',
          properties: {
            judgements: {
              type: 'array',
              items: {
                type: 'object',
                properties: {
                  character: { type: 'string' },
                  about: { type: 'string' },
                  friendship: { type: 'number' },
                  trust: { type: 'number' },
                  respect: { type: 'number' },
                  social_pull: { type: 'number' },
                  romantic: { type: 'number' },
                  tension: { type: 'number' },
                  what_changed: { type: 'string' },
                },
                required: ['character', 'about'],
              },
            },
          },
          required: ['judgements'],
        },
      });
      judged = Array.isArray(res?.judgements) ? res.judgements : [];
    } catch (err) {
      console.warn('[progressSceneRelationships] judgement failed:', err?.message);
      return Response.json({ success: false, error: 'The moment could not be judged.' }, { status: 500 });
    }

    const bounded = (v) => Math.max(-BOUND, Math.min(BOUND, num(v, 0)));
    const updated = [];
    const now = new Date().toISOString();

    for (const pair of pairs) {
      for (const [self, other] of [[pair.a, pair.b], [pair.b, pair.a]]) {
        const entry = judged.find((j) => {
          const who = String(j?.character || '').trim().toLowerCase();
          const about = String(j?.about || '').trim().toLowerCase();
          return who === String(self.name || '').trim().toLowerCase()
            && about === String(other.name || '').trim().toLowerCase();
        });
        if (!entry) continue;

        // ── THIS INTERACTION, THIS DIRECTION, ONCE ──────────────────────────────
        // The ledger holds every evaluated interaction forever, so an interaction judged long
        // ago is found even after any number of later ones.
        const claim = await claimEvaluation(db, { sourceId: self.id, targetId: other.id, eventId, source });
        if (!claim.ok) {
          console.warn(`[progressSceneRelationships] ledger unavailable — ${self.name} not advanced:`, claim.error);
          continue;
        }
        // Already judged, in either direction of outcome: never judged again.
        if (claim.final) continue;
        // A live run holds it. It is not lost — if that run dies, the claim goes stale and is
        // recovered on a later pass.
        if (!claim.claimed) continue;

        // Re-read immediately before writing so nothing written meanwhile is lost.
        const freshArr = await db.entities.Character.filter({ id: self.id }, null, 1).catch(() => []);
        const fresh = freshArr?.[0];
        if (!fresh) {
          // The record could not be read. The claim stays pending, so the evaluation remains
          // completable rather than being silently treated as done.
          await completeEvaluation(db, { claim, outcome: 'pending' });
          continue;
        }

        const rels = fresh.fictional_relationships || [];
        const index = rels.findIndex((r) => r.related_character_id === other.id);
        // A connection that was never recorded begins where a new acquaintance honestly is.
        const base = index === -1
          ? {
              person_name: other.name,
              related_character_id: other.id,
              relationship_type: 'acquaintance',
              source: 'autonomous_progression',
              detected_at: now,
              friendship_level: 25,
              trust_level: 25,
              respect_level: 50,
              attraction_level: 0,
              romantic_level: 0,
              tension_level: 0,
              familiarity_level: 20,
              is_family: false,
            }
          : rels[index];

        // ── WAS THIS INTERACTION ALREADY APPLIED? ───────────────────────────────
        // Answered from this direction's own record of applied interactions — identity, never
        // meter values. This covers every interruption point:
        //   • before the write      → no evidence, so it is applied now, once;
        //   • during the write      → the document write is atomic, so it landed with its
        //                             evidence or it did not land at all;
        //   • after the write, before the ledger was completed → evidence present, so the
        //                             ledger is completed without applying a second time;
        //   • after later legitimate interactions → the evidence ring still holds this
        //                             interaction, so it is neither re-applied nor lost.
        if (wasApplied(base, eventId)) {
          await completeEvaluation(db, {
            claim,
            outcome: 'changed',
            applied: true,
            snapshot: metersOf(base),
            resolution: 'applied_confirmed_by_write_evidence',
          });
          continue;
        }

        const deltas = {
          friendship: bounded(entry.friendship),
          trust: bounded(entry.trust),
          respect: bounded(entry.respect),
          social_pull: bounded(entry.social_pull),
          tension: bounded(entry.tension),
        };

        // ROMANTIC INTEREST IS ITS OWN DIMENSION. It moves on this person's own feelings and
        // circumstances — never gated by, and never created by, a Social Pull value.
        const romanticDelta = bounded(entry.romantic);

        const changed = [...Object.values(deltas), romanticDelta].some((d) => d !== 0);

        if (!changed) {
          // The interaction WAS judged and moved nothing. Recording that is what stops a retry
          // from coming back later and claiming credit for it.
          await completeEvaluation(db, { claim, outcome: 'unchanged' });
          continue;
        }

        const note = String(entry.what_changed || '').trim();

        /**
         * Build the next state of this direction from a FRESH read.
         *
         * The verdict for this interaction is fixed, but the meters it is added to are always the
         * current ones — so a competing legitimate interaction is never overwritten by a stale
         * base, and this interaction's own progression is never lost to one either.
         */
        const buildNext = (from, isNew) => {
          const at = new Date().toISOString();
          const source = isNew ? base : from;
          const friendship = clamp(num(source.friendship_level, 25) + deltas.friendship);
          const trust = clamp(num(source.trust_level, 25) + deltas.trust);
          const respect = clamp(num(source.respect_level, 50) + deltas.respect);
          const socialPull = clamp(num(source.attraction_level, 0) + deltas.social_pull);
          const romantic = clamp(num(source.romantic_level, 0) + romanticDelta);
          const tension = clamp(num(source.tension_level, 0) + deltas.tension);
          const familiarity = clamp(num(source.familiarity_level, 20) + (deltas.friendship > 0 ? 1 : 0));

          const next = {
            ...source,
            friendship_level: friendship,
            trust_level: trust,
            respect_level: respect,
            attraction_level: socialPull,
            romantic_level: romantic,
            tension_level: tension,
            familiarity_level: familiarity,
            last_interaction_summary: note || String(body?.location_name || '') || source.last_interaction_summary || '',
            last_interaction_at: at,
            last_evaluated_event_id: eventId,
            write_revision: num(source.write_revision, 0) + 1,
            // The durable evidence, written in the same operation as the values above.
            applied_interactions: withAppliedEvidence(source, {
              event_id: eventId,
              at,
              deltas: { ...deltas, romantic: romanticDelta },
              meters_after: {
                friendship,
                trust,
                respect,
                social_pull: socialPull,
                romantic,
                tension,
                familiarity,
              },
            }),
          };

          // A designation that was independently established (family, coworker, classmate,
          // romantic, and every other type) is preserved. Only a purely friendship-derived
          // label follows the Friendship meter.
          const establishedType = String(source.relationship_type || '').trim().toLowerCase();
          const establishedDesignation = String(source.designation || '').trim().toLowerCase();
          const followsFriendship = !source.designation
            || FRIENDSHIP_DERIVED.has(establishedType)
            || FRIENDSHIP_DERIVED.has(establishedDesignation);
          next.designation = followsFriendship ? designationFor(friendship) : source.designation;

          if (isFamily(next.relationship_type)) {
            next.label_from_target_perspective = reciprocalLabel(next.relationship_type, other.gender);
            next.is_family = true;
          }
          return next;
        };

        // ── COORDINATED WRITE ───────────────────────────────────────────────────
        // Separate legitimate interactions each keep their own progression. A write is accepted
        // only once this direction's own record shows it survived: if a competing write replaced
        // it, this interaction's verdict is applied again on top of the newer values, so nothing
        // is lost and nothing is applied twice.
        let applied = false;
        let clobbered = false;
        let finalNext = null;

        for (let attempt = 0; attempt < 3 && !applied; attempt += 1) {
          const read = attempt === 0
            ? [fresh]
            : await db.entities.Character.filter({ id: self.id }, null, 1).catch(() => []);
          const current = read?.[0];
          if (!current) break;

          const currentRels = current.fictional_relationships || [];
          const currentIndex = currentRels.findIndex((r) => r.related_character_id === other.id);
          const currentBase = currentIndex === -1 ? base : currentRels[currentIndex];

          // Already applied by a competing attempt or an earlier run: nothing to add.
          if (wasApplied(currentBase, eventId)) {
            applied = true;
            finalNext = currentBase;
            break;
          }

          const nextEntry = buildNext(currentBase, currentIndex === -1);
          const nextRels = currentIndex === -1
            ? [...currentRels, nextEntry]
            : currentRels.map((r, i) => (i === currentIndex ? nextEntry : r));

          try {
            await db.entities.Character.update(self.id, { fictional_relationships: nextRels });
          } catch (err) {
            console.warn('[progressSceneRelationships] write failed:', self.name, err?.message);
            break;
          }

          // Read back: did THIS write survive, and is its evidence present?
          const verify = await db.entities.Character.filter({ id: self.id }, null, 1).catch(() => []);
          const verifyRel = (verify?.[0]?.fictional_relationships || [])
            .find((r) => r.related_character_id === other.id);

          if (wasApplied(verifyRel, eventId)) {
            applied = true;
            finalNext = verifyRel;
          } else {
            // A competing write replaced this one, so its meters were built without it. The
            // verdict is applied again on the newer values rather than being dropped.
            clobbered = true;
          }
        }

        // A write that could not be confirmed leaves the claim PENDING, never changed: the
        // evaluation stays completable, and the evidence ring decides on the next attempt
        // whether it needs applying at all.
        await completeEvaluation(db, {
          claim,
          outcome: applied ? 'changed' : 'pending',
          applied,
          snapshot: applied ? metersOf(finalNext) : null,
          resolution: applied && clobbered ? 'clobbered_and_reapplied' : null,
        });
        if (!applied) continue;

        updated.push({
          character: self.name,
          with: other.name,
          designation: finalNext?.designation,
          social_pull: finalNext?.attraction_level,
          romantic: finalNext?.romantic_level,
          deltas: { ...deltas, romantic: romanticDelta },
        });
      }
    }

    return Response.json({
      success: true,
      updated,
      authorization: auth.basis,
      event_id: eventId,
      requested_by: user?.email || 'system',
    });
  } catch (error) {
    console.error('[progressSceneRelationships]', error?.message);
    return Response.json({ success: false, error: error?.message }, { status: 500 });
  }
});