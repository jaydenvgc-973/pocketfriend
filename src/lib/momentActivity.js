import { base44 } from "@/api/base44Client";

/**
 * momentActivity.js — RECORD WHAT ACTUALLY HAPPENED.
 *
 * One call, made at the moment an activity really occurs (a photo reacted to, a court case
 * begun, a song finished, a move-in completed). The engine (syncMomentsProgress) stores the
 * occurrence and reads the account's progress again in the same request, so Moments recognizes
 * the activity whether or not its page is open.
 *
 * Nothing here decides what counts: the engine does, from the activity that was recorded.
 * Opening a modal, choosing something that then fails, or starting an unfinished action is
 * never reported by the call sites as a completed activity.
 *
 * Nothing here repeats on a timer. A read happens because an activity occurred, because a
 * message was sent, or because the Moments page was opened — never on a schedule.
 */

// The same occurrence is never sent twice from this session (a double tap, a re-render, a
// retry). The engine enforces the same rule durably through the occurrence's own key.
const sent = new Map();

// A message send is not itself an occurrence the objectives count — the messages it writes are
// read directly. So it only asks for a re-read, and those requests are collapsed: one read is
// in flight at a time, and anything that arrives meanwhile is read once more when it finishes.
let inFlight = false;
let queued = false;

async function readProgress() {
  if (inFlight) {
    queued = true;
    return;
  }
  inFlight = true;
  try {
    await base44.functions.invoke("syncMomentsProgress", {});
  } catch {
    /* the next activity, or opening Moments, reads it again */
  } finally {
    inFlight = false;
    if (queued) {
      queued = false;
      readProgress();
    }
  }
}

/**
 * Ask the engine to read this account's progress again, because something that counts has
 * just happened (a message was sent). Collapsed so a burst of messages is one read, not one
 * read per message.
 */
export function requestMomentsRefresh() {
  readProgress();
}

/**
 * Record one occurrence. The engine stores it and reads the account's progress in the same
 * request, so the occurrence is reflected as soon as it has happened.
 */
export function recordMomentActivity(signal, { subjectId = "", dedupKey = "", meta = null } = {}) {
  if (!signal) return;
  const key = dedupKey || `${signal}::${subjectId}`;
  const last = sent.get(key);
  if (last && Date.now() - last < 60 * 1000) return;
  sent.set(key, Date.now());

  base44.functions.invoke("syncMomentsProgress", {
    activity: {
      signal,
      subject_id: subjectId || null,
      dedup_key: key,
      occurred_at: new Date().toISOString(),
      meta: meta || null,
    },
  }).catch(() => {});
}

/**
 * Read this account's progress now. Called when Moments opens, so what it shows is the
 * account's real standing rather than whatever was on screen last.
 */
export async function syncMomentsProgress() {
  const res = await base44.functions.invoke("syncMomentsProgress", {});
  return res?.data || null;
}