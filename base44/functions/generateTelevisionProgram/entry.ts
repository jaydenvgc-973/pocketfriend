import { createClientFromRequest } from 'npm:@base44/sdk@0.8.54';

/**
 * generateTelevisionProgram
 *
 * Builds one program in the world's television schedule. A program is a sequence of
 * segments that the television player presents as coordinated image, caption and spoken
 * narration — no video generation, no paid rendering, no external media service.
 *
 *   weekly_broadcast — built from a published edition of The Weekly. Its frames are the
 *                      edition's own photographs, its words are the edition's own reporting,
 *                      and the characters it concerns are the edition's own participants.
 *                      It therefore keeps exactly the associations The Weekly established.
 *   studio kinds     — talk, interview, lifestyle, sports, talent and community programming.
 *                      Presenters are invented for the program. No established character is
 *                      quoted, given an action, or given a relationship: entertainment
 *                      programming never becomes a character's history.
 */

const CHANNELS = {
  weekly_broadcast: 'DiGi One',
  talk_show: 'DiGi Talk',
  interview: 'DiGi Talk',
  lifestyle: 'DiGi Life',
  sports: 'DiGi Sports',
  talent_show: 'DiGi Stage',
  community: 'DiGi Community',
};

const STUDIO_KINDS = ['talk_show', 'interview', 'lifestyle', 'sports', 'talent_show'];

const clean = (value) => String(value || '').replace(/\s+/g, ' ').trim();

const speakingLength = (text) => Math.max(10, Math.min(75, Math.round(clean(text).split(' ').length / 2.4)));

/** A newspaper paragraph, trimmed to something a presenter can read in one breath. */
const spoken = (text, maxChars = 620) => {
  const flat = clean(text);
  if (flat.length <= maxChars) return flat;
  const cut = flat.slice(0, maxChars);
  const end = Math.max(cut.lastIndexOf('. '), cut.lastIndexOf('! '), cut.lastIndexOf('? '));
  return `${(end > 200 ? cut.slice(0, end + 1) : cut).trim()}`;
};

Deno.serve(async (req) => {
  try {
    const base44 = createClientFromRequest(req);
    const user = await base44.auth.me().catch((e) => (e.status === 401 ? null : Promise.reject(e)));
    if (!user) return Response.json({ error: 'Unauthorized' }, { status: 401 });

    const body = await req.json().catch(() => ({}));
    const kind = String(body.kind || 'weekly_broadcast');
    const editionId = body.edition_id || null;
    const airDate = new Date().toLocaleDateString('en-CA', { timeZone: 'America/New_York' });

    // ── THE WEEKLY BROADCAST ────────────────────────────────────────────────
    if (kind === 'weekly_broadcast') {
      const editions = await base44.asServiceRole.entities.WeeklyPublication.list('-published_at', 20);
      const edition = editionId
        ? editions.find((e) => e.id === editionId) || null
        : editions.find((e) => !!e.headliner || (e.sections || []).length > 0) || null;

      if (!edition) {
        return Response.json({ error: 'No published edition of The Weekly is available to broadcast.' }, { status: 404 });
      }

      const existing = await base44.asServiceRole.entities.TelevisionProgram.filter(
        { source_edition_id: edition.id, kind: 'weekly_broadcast', owner_email: user.email }, null, 1
      );
      if (existing[0]) return Response.json({ success: true, program: existing[0], created: false });

      const segments = [];
      const articles = [edition.headliner, ...(edition.sections || [])].filter(Boolean);

      segments.push({
        kind: 'title_card',
        heading: 'The Weekly Broadcast',
        on_screen_text: `Edition ${edition.edition_number || ''} · DiGi One`,
        narration: `Good evening. This is The Weekly Broadcast, Edition ${edition.edition_number || ''}. Here is what our world has been talking about.`,
        duration_seconds: 9,
      });

      if (edition.headliner) {
        segments.push({
          kind: 'report',
          heading: edition.headliner.title || 'Top story',
          on_screen_text: edition.headliner.subtitle || edition.headliner.image_caption || '',
          narration: spoken(edition.headliner.body),
          speaker: edition.headliner.byline || null,
          image_url: edition.headliner.image_url || '',
          caption: edition.headliner.image_caption || '',
          duration_seconds: speakingLength(edition.headliner.body),
        });
      }

      for (const section of (edition.sections || []).slice(0, 4)) {
        segments.push({
          kind: 'report',
          heading: section.title || '',
          on_screen_text: section.category ? String(section.category).replace(/_/g, ' ') : '',
          narration: spoken(section.body, 420),
          speaker: section.byline || null,
          image_url: section.image_url || '',
          caption: section.image_caption || '',
          duration_seconds: speakingLength(section.body),
        });
      }

      const aroundTown = (edition.around_town || []).slice(0, 4);
      if (aroundTown.length > 0) {
        segments.push({
          kind: 'listing',
          heading: 'Around Town',
          on_screen_text: aroundTown.map((item) => clean(item.text)).join(' · ').slice(0, 160),
          narration: aroundTown.map((item) => clean(item.text)).join(' '),
          duration_seconds: speakingLength(aroundTown.map((i) => i.text).join(' ')),
        });
      }

      segments.push({
        kind: 'sign_off',
        heading: 'That is the week',
        on_screen_text: 'The Weekly · published Sundays at 1:00 PM Eastern',
        narration: 'That is the week. The Weekly is published every Sunday at one o\'clock Eastern. Good night.',
        duration_seconds: 8,
      });

      const relatedCharacterIds = [...new Set(
        articles.flatMap((a) => a.character_ids || []).filter(Boolean)
      )];

      const program = await base44.asServiceRole.entities.TelevisionProgram.create({
        title: `The Weekly Broadcast — Edition ${edition.edition_number || ''}`.trim(),
        kind: 'weekly_broadcast',
        channel: CHANNELS.weekly_broadcast,
        air_date: edition.edition_date || airDate,
        owner_email: user.email,
        is_network: false,
        status: 'ready',
        synopsis: edition.headliner?.subtitle
          || `The week's reporting from The Weekly, read on air.`,
        host_name: edition.headliner?.byline || 'The Weekly Newsroom',
        guest_names: [],
        source_edition_id: edition.id,
        edition_number: edition.edition_number || null,
        related_character_ids: relatedCharacterIds,
        segments,
        generated_at: new Date().toISOString(),
      });

      return Response.json({ success: true, program, created: true });
    }

    // ── STUDIO PROGRAMMING ──────────────────────────────────────────────────
    if (!STUDIO_KINDS.includes(kind)) {
      return Response.json({ error: `Unknown program kind: ${kind}` }, { status: 400 });
    }

    // What the studio may draw on: the paper's real headlines, the collective catalog's
    // real songs, and real community listings. Never an invented established event.
    const [editions, officialMusic, events, locations] = await Promise.allSettled([
      base44.asServiceRole.entities.WeeklyPublication.list('-published_at', 3),
      base44.asServiceRole.entities.MusicCatalogEntry.filter({ is_official: true }, '-created_date', 12),
      base44.asServiceRole.entities.CommunityEvent.filter({ is_active: true }, 'start_date', 12),
      base44.asServiceRole.entities.LocationReference.filter({ scope: 'shared' }, null, 8),
    ]).then((results) => results.map((r) => (r.status === 'fulfilled' ? r.value : [])));

    // Established names are supplied only so no invented presenter can collide with a real
    // person in this world. They are never used as guests or as anyone the program speaks for.
    const roster = await base44.asServiceRole.entities.Character.list(null, 400).catch(() => []);
    const establishedNames = [...new Set(
      (roster || []).map((c) => c?.name || c?.display_name).filter(Boolean)
    )].slice(0, 250);

    const edition = (editions || [])[0] || null;
    const headlines = [edition?.headliner, ...((edition?.sections) || [])]
      .filter((a) => a?.title)
      .slice(0, 5)
      .map((a) => clean(a.title));

    const context = {
      channel: CHANNELS[kind],
      paper_headlines: headlines,
      songs: (officialMusic || []).map((m) => ({ title: m.title, artist: m.artist_name, genre: m.genre || null })),
      community_listings: (events || []).slice(0, 6).map((e) => ({
        name: e.name,
        type: e.event_type,
        location: e.location_name || null,
        start_date: e.start_date || null,
      })),
      places: (locations || []).slice(0, 6).map((l) => ({ name: l.name, category: l.category })),
      do_not_use_names: establishedNames,
    };

    const kindBrief = {
      talk_show: 'a nightly talk show: a presenter, a monologue, a guest conversation and a closing thought',
      interview: 'a long-form interview programme: a presenter and a guest in conversation',
      lifestyle: 'a lifestyle magazine programme: culture, food, style, home and the small pleasures of a week',
      sports: 'a sports programme: results, a featured contest and the people around it',
      talent_show: 'a stage programme: performers, a judging panel and a result',
    }[kind];

    const llm = await base44.asServiceRole.integrations.Core.InvokeLLM({
      prompt: `You are writing ${kindBrief} for "${CHANNELS[kind]}", a television channel inside a living fictional world. Write the spoken script of the programme, segment by segment.

HARD RULES
- Every presenter, correspondent, pundit and guest you name is an INVENTED television professional of this world. Give them a believable name and role. They are not any character in this world.
- The list "do_not_use_names" holds the names of real people in this world. Never give one of those names to anyone in this program, and never present one of those people as a presenter or a guest.
- NEVER put words in the mouth of an existing character, never describe an existing character doing something, and never state a relationship, achievement or event involving one. You are not given any character to use, so do not use one.
- The paper's headlines below are real reporting from this world's newspaper. You may refer to them as "the paper reports" and discuss them. Do not add facts they do not contain, and do not invent new events as though they happened.
- Songs are real entries in this world's official music catalog. Name them and their artists exactly as given. Never invent a song or an artist.
- Community listings are real. You may mention them as coming up. Do not claim one already happened, and do not invent an outcome.
- Entertainment programming is not news: it must never read as a report of something that happened if it did not.

WRITING
- 5 to 7 segments. Each segment: a short heading, one line of on-screen text, and 1 to 3 sentences of narration to be read aloud (roughly 20 to 60 words).
- Begin with a title_card that welcomes the viewer to the programme, and end with a sign_off.
- Natural spoken broadcast rhythm. No stage directions, no camera notes, no "[music]" brackets.

CONTEXT
${JSON.stringify(context, null, 2)}`,
      response_json_schema: {
        type: 'object',
        properties: {
          title: { type: 'string' },
          synopsis: { type: 'string' },
          host_name: { type: 'string' },
          guest_names: { type: 'array', items: { type: 'string' } },
          segments: {
            type: 'array',
            items: {
              type: 'object',
              properties: {
                kind: { type: 'string' },
                heading: { type: 'string' },
                on_screen_text: { type: 'string' },
                narration: { type: 'string' },
                speaker: { type: 'string' },
              },
            },
          },
        },
      },
    });

    const rawSegments = Array.isArray(llm?.segments) ? llm.segments : [];
    if (rawSegments.length === 0) {
      return Response.json({ error: 'The programme could not be written. Try again.' }, { status: 502 });
    }

    // ── NO ESTABLISHED PERSON IS EVER A PRESENTER OR A GUEST ────────────────
    // Asking for invented names is not a guarantee, so the record is checked before it is
    // saved: an established name is removed from the credits and replaced in the spoken
    // text. Entertainment programming can never be read as that person saying or doing this.
    const establishedLower = new Set(establishedNames.map((n) => String(n).toLowerCase()));
    const scrub = (value) => {
      let text = String(value || '');
      for (const name of establishedNames) {
        if (!name || name.length < 4) continue;
        if (text.toLowerCase().includes(String(name).toLowerCase())) {
          text = text.replace(new RegExp(name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'gi'), 'our guest');
        }
      }
      return text;
    };
    const isEstablished = (value) => !!value && establishedLower.has(String(value).trim().toLowerCase());

    const segments = rawSegments.slice(0, 8).map((s, index) => ({
      kind: index === 0 ? 'title_card' : (['report', 'conversation', 'performance', 'highlight', 'listing', 'sign_off'].includes(s.kind) ? s.kind : 'conversation'),
      heading: scrub(clean(s.heading)).slice(0, 120),
      on_screen_text: scrub(clean(s.on_screen_text)).slice(0, 160),
      narration: scrub(clean(s.narration)),
      speaker: isEstablished(s.speaker) ? null : (scrub(clean(s.speaker)).slice(0, 60) || null),
      image_url: '',
      caption: '',
      duration_seconds: speakingLength(s.narration),
    }));

    const program = await base44.asServiceRole.entities.TelevisionProgram.create({
      title: clean(llm?.title).slice(0, 120) || `${CHANNELS[kind]} — ${airDate}`,
      kind,
      channel: CHANNELS[kind],
      air_date: airDate,
      owner_email: user.email,
      is_network: false,
      status: 'ready',
      synopsis: scrub(clean(llm?.synopsis)).slice(0, 300) || null,
      host_name: isEstablished(llm?.host_name) ? null : (clean(llm?.host_name).slice(0, 80) || null),
      guest_names: Array.isArray(llm?.guest_names)
        ? llm.guest_names.map((g) => clean(g)).filter((g) => g && !isEstablished(g)).slice(0, 4)
        : [],
      related_character_ids: [],
      segments,
      generated_at: new Date().toISOString(),
    });

    return Response.json({ success: true, program, created: true });
  } catch (error) {
    return Response.json({ error: error.message }, { status: 500 });
  }
});