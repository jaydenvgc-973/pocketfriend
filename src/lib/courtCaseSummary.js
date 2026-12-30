import { base44 } from "@/api/base44Client";

/**
 * courtCaseSummary.js — WHAT ACTUALLY HAPPENED IN THIS PROCEEDING.
 *
 * A case file carries a narrative summary of the proceeding itself: what each side argued,
 * what evidence was introduced and what it showed, who testified and what they said, which
 * admissions, contradictions and revelations came out, what was objected to and how the
 * court ruled, what was decided, and where the case stopped.
 *
 * The material it is written from is the courtroom's own record: the messages the room
 * actually produced while this case was running — the user's directions, the characters'
 * statements, testimony and exchanges, and the narration of what took place.
 *
 * A proceeding is summarised in full. A long case is divided into portions purely so each can
 * be processed, and every portion's developments are kept and combined: the beginning of a
 * case is as much a part of it as its conclusion. Nothing is discarded and nothing is
 * invented. A case continued from a pause carries the account of its earlier sessions, so the
 * file reads as one case.
 */

// A processing portion, not a limit on what is kept: every portion of the proceeding is
// summarised and all of them are combined into the case's account.
const PORTION_CHARS = 9000;

const TEXT_SCHEMA = {
  type: "object",
  properties: { text: { type: "string" } },
  required: ["text"],
};

/**
 * The case's own description. A paused case that is continued shows its earlier-proceedings
 * summary in the setup's description field; that text is the summary, not the case, so it is
 * kept out of the description and carried as the summary instead.
 */
export function originalCaseDescription(courtCase) {
  return String(courtCase?.description || "").split("\n\nWhat happened in earlier proceedings:")[0].trim();
}

/**
 * The courtroom's actual exchanges for this case, as readable lines. A system notice is not
 * something the room lived through, and anything said before the case began belongs to the
 * visit rather than to the proceeding. The whole record is kept.
 */
export function courtCaseTranscript(courtCase, messages = []) {
  const startedAt = courtCase?.started_at ? new Date(courtCase.started_at).getTime() : NaN;
  const lines = [];
  (messages || []).forEach((m) => {
    const text = String(m?.content || "").trim();
    if (!text) return;
    if (m.is_canon_event === false) return;
    if (Number.isFinite(startedAt)) {
      const at = new Date(m.timestamp).getTime();
      if (Number.isFinite(at) && at < startedAt) return;
    }
    if (m.sender === "character") {
      lines.push(`${m.character_name || m.played_as_character_name || "A person in the room"}: ${text}`);
      return;
    }
    if (m.sender === "user") {
      lines.push(`${m.played_as_character_name || "The user"}: ${text}`);
      return;
    }
    lines.push(text);
  });
  return lines.join("\n");
}

/** The record split into processable portions at line boundaries — never truncated. */
function portionText(text, size = PORTION_CHARS) {
  const chunks = [];
  let current = "";
  String(text || "").split("\n").forEach((line) => {
    if (current && current.length + line.length + 1 > size) {
      chunks.push(current);
      current = "";
    }
    current = current ? `${current}\n${line}` : line;
    // A single unbroken line is still carried in full, in consecutive parts.
    while (current.length > size) {
      chunks.push(current.slice(0, size));
      current = current.slice(size);
    }
  });
  if (current) chunks.push(current);
  return chunks;
}

/** One model call, retried once. An empty answer is never treated as an answer. */
async function ask(prompt) {
  for (let attempt = 0; attempt < 2; attempt += 1) {
    try {
      const res = await base44.integrations.Core.InvokeLLM({ prompt, response_json_schema: TEXT_SCHEMA });
      const text = String(res?.text || "").trim();
      if (text) return text;
    } catch {
      // Retried once; a second failure is reported to the caller as a failure.
    }
  }
  return "";
}

function portionPrompt(courtCase, portion, index, total) {
  return `You are the clerk of the court, recording what happened in a proceeding for the case file.

THE CASE, as it was recorded when it opened:
${originalCaseDescription(courtCase) || "(no description was recorded)"}

THIS IS PORTION ${index} OF ${total} OF THE COURTROOM RECORD — the record has been divided only so each part can be read, and every part is being recorded:
${portion}

Record every substantive development in THIS PORTION, in order:
- What each side claimed and argued, and who argued it.
- Evidence introduced or offered, and what it demonstrated or failed to establish.
- Witness testimony: who testified and what they said.
- Admissions, contradictions, revelations, challenges and disputes between the parties.
- Objections made and how the court ruled on them.
- Significant exchanges or disruptions in the room.
- Decisions made, and anything left undecided.

RULES:
- Only what this portion actually shows. Never invent testimony, evidence, exhibits, rulings, decisions, names or developments. If something did not happen here, it is not in your record of it.
- Plain prose, past tense. Do not quote dialogue at length and do not reproduce the whole exchange; record what was said and what it meant for the case.
- Do not list courtroom activities, buttons, steps or stages, and do not count how often something was done.
- Write as much as this portion's substance requires. A dense portion deserves a full account; a quiet one deserves a short one.
- Do not summarise the case as a whole — record only this portion.

Return JSON with a single field "text" holding that record.`;
}

function mergePrompt(parts) {
  return `You are the clerk of the court. These are consecutive accounts of one proceeding, recorded portion by portion.

${parts.map((part, i) => `--- ACCOUNT ${i + 1} ---\n${part}`).join("\n\n")}

Combine them into one account of the proceeding, in the order the events happened.

RULES:
- Keep every substantive development from every account: the arguments, the evidence and what it showed, the testimony, the admissions, contradictions and challenges, the objections and rulings, the disruptions, the decisions and what remains outstanding.
- Drop nothing substantive. Do not compress away an early development because a later one seems more important.
- Never invent anything, and never add a development that is not in these accounts.
- Plain prose, past tense, as long as the material requires.
- Do not list activities, steps or stages.

Return JSON with a single field "text" holding the combined account.`;
}

function finalPrompt(courtCase, prior, account) {
  return `You are the clerk of the court. You are writing the case-file narrative summary of a proceeding — the account a judge, an attorney or a reporter would read to know what actually happened in this room and where the case stands.

THE CASE, as it was recorded when it opened:
${originalCaseDescription(courtCase) || "(no description was recorded)"}

${prior ? `THE ACCOUNT OF EARLIER SESSIONS OF THIS SAME CASE:\n${prior}\n\n` : ""}WHAT HAPPENED IN THE COURTROOM IN THIS SESSION (recorded from the record itself, portion by portion):
${account}

Write the narrative summary of the case now, following every rule below.

WHAT IT MUST PRESERVE, wherever the record actually shows it:
- What each side claimed and argued, and who argued it.
- Evidence introduced or offered, and what it demonstrated or failed to establish.
- Witness testimony: who testified and what they said.
- Significant admissions, contradictions, revelations and challenges between the parties.
- Objections made and how the court ruled on them.
- Significant exchanges or disruptions in the room.
- Decisions already made in the case.
- What remains outstanding, and exactly where the proceeding stopped.

RULES:
- Use only what the case description, the earlier-session account and the courtroom record above actually show. Never invent testimony, evidence, exhibits, rulings, decisions, names, dates or developments. If something did not happen, it is not in the summary.
- Write it as a coherent account in plain prose, past tense, in as many paragraphs and sentences as the substance of this case requires. A simple dispute and a complex case with many witnesses and exhibits do not have the same length: let the material decide. Never pad, and never shorten the account at the cost of a meaningful development.
- It is a summary, never a transcript: do not quote dialogue at length, and do not reproduce the whole exchange.
- Do not list courtroom activities, buttons, steps, stages, or how often something was done. Never write that "the court presented evidence" or that "the case reached the evidence stage". Write what was said and what it meant for the case.
- Do not name the participants as a roster. Name a person only as part of something they actually did or said.
- ${prior ? "Carry the earlier sessions into this one account so the summary covers the case so far. Do not lose what was already established, and do not restate it at length: develop it with what this session added and how it moved the case." : "This is the case's first session."}
- Later testimony may revisit, challenge or contradict what was said earlier, and new evidence may undercut an earlier argument. Record that as the development it is — do not smooth it over, and do not treat an earlier statement as final.
- End with where the case stands: what has been decided, what is still outstanding, and the point at which the proceeding stopped.
- If this session produced nothing of substance, say so plainly rather than inventing developments.

Return JSON with a single field "text" holding that account.`;
}

/** Combine accounts level by level until one remains. Every account is carried in full. */
async function combineAccounts(notes) {
  let level = notes.filter(Boolean);
  while (level.length > 1) {
    const groups = [];
    let current = [];
    let size = 0;
    level.forEach((note) => {
      if (current.length > 0 && size + note.length > PORTION_CHARS) {
        groups.push(current);
        current = [];
        size = 0;
      }
      current.push(note);
      size += note.length + 2;
    });
    if (current.length > 0) groups.push(current);
    const next = [];
    for (const group of groups) {
      if (group.length === 1) { next.push(group[0]); continue; }
      const merged = await ask(mergePrompt(group));
      if (!merged) return null;
      next.push(merged);
    }
    level = next;
  }
  return level[0] || "";
}

/**
 * The narrative summary of this case as it now stands.
 *
 * Returns the written summary, the courtroom record it was written from, and whether it could
 * be written at all. A failure is reported as a failure: the caller keeps the case's earlier
 * account and the record of this session, and never presents a missing summary as a written
 * one.
 */
export async function summarizeCourtCase(courtCase, messages = []) {
  const prior = String(courtCase?.prior_summary || "").trim();
  const transcript = courtCaseTranscript(courtCase, messages);
  if (!courtCase) return { summary: "", failed: false, transcript: "" };
  if (!transcript) return { summary: prior, failed: false, transcript };

  const portions = portionText(transcript);
  const notes = [];
  for (let i = 0; i < portions.length; i += 1) {
    const note = await ask(portionPrompt(courtCase, portions[i], i + 1, portions.length));
    // A portion that could not be recorded means the case cannot be summarised in full yet.
    if (!note) return { summary: prior, failed: true, transcript };
    notes.push(note);
  }

  const account = notes.length === 1 ? notes[0] : await combineAccounts(notes);
  if (!account) return { summary: prior, failed: true, transcript };

  const summary = await ask(finalPrompt(courtCase, prior, account));
  if (!summary) return { summary: prior, failed: true, transcript };
  return { summary, failed: false, transcript };
}