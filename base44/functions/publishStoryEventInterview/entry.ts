import { createClientFromRequest } from 'npm:@base44/sdk@0.8.31';

/**
 * publishStoryEventInterview
 *
 * A completed Story Event that originated from Participate in Interview supplies that
 * interview to the outlet that conducted it:
 *
 *   - Entertainment Studio, Television Broadcasting, Radio Broadcasting → a program in
 *     Digi TV's existing Interview section (the same TelevisionProgram records, the same
 *     channel, the same player).
 *   - Printed Media → nothing is created here. The Weekly's own publication process reads
 *     the event as an interview it conducted, through its existing pipeline.
 *
 * It adds a source of interview material; it never replaces Digi TV's own generated
 * interviews, and it never touches the event itself — the narrative, images, memories and
 * consequences stay exactly as they were, and nothing is regenerated.
 *
 * Identification is structural: the event's originating activity, never its title, its
 * narrative or a keyword.
 */

// The activities that mean "this event is an interview", exactly as the activity strip
// identifies them. Deno functions cannot share local files, so this list is kept here too.
const INTERVIEW_SOURCE_ACTIVITIES = [
  'studio_participate_interview',
  'tv_participate_interview',
  'radio_participate_interview',
  'press_participate_interview',
];

// Which outlet each activity belongs to. Digi Radio is not among them: it stays music-only.
const TELEVISION_SOURCES = ['studio_participate_interview', 'tv_participate_interview', 'radio_participate_interview'];
const PRESS_SOURCES = ['press_participate_interview'];

const INTERVIEW_CHANNEL = 'DiGi Talk';

function speakingLength(text: string): number {
  const words = String(text || '').trim().split(/\s+/).filter(Boolean).length;
  return Math.min(45, Math.max(6, Math.round((words / 2.6) * 1.15)));
}

/** The recorded conversation, as the broadcast presents it: paragraph by paragraph. */
function conversationParts(narrative: string): string[] {
  const text = String(narrative || '').trim();
  if (!text) return [];
  const paragraphs = text.split(/\n{2,}/).map((p) => p.trim()).filter((p) => p.length > 0);
  const source = paragraphs.length > 1 ? paragraphs : text.split(/(?<=[.!?])\s+/).reduce((acc: string[], sentence) => {
    const last = acc[acc.length - 1];
    if (last && (last + ' ' + sentence).length < 420) acc[acc.length - 1] = `${last} ${sentence}`;
    else acc.push(sentence);
    return acc;
  }, [] as string[]);
  return source.filter((part) => part.length > 0).slice(0, 6);
}

Deno.serve(async (req) => {
  try {
    const base44 = createClientFromRequest(req);
    // Called by the event's own generation (service role) or by the account that owns the
    // event. Nothing else may publish an interview.
    const user = await base44.auth.me().catch(() => null);

    const body = await req.json().catch(() => ({}));
    const eventId = body?.event_id;
    if (!eventId) return Response.json({ error: 'event_id is required' }, { status: 400 });

    const event = (await base44.asServiceRole.entities.StoryEvent.filter({ id: eventId }, null, 1).catch(() => []))?.[0] || null;
    if (!event) return Response.json({ error: 'Story Event not found' }, { status: 404 });
    if (user && event.owner_email && event.owner_email !== user.email && user.role !== 'admin') {
      return Response.json({ error: 'Not your Story Event' }, { status: 403 });
    }

    const activity = event.source_activity || null;
    if (!activity || !INTERVIEW_SOURCE_ACTIVITIES.includes(activity)) {
      return Response.json({ success: true, skipped: 'not_an_interview_event' });
    }

    // An interview is published once it has actually happened.
    if (event.status !== 'complete') {
      return Response.json({ success: true, skipped: `event_status_${event.status || 'unknown'}` });
    }

    // Printed media: the material belongs to The Weekly's existing publication process.
    if (PRESS_SOURCES.includes(activity)) {
      return Response.json({ success: true, outlet: 'the_weekly', skipped: 'handled_by_weekly_pipeline' });
    }

    if (!TELEVISION_SOURCES.includes(activity)) {
      return Response.json({ success: true, skipped: 'no_television_outlet' });
    }

    // ── ONE PROGRAM PER EVENT ────────────────────────────────────────────────
    // The interview is presented once. A second call — a re-entry, a retry, a manual
    // backfill — returns the program that already exists instead of making another.
    const existing = (await base44.asServiceRole.entities.TelevisionProgram.filter(
      { source_event_id: event.id, kind: 'interview' }, null, 1
    ).catch(() => []))?.[0] || null;
    if (existing) {
      return Response.json({ success: true, created: false, program_id: existing.id });
    }

    // ── THE EVENT'S OWN MATERIAL ─────────────────────────────────────────────
    const images = (await base44.asServiceRole.entities.StoryEventImage.filter(
      { story_event_id: event.id }, 'order', 10
    ).catch(() => [])) || [];
    const imageUrls = images
      .map((img) => img?.image_url)
      .filter((url) => typeof url === 'string' && url.startsWith('https://'));
    const captions = images.map((img) => String(img?.description || '').trim());

    const participantIds = Array.isArray(event.participant_character_ids) ? event.participant_character_ids : [];
    const participantNames = Array.isArray(event.participant_character_names) ? event.participant_character_names : [];
    const venueName = event.venue_name || event.rabbit_hole_venue_name || 'the studio';
    const airDate = event.event_date || new Date().toISOString().slice(0, 10);
    const subject = String(event.plot || event.title || '').replace(/\s+/g, ' ').trim();
    const parts = conversationParts(event.generated_narrative || event.narrative_preview || '');

    // The interview as the programme presents it: what it was about, then the conversation
    // that was actually recorded, then the sign-off. Every word comes from the event.
    const who = participantNames.filter(Boolean).join(' and ');
    const segments: any[] = [];

    segments.push({
      kind: 'title_card',
      heading: String(event.title || 'Interview').slice(0, 120),
      on_screen_text: `${venueName} · ${airDate}`.slice(0, 160),
      narration: `An interview recorded at ${venueName}${who ? `, in conversation with ${who}` : ''}${subject ? `. The subject: ${subject}` : ''}`.slice(0, 900),
      speaker: null,
      image_url: imageUrls[0] || '',
      caption: captions[0] || '',
      duration_seconds: 12,
    });

    parts.forEach((part, index) => {
      segments.push({
        kind: 'conversation',
        heading: index === 0 ? 'The Conversation' : `The Conversation, continued`,
        on_screen_text: (who || venueName).slice(0, 160),
        narration: part,
        speaker: null,
        image_url: imageUrls[(index + 1) % Math.max(1, imageUrls.length)] || imageUrls[0] || '',
        caption: captions[(index + 1) % Math.max(1, captions.length)] || '',
        duration_seconds: speakingLength(part),
      });
    });

    segments.push({
      kind: 'sign_off',
      heading: 'End of Interview',
      on_screen_text: `${venueName} · ${airDate}`.slice(0, 160),
      narration: `This interview was recorded at ${venueName}. It was conducted there, with ${who || 'its participants'}.`,
      speaker: null,
      image_url: imageUrls[imageUrls.length - 1] || '',
      caption: captions[captions.length - 1] || '',
      duration_seconds: 10,
    });

    const program = await base44.asServiceRole.entities.TelevisionProgram.create({
      title: String(event.title || 'Interview').slice(0, 120),
      kind: 'interview',
      channel: INTERVIEW_CHANNEL,
      air_date: airDate,
      owner_email: event.owner_email,
      is_network: false,
      status: 'ready',
      synopsis: String(event.narrative_preview || subject || '').slice(0, 300) || null,
      // The people in it are the event's own participants — the established people who
      // actually sat for the interview. Nobody is invented.
      host_name: null,
      guest_names: participantNames.filter(Boolean).slice(0, 6),
      source_event_id: event.id,
      related_character_ids: participantIds,
      related_location_id: event.venue_id || null,
      related_location_name: venueName,
      segments,
      generated_at: new Date().toISOString(),
    });

    console.log(`[publishStoryEventInterview] ✅ interview from event ${event.id} published to ${INTERVIEW_CHANNEL} as program ${program.id} (${segments.length} segments, ${imageUrls.length} image(s))`);

    return Response.json({ success: true, created: true, program_id: program.id, segments: segments.length });
  } catch (error) {
    console.error('[publishStoryEventInterview]', error?.message, error?.stack);
    return Response.json({ error: error?.message || 'Failed to publish the interview' }, { status: 500 });
  }
});