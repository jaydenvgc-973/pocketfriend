import { base44 } from "@/api/base44Client";

/**
 * momentActivity.js — RECORD WHAT ACTUALLY HAPPENED.
 *
 * One call, made at the moment an activity really occurs (a photo reacted to, a court case
 * begun, a song finished, a move-in completed). The engine (syncMomentsProgress) stores the
 * occurrence and re-reads the account's progress from it, so Moments recognizes the activity
 * whether or not its page is open.
 *
 * Nothing here decides what counts: the engine does, from the activity that was recorded.
 * Opening a modal, choosing something that then fails, or starting an unfinished action is
 * never reported by the call sites as a completed activity.
 */

// The same occurrence is never sent twice from this session (a double tap, a re-render, a
// retry). The engine enforces the same rule durably through the occurrence's own key.
const sent = new Map();
const SESSION_KEY = "moments_sync_at";
const RECOMPUTE_INTERVAL_MS = 90 * 1000;

/**
 * Record one occurrence and, at most every ninety seconds, ask the engine to re-read the
 * account's progress. The call never blocks the action the user performed.
 */
export function recordMomentActivity(signal, { subjectId = "", dedupKey = "", meta = null, recompute = true } = {}) {
  if (!signal) return;
  const key = dedupKey || `${signal}::${subjectId}`;
  const last = sent.get(key);
  if (last && Date.now() - last < 60 * 1000) return;
  sent.set(key, Date.now());

  let shouldRecompute = false;
  if (recompute) {
    const now = Date.now();
    const lastSync = Number(sessionStorage.getItem(SESSION_KEY) || 0);
    if (!lastSync || now - lastSync > RECOMPUTE_INTERVAL_MS) {
      shouldRecompute = true;
      sessionStorage.setItem(SESSION_KEY, String(now));
    }
  }

  base44.functions.invoke("syncMomentsProgress", {
    activity: {
      signal,
      subject_id: subjectId || null,
      dedup_key: key,
      occurred_at: new Date().toISOString(),
      meta: meta || null,
    },
    recompute: shouldRecompute,
  }).catch(() => {});
}

/**
 * Re-read this account's progress now. Called when Moments opens, so what it shows is the
 * account's real standing rather than whatever was on screen last.
 */
export async function syncMomentsProgress() {
  sessionStorage.setItem(SESSION_KEY, String(Date.now()));
  const res = await base44.functions.invoke("syncMomentsProgress", { recompute: true });
  return res?.data || null;
}