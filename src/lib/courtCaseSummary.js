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
 * statements, testimony and exchanges, and the narration of what took place. Nothing is
 * invented, and the activities pressed in the strip are not a substitute for what was said.
 *
 * A case continued from a pause carries the summary of its earlier sessions, so the file
 * reads as one case and the new session is folded into it instead of replacing it.
 */

// The most recent part of a long proceeding is what a summary needs; older detail is already
// carried by the summary of the session it belongs to.
const MAX_TRANSCRIPT_CHARS = 14000;

/**
 * The courtroom's actual exchanges for this case, as readable lines. A system notice is not
 * something the room lived through, and anything said before the case began belongs to the
 * visit rather than to the proceeding.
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
  const joined = lines.join("\n");
  return joined.length > MAX_TRANSCRIPT_CHARS
    ? joined.slice(joined.length - MAX_TRANSCRIPT_CHARS)
    : joined;
}

const SUMMARY_SCHEMA = {
  type: "object",
  properties: { summary: { type: "string" } },
  required: ["summary"],
};

/**
 * The case's own description. A paused case that is continued shows its earlier-proceedings
 * summary in the setup's description field; that text is the summary, not the case, so it is
 * kept out of the description and carried as the summary instead.
 */
export function originalCaseDescription(courtCase) {
  return String(courtCase?.description || "").split("\n\nWhat happened in earlier proceedings:")[0].trim();
}

function summaryPrompt(courtCase, prior, transcript) {
  return `You are the clerk of the court. You are writing the case-file summary of a proceeding — the account a judge, an attorney or a reporter would read to know what actually happened in this room.

THE CASE, as it was recorded when it opened:
${originalCaseDescription(courtCase) || "(no description was recorded)"}

${prior ? `WHAT WAS ALREADY ESTABLISHED IN EARLIER SESSIONS OF THIS SAME CASE:\n${prior}\n\n` : ""}WHAT WAS ACTUALLY SAID AND DONE IN THE COURTROOM — this is the only source you may use for what happened in this session:
${transcript}

Write the summary now, following every rule below.

WHAT THE SUMMARY MUST CONTAIN, wherever the record actually shows it:
- What each side claimed and argued, and who argued it.
- Evidence introduced and what it demonstrated.
- Witness testimony: who testified and what they said.
- Significant admissions, contradictions and revelations.
- Objections made and how the court ruled on them.
- Significant exchanges or disruptions in the room.
- Decisions already made in the case.
- What remains outstanding, and exactly where the proceeding stopped.

RULES:
- Use only what the case description, the earlier-session summary and the courtroom record above actually show. Never invent testimony, evidence, exhibits, rulings, decisions, names, dates or developments. If something did not happen, it is not in the summary.
- Write it as a coherent account in plain prose, past tense, three to six sentences. It is a summary, never a transcript: do not quote dialogue, and do not reproduce the whole exchange.
- Do not list courtroom activities, buttons, steps, stages, or how many times something was done. Never write "the court presented evidence", "the case reached the evidence stage", or a list of who held which role. Write what was said and what it meant for the case.
- Do not name the participants as a roster. Name a person only as part of something they actually did or said.
- ${prior ? "Fold the earlier sessions into this one account so the summary covers the case so far. Do not repeat what was already established; add what this session developed and how it moved the case." : "This is the case's first session."}
- End with where the case stands: what has been decided, what is still outstanding, and the point at which the proceeding stopped.
- If this session produced nothing of substance, say so plainly in one sentence rather than inventing developments.

Return JSON with a single field "summary" holding that account.`;
}

/**
 * The narrative summary of this case as it now stands. Returns the summary carried from
 * earlier sessions when this session added nothing to it.
 */
export async function summarizeCourtCase(courtCase, messages = []) {
  if (!courtCase) return "";
  const prior = String(courtCase.prior_summary || "").trim();
  const transcript = courtCaseTranscript(courtCase, messages);
  if (!transcript) return prior;
  const res = await base44.integrations.Core.InvokeLLM({
    prompt: summaryPrompt(courtCase, prior, transcript),
    response_json_schema: SUMMARY_SCHEMA,
  });
  const written = String(res?.summary || "").trim();
  return written || prior;
}