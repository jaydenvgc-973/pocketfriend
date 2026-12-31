/**
 * sceneLifeJournal.js
 *
 * Writes the character's Life Journal entry for a completed scene.
 *
 * A scene is something the people in it actually lived through, so when it ends it
 * belongs in their journal exactly like a conversation does — one entry per person who
 * was really there. The entry follows the same standard Pocketfriend already uses when
 * a Story Event ends: a short, personal account of what stood out to that person, never
 * a transcript and never a record of everything that happened.
 *
 * Participation is per person. `presenceWindows` (character_id → { from, to }, message
 * positions recorded by pages/Scene as Who's Here changes) means someone who arrived
 * partway through is never given a firsthand memory of what happened before they got
 * there, and someone who left does not remember what came after.
 *
 * Uses the existing LifeEvent entity, which is what the Life Journal reads, and the
 * existing InvokeLLM narrative capability. No new entity, no new field, no new pipeline.
 *
 * Called once per scene from pages/Scene (sceneJournalDoneRef), on either exit path.
 */

import { base44 } from "@/api/base44Client";
import { queryClientInstance } from "@/lib/query-client";
import { resolveOrCreateConversation } from "@/lib/conversationResolver";
import { describeCharacterIdentity } from "@/lib/characterIdentity";

/**
 * The same entry is carried into the character's Chat as a narrative message, so the moment
 * the user reads their conversation it is already part of what that character remembers.
 * It is written once per occurrence: a retried scene completion finds it already there.
 */
async function writeChatNarrative({ char, narrative, occurredAt, ownerEmail }) {
  const conversationId = await resolveOrCreateConversation({
    characterId: char.id,
    characterName: char.name,
    chatType: "direct",
    ownerEmail,
  });
  if (!conversationId) return null;
  const existing = await base44.entities.Message
    .filter({ conversation_id: conversationId, character_id: char.id, content: narrative }, "-created_date", 1)
    .catch(() => []);
  if ((existing || []).length > 0) return null;
  return base44.entities.Message.create({
    conversation_id: conversationId,
    sender_type: "character",
    character_id: char.id,
    character_name: char.name,
    content: narrative,
    is_narrative: true,
    is_read: false,
    channel: "direct",
    timestamp: occurredAt || new Date().toISOString(),
  }).catch(() => null);
}

function realParticipants(participants = []) {
  const seen = new Set();
  return (participants || []).filter((char) => {
    // A background NPC has no record of its own, so there is nothing to journal for it.
    if (!char?.id || char.isNpc) return false;
    if (seen.has(char.id)) return false;
    seen.add(char.id);
    return true;
  });
}

/**
 * @param {Object}   params
 * @param {Object[]} params.participants     - everyone who took part in the scene
 * @param {Object}   params.location         - { id, name, category }
 * @param {Object[]} params.messages         - the scene's transcript and completed events
 * @param {Object}   params.presenceWindows  - character_id → { from, to } message positions
 * @param {string}   params.userDisplayName  - the user's world name
 * @param {string}   params.ownerEmail       - current user's email
 * @param {string}   params.outcome          - "left_together" | "stayed_behind" | null
 * @param {boolean}  params.userPresent      - false while watching / sent without the user
 * @param {number}   params.fromIndex        - only what has NOT been recorded yet. A scene
 *                                             that is being recorded while it is still going
 *                                             passes the position it last recorded to, so the
 *                                             same experience is never written twice.
 */
export async function writeSceneLifeEvents({
  participants = [],
  location,
  messages = [],
  presenceWindows = null,
  userDisplayName,
  ownerEmail,
  outcome = null,
  userPresent = true,
  fromIndex = 0,
  roster = [],
  characterCursors = null,
}) {
  // Everyone who actually took part in what is being recorded — including people who have
  // since left the scene or are no longer in the current selection. Their record is resolved
  // from the scene's roster when they are no longer part of the current cast.
  const byId = new Map();
  [...(roster || []), ...(participants || [])].forEach((c) => { if (c?.id && !byId.has(c.id)) byId.set(c.id, c); });
  const windowIds = presenceWindows ? Object.keys(presenceWindows) : [];
  const everyone = [
    ...(participants || []),
    ...windowIds
      .filter((id) => !(participants || []).some((p) => p?.id === id))
      .map((id) => byId.get(id))
      .filter(Boolean),
  ];
  const cast = realParticipants(everyone);
  if (!location?.name || cast.length === 0) return { written: 0, writtenIds: [], upTo: 0 };

  // Established events (narrative lines) are the canon of the scene and are kept in full:
  // a moment that mattered early must still be available after much more happened. Talk
  // is context for meaning only — it is never written into the memory.
  const timeline = [];
  (messages || []).forEach((m, index) => {
    // Only what has not already been recorded is written. Everything before this position
    // belongs to an entry that was written when it happened.
    if (index < (Number.isInteger(fromIndex) ? fromIndex : 0)) return;
    const text = String(m?.content || "").trim();
    if (!text) return;
    // Each moment keeps the time it actually happened. Leaving the scene later never
    // becomes the time of an earlier experience.
    const ts = m?.timestamp || m?.created_date || null;
    // A strip activity is a scene event, not something anyone said — it belongs in the
    // journal the same way an established narrative moment does.
    if (m.sender === "narrative" || m.sender === "activity") timeline.push({ index, kind: "event", text, ts });
    else if (m.sender === "user" || m.sender === "character") {
      timeline.push({
        index,
        kind: "talk",
        ts,
        text: `${m.sender === "user" ? (userDisplayName || "the user") : (m.senderName || "Someone")}: ${text}`,
      });
    }
  });
  if (timeline.length === 0) return { written: 0, writtenIds: [], upTo: 0 };

  // Each person's own part of the scene, from when they were present to when they left.
  // A person's participation is every period they were actually there for. Someone who left
  // and came back has more than one, and the time in between is not theirs.
  const periodsOf = (char) => {
    const entry = presenceWindows?.[char.id];
    if (!entry) return null;
    if (Array.isArray(entry?.periods)) return entry.periods;
    if (Number.isInteger(entry?.from) || Number.isInteger(entry?.to)) return [entry];
    return null;
  };

  const parts = cast.map((char) => {
    const periods = periodsOf(char);
    // What has already been written for THIS person. One person's entry succeeding never
    // marks another person's experience as recorded.
    const cursor = Number.isInteger(characterCursors?.[char.id]) ? characterCursors[char.id] : null;
    const floor = Math.max(Number.isInteger(fromIndex) ? fromIndex : 0, cursor ?? 0);
    const total = (messages || []).length;
    const ranges = periods
      ? periods
        .map((p) => ({
          from: Math.max(Number.isInteger(p?.from) ? p.from : 0, floor),
          to: Math.min(Number.isInteger(p?.to) ? p.to : total, total),
        }))
        .filter((r) => r.to > r.from)
      : [{ from: floor, to: total }];
    const mine = timeline.filter((t) => ranges.some((r) => t.index >= r.from && t.index < r.to));
    // The memory is dated by the last moment this person was actually there for — the
    // scene's own occurrence time, not the time the user left the page.
    const timed = mine.filter((t) => t.ts);
    return { char, mine, sig: mine.map((t) => t.index).join(","), occurredAt: timed.length ? timed[timed.length - 1].ts : null };
  });
  // Only people with something of their own to remember are written for. An empty window
  // is not a memory, and nothing is invented to fill it.
  const writing = parts.filter((p) => p.mine.length > 0);
  if (writing.length === 0) return { written: 0, writtenIds: [], upTo: 0 };

  // Identity is read from each person's own record at the moment the entry is written, so a
  // change to a character's gender, birthday or age is respected immediately instead of relying
  // on a copy taken earlier. A record that cannot be read leaves that person's identity
  // unestablished — it is never filled in from their name.
  const identityById = {};
  try {
    const ids = writing.map((p) => p.char.id).filter(Boolean);
    if (ids.length > 0) {
      const rows = await base44.entities.Character.filter({ id: { $in: ids } }).catch(() => []);
      (Array.isArray(rows) ? rows : []).forEach((row) => { if (row?.id) identityById[row.id] = row; });
    }
  } catch (_) {}
  const identityFor = (char) => describeCharacterIdentity({ ...char, ...(identityById[char.id] || {}) });

  const shared = writing.every((p) => p.sig === writing[0].sig);
  const blockFor = (lines) => {
    // Every established event carries the moment it actually happened, so the memory that
    // comes out of it can be dated by that moment instead of by the end of the scene.
    const events = lines.filter((t) => t.kind === "event").map((t) => `[E${t.index}] ${t.text}`);
    const talk = lines.filter((t) => t.kind === "talk").slice(-20).map((t) => t.text);
    return {
      events: events.length > 0 ? events.join("\n") : "Nothing in particular happened — they were in the same place at the same time.",
      talk: talk.length > 0 ? talk.join("\n") : "They barely talked.",
    };
  };

  const sharedBlock = shared ? blockFor(writing[0].mine) : null;
  const sceneBlocks = shared
    ? `WHAT HAPPENED (established events, in order — these already happened)
${sharedBlock.events}

WHAT WAS SAID (context for meaning only — never written down)
${sharedBlock.talk}`
    : `Each person's own part of the scene is listed below. Whatever is not in a person's part, that person did not see or hear.

${writing.map((p) => {
  const b = blockFor(p.mine);
  return `WHAT ${String(p.char.name || "").toUpperCase()} WAS THERE FOR
${b.events}

WHAT ${String(p.char.name || "").toUpperCase()} HEARD
${b.talk}`;
}).join("\n\n")}`;

  const prompt = `A scene has just ended in Pocketfriend. These people lived it, and each keeps a memory of it — the same kind of memory Pocketfriend already writes when a Story Event ends: a short, personal account of what stood out, never a record of everything that happened.

PEOPLE TO WRITE FOR — ESTABLISHED IDENTITY (authoritative)
${writing.map((p) => identityFor(p.char).line).join("\n")}

IDENTITY LOCK — ABSOLUTE:
- Use only the gender and pronouns listed above for each person. A pronoun belongs to the person it is listed for, and to nobody else in the entry.
- Never infer gender or pronouns from a name, nickname, alias, stage name, initials, appearance, occupation or stereotype. Sydney, Cheyenne, Kim, Jamie, Jay, Jordan, Taylor, Morgan, Ashley and MJ belong to people of any gender.
- Where a person's pronouns are not established above, write that person's name and phrase the sentence so no pronoun is needed. Never assign a pronoun set, and never substitute "they" as an assumed preference.
- Missing identity information never interrupts the entry, never appears as a warning in it, and is never filled in by guessing.

WHERE
${location.name}

${sceneBlocks}

Write ONE memory for EACH person above.
- A few sentences, one short paragraph, third person past tense, using that person's own name.
- Name the other people who were there by the name they are known by, the same way people actually remember. "I laid down on the beach with Tommy" — never "with someone". Never hide a known person's name, whoever's account they belong to. Only someone this person has never met or been introduced to stays unnamed.
- SELECTIVE. Keep what mattered to that person, not everything that happened. If the defining moment was a kiss, that is the memory; the talk around it is not worth listing. Never list activities or statements.
- The moment that mattered stays even when much more happened afterwards. Importance is never decided by what came last, or by how much was said.
- When a specific act is what the person remembers, name it plainly. A kiss is a kiss, a hug is a hug, an argument is an argument. Never blur it into vague wording such as "a moment of connection".
- Do not read more into it than happened: a kiss does not create love, commitment, reconciliation, or a change in relationship.
- Never quote or replay the conversation. At most a few words, and only if those words are what stayed.
- Do not invent feelings, promises, arguments or relationship changes that did not happen. If they simply enjoyed each other's company, that is a complete memory.
- No life lesson, no dramatic realization, no psychological analysis.
- Only what this person actually experienced. Never state another person's private feelings as fact.
- People may remember the same moment differently, but nobody contradicts what happened.
${userPresent ? "" : "- The account holder was not there. They take no part in this memory and are not mentioned in it.\n"}
Every established event above is labelled with its own reference, such as [E14]. Say which one the memory is actually about. If it is about several, name the one that mattered most. Never name an event the person was not there for.
Return JSON only, nothing before or after it, exactly this shape:
{"entries":[{"character_id":"the person's id","title":"at most eight words","narrative":"the memory","moment":14}]}
"moment" is the number from that event's [E#] label — the moment this memory is about.`;

  let entries = [];
  try {
    const res = await base44.integrations.Core.InvokeLLM({ prompt });
    // The reply is JSON text; read it tolerantly so a stray wrapper never loses the memory.
    const raw = typeof res === "string" ? res : JSON.stringify(res ?? {});
    const start = raw.indexOf("{");
    const end = raw.lastIndexOf("}");
    let parsed = null;
    if (start !== -1 && end > start) {
      try { parsed = JSON.parse(raw.slice(start, end + 1)); } catch { parsed = null; }
    }
    const list = Array.isArray(parsed?.entries) ? parsed.entries
      : Array.isArray(parsed?.memories) ? parsed.memories
        : Array.isArray(parsed) ? parsed : [];
    entries = list.map((item) => {
      if (typeof item === "string") {
        const [id, title, ...rest] = item.split("|").map((s) => s.trim());
        return { character_id: id, title, narrative: rest.join(" | ") };
      }
      return {
        character_id: item?.character_id || item?.id,
        character_name: item?.character_name || item?.name,
        title: item?.title,
        narrative: item?.narrative || item?.memory || item?.text,
        // The established event this memory is about, named by the model from the scene's
        // own labelled timeline. Its time is the experience's time.
        moment: item?.moment,
      };
    });
  } catch (err) {
    // A failed generation is a failure, not a memory. Nothing is written for it.
    console.error("[sceneLifeJournal] ✗ Scene memory could not be written:", err?.message || err);
  }

  const now = new Date().toISOString();
  const hasTalk = timeline.some((t) => t.kind === "talk");

  const writes = writing.map(({ char, mine, occurredAt }) => {
    const others = cast.filter((c) => c.id !== char.id).map((c) => c.name);
    const remembered = entries.find((e) =>
      e?.character_id === char.id
      || String(e?.character_name || "").trim().toLowerCase() === String(char.name || "").trim().toLowerCase()
    );
    const narrative = String(remembered?.narrative || "").trim();
    // No generated memory means no entry. A generic "was at X with Y" line would claim an
    // experience nobody established, so it is never written in its place.
    if (!narrative) {
      console.warn(`[sceneLifeJournal] No memory generated for ${char.name} — no entry written.`);
      return Promise.resolve(null);
    }

    // The entry is dated by the moment the memory is actually about. The model names the
    // established event it centres on, and that event's own recorded occurrence time is
    // used — so a ride at noon stays at noon, and a later meal keeps its own time, no
    // matter when the user left Scenes.
    const momentRef = Number(remembered?.moment);
    const momentEvent = Number.isFinite(momentRef) ? mine.find((t) => t.index === momentRef && t.ts) : null;

    return base44.entities.LifeEvent.create({
      character_id: char.id,
      character_name: char.name,
      event_type: hasTalk ? "emotional_exchange" : "routine_positive_event",
      valence: "neutral",
      severity: "minor",
      title: (String(remembered?.title || "").trim() || `At ${location.name}${others.length ? ` with ${others.join(", ")}` : ""}`).slice(0, 120),
      description: narrative.slice(0, 800),
      triggered_by: "character_decision",
      evidence_source: "conversation_derived",
      context_tags: ["scene", location.name, ...others],
      systems_updated: ["memory"],
      // The experience's own occurrence time, never the scene-exit time.
      timestamp: momentEvent?.ts || occurredAt || now,
    }).then(async (created) => {
      queryClientInstance.invalidateQueries({ queryKey: ["lifeEvents", char.id] });
      // The journal entry is also what the character brings into Chat — the same words, once.
      await writeChatNarrative({
        char,
        narrative,
        occurredAt: momentEvent?.ts || occurredAt || now,
        ownerEmail,
      });
      queryClientInstance.invalidateQueries({ queryKey: ["conversations"] });
      return created;
    }).catch((err) => {
      console.error(`[sceneLifeJournal] ✗ LifeEvent FAILED for ${char.name} (${char.id}):`, err?.message || err);
      return null;
    });
  });

  const saved = await Promise.all(writes);
  // Only the people whose entry was actually saved are marked as recorded. A failed write
  // stays unrecorded for that person alone, so their experience is picked up next time.
  const savedIds = writing.map((p, i) => (saved[i] ? p.char.id : null)).filter(Boolean);
  return { written: savedIds.length, writtenIds: savedIds, upTo: (messages || []).length };
}