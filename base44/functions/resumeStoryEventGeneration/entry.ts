import { createClientFromRequest } from 'npm:@base44/sdk@0.8.31';

/**
 * resumeStoryEventGeneration — NOTHING IS LEFT GENERATING FOREVER.
 *
 * A Story Event that is still generating but has made no progress is picked up again and
 * handed back to the existing generation pipeline, which is idempotent: it skips everything
 * already written and only retries the parts that are genuinely missing. Nothing is deleted,
 * no narrative or image already produced is replaced, and an event that is making progress is
 * never interrupted.
 *
 * It runs on its own schedule, so it works whether or not the account has the app open. It is
 * the backup, not the normal path: generation normally starts the moment an event is created.
 */

// Only events that have made no progress for this long are resumed — an event that is
// actively generating updates its own record as it goes.
const STALL_MS = 6 * 60 * 1000;
// A brand-new event is given time to begin before it is ever considered stalled.
const GRACE_MS = 3 * 60 * 1000;
// Bounded so one sweep can never become an unbounded burst of work.
const MAX_PER_SWEEP = 3;

Deno.serve(async (req) => {
  try {
    const base44 = createClientFromRequest(req);
    const sr = base44.asServiceRole;

    const generating = await sr.entities.StoryEvent
      .filter({ status: 'generating' }, '-updated_date', 50)
      .catch(() => []);

    const now = Date.now();
    const stalled = (generating || []).filter((event) => {
      const created = new Date(event.created_date || event.updated_date || 0).getTime();
      const touched = new Date(event.updated_date || event.created_date || 0).getTime();
      if (!Number.isFinite(created) || !Number.isFinite(touched)) return false;
      // Never touch an event that is still within its first few minutes, and never touch one
      // that has moved recently.
      if (now - created < GRACE_MS) return false;
      return now - touched > STALL_MS;
    });

    // Each resume is the same idempotent pipeline the Retry control uses. It is handed to the
    // runtime rather than awaited: a full generation takes minutes, and the sweep must not
    // hold its own response open waiting for it. The next sweep sees whether it progressed.
    const tasks = stalled.slice(0, MAX_PER_SWEEP).map((event) =>
      sr.functions
        .invoke('generateStoryEvent', { event_id: event.id })
        .catch((err) => console.warn(`[resumeStoryEventGeneration] ${event.id}: ${err?.message}`)));

    if (tasks.length > 0) {
      if (typeof EdgeRuntime !== 'undefined' && EdgeRuntime?.waitUntil) {
        EdgeRuntime.waitUntil(Promise.allSettled(tasks));
      }
    }

    return Response.json({
      success: true,
      generating: (generating || []).length,
      stalled: stalled.length,
      resumed: stalled.slice(0, MAX_PER_SWEEP).map((e) => ({ id: e.id, title: e.title })),
    });
  } catch (error) {
    if (error.status === 429) {
      const { headers } = error.originalError?.response ?? error.response ?? error;
      return Response.json({ error: error.message }, { status: 429, headers: { 'Retry-After': headers?.get?.('retry-after') ?? '60' } });
    }
    return Response.json({ error: error.message }, { status: 500 });
  }
});