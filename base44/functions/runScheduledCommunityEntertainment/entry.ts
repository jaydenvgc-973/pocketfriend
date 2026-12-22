import { createClientFromRequest } from 'npm:@base44/sdk@0.8.54';

/**
 * runScheduledCommunityEntertainment
 *
 * Lets an evening happen without anyone opening the app. It finds the entertainment events
 * that are on today — in Eastern Time, the application's authoritative time — and have not
 * happened yet, and stages each one for the account that owns it.
 *
 * Only a scheduled run (or an administrator) may call it. Each event is staged once: the
 * event's own outcome is what prevents a second run, so a retry, a late schedule or a second
 * sweep can never create a duplicate evening.
 */

const ENTERTAINMENT_FORMATS = ['talent_show', 'concert', 'comedy_night', 'competition', 'showcase', 'open_mic'];

Deno.serve(async (req) => {
  try {
    const base44 = createClientFromRequest(req);
    const user = await base44.auth.me().catch((e) => (e.status === 401 ? null : Promise.reject(e)));
    if (!user) return Response.json({ error: 'Unauthorized' }, { status: 401 });
    if (user.role !== 'admin') return Response.json({ error: 'Forbidden' }, { status: 403 });

    const todayET = new Date().toLocaleDateString('en-CA', { timeZone: 'America/New_York' });

    const events = await base44.asServiceRole.entities.CommunityEvent
      .filter({ is_active: true }, 'start_date', 100)
      .catch(() => []);

    const due = (events || []).filter((event) => {
      if (!event?.id || !event.start_date) return false;
      if (event.outcome?.ran_at) return false;
      if (!event.owner_email) return false;
      const isEntertainment = ENTERTAINMENT_FORMATS.includes(event.entertainment_format)
        || event.event_type === 'entertainment';
      if (!isEntertainment) return false;
      const eventDay = new Date(event.start_date).toLocaleDateString('en-CA', { timeZone: 'America/New_York' });
      return eventDay === todayET;
    });

    const results = [];
    for (const event of due.slice(0, 8)) {
      const response = await base44.functions
        .invoke('runCommunityEntertainment', { event_id: event.id, autonomous: true })
        .catch((error) => ({ data: { error: error.message } }));
      results.push({
        event: event.name,
        participants: response?.data?.participants ?? 0,
        already_run: response?.data?.already_run === true,
        error: response?.data?.error || null,
      });
    }

    return Response.json({
      success: true,
      eastern_date: todayET,
      checked: (events || []).length,
      due: due.length,
      staged: results.filter((r) => !r.error && !r.already_run).length,
      results,
    });
  } catch (error) {
    return Response.json({ error: error.message }, { status: 500 });
  }
});