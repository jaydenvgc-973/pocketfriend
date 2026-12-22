import { createClientFromRequest } from 'npm:@base44/sdk@0.8.54';

/**
 * runCommunityEntertainment
 *
 * Runs one community entertainment event — a talent show, a concert, a comedy night, a
 * showcase — using the records the app already has: the CommunityEvent, its location, the
 * characters who are actually there, EventParticipation, Memory and the television schedule.
 * No second event system is created and no duplicate Story Event is required.
 *
 * What it does, in order:
 *   1. Works out who is actually present at the event's own location.
 *   2. Writes the show: performances, a result and the evening's narration.
 *   3. Records participation (existing EventParticipation) and what each person remembers
 *      (existing Memory), for the performers and for the audience.
 *   4. Stores the outcome on the event itself.
 *   5. Puts the evening on television as a community broadcast, so an eligible community
 *      performance can also be watched.
 *
 * Attendance alone never creates public recognition, an achievement or news coverage: this
 * writes no PublicProfile entry and no StoryEvent. The Weekly reaches these evenings through
 * the participation records it already reads, and only when the development qualifies.
 */

const ENTERTAINMENT_FORMATS = ['talent_show', 'concert', 'comedy_night', 'competition', 'showcase', 'open_mic'];

const clean = (value) => String(value || '').replace(/\s+/g, ' ').trim();

const speakingLength = (text) => Math.max(10, Math.min(70, Math.round(clean(text).split(' ').length / 2.4)));

Deno.serve(async (req) => {
  try {
    const base44 = createClientFromRequest(req);
    const user = await base44.auth.me().catch((e) => (e.status === 401 ? null : Promise.reject(e)));
    if (!user) return Response.json({ error: 'Unauthorized' }, { status: 401 });

    const body = await req.json().catch(() => ({}));
    const eventId = body.event_id;
    if (!eventId) return Response.json({ error: 'event_id is required' }, { status: 400 });

    // ── THE CARD'S OWN EVENT ──────────────────────────────────────────────
    // A community activity the app itself provides (PulseFest, AmpFest, Open Mic Night, …)
    // is shown from its own card, and that card carries the activity's identity
    // (def_pulsefest), not a stored record's id. The card IS the activity, so the evening is
    // run against the one record that represents it: found by that identity and the
    // occurrence being shown, and created once from the card the first time this account
    // stages it. Every later run resolves to that same record — no duplicate event is ever
    // created — and the activity's scheduled date, time and venue are carried over exactly
    // as the card shows them.
    const storedEvent = await base44.asServiceRole.entities.CommunityEvent
      .get(eventId)
      .catch((e) => ((e.status === 404 || e.status === 400) ? null : Promise.reject(e)));

    let event = storedEvent;

    if (!event) {
      const card = body.default_event && typeof body.default_event === 'object' ? body.default_event : null;
      const templateId = clean(card?.template_id || eventId);

      if (!/^def_/.test(templateId) && !card) {
        return Response.json({ error: 'That community event does not exist.' }, { status: 404 });
      }

      // The occurrence the card is showing. Two occurrences of the same activity are two
      // evenings, so the occurrence is part of its identity — while one occurrence stays one
      // record, however many times it is run.
      const existing = await base44.asServiceRole.entities.CommunityEvent
        .filter({ default_template_id: templateId, owner_email: user.email }, '-start_date', 5)
        .catch(() => []);

      const wantedMs = clean(card?.start_date) ? new Date(card.start_date).getTime() : null;
      event = (existing || []).find(
        (record) => wantedMs !== null && record.start_date && new Date(record.start_date).getTime() === wantedMs,
      ) || null;

      if (!event) {
        if (!card || !clean(card.name) || !clean(card.start_date)) {
          return Response.json({ error: 'That community event does not exist.' }, { status: 404 });
        }
        event = await base44.asServiceRole.entities.CommunityEvent.create({
          name: clean(card.name),
          default_template_id: templateId,
          event_type: card.event_type || 'entertainment',
          ...(ENTERTAINMENT_FORMATS.includes(card.entertainment_format)
            ? { entertainment_format: card.entertainment_format }
            : {}),
          ...(card.location_id ? { location_id: card.location_id } : {}),
          ...(card.location_name ? { location_name: card.location_name } : {}),
          start_date: card.start_date,
          ...(card.vibe ? { vibe: card.vibe } : {}),
          ...(card.description ? { description: card.description } : {}),
          source: 'system',
          is_active: true,
          owner_email: user.email,
        });
      }
    }

    // An event belongs to the account that manages it. A shared/system event with no owner
    // may be run by any account that can see it.
    if (event.owner_email && event.owner_email !== user.email && user.role !== 'admin') {
      return Response.json({ error: 'That event belongs to another account.' }, { status: 403 });
    }

    // ── WHOSE EVENING THIS IS ───────────────────────────────────────────────
    // A scheduled run acts for the account that owns the event, so an evening nobody
    // manually started is still recorded against the right people. A manual run acts for
    // the account asking for it.
    const autonomous = body.autonomous === true;
    const actingEmail = autonomous ? (event.owner_email || null) : user.email;
    if (!actingEmail) {
      return Response.json({ success: true, participants: 0, skipped: 'no_owner' });
    }

    const format = ENTERTAINMENT_FORMATS.includes(event.entertainment_format)
      ? event.entertainment_format
      : (event.event_type === 'entertainment' ? 'showcase' : null);
    if (!format) {
      return Response.json({ error: 'That event is not an entertainment event.' }, { status: 400 });
    }

    // Already run: an evening happens once. A second request returns what happened.
    if (event.outcome?.ran_at) {
      return Response.json({ success: true, outcome: event.outcome, already_run: true });
    }

    // ── WHO IS ACTUALLY THERE ─────────────────────────────────────────────
    const location = event.location_id
      ? await base44.asServiceRole.entities.LocationReference
        .get(event.location_id)
        .catch((e) => (e.status === 404 ? null : Promise.reject(e)))
      : null;

    const roster = await base44.asServiceRole.entities.Character
      .filter({ owner_email: actingEmail }, null, 200)
      .catch(() => []);

    const residentIds = new Set([
      ...(location?.resident_character_ids || []),
      ...(location?.worker_character_ids || []),
      ...((location?.residential_units || []).flatMap((unit) => unit.occupant_character_ids || [])),
    ]);

    // ── WHO DECIDES TO COME ─────────────────────────────────────────────────
    // A scheduled evening is the world's own occasion. A rabbit-hole venue has no built
    // record to check anyone against, so the people who go are the people who decided to:
    // free of an obligation, not locked where they stand, not asleep, not confined, and
    // wanting company more than most. Their arrival is committed through the same authority
    // as every other move, so it is real presence — visible on their cards afterwards — and
    // never a name added to a list. A manual Run the Show never does this: pressing a button
    // cannot fill a room, and an evening nobody came to is reported as it is.
    const venueNameKey = clean(event.location_name).toLowerCase();
    // An evening that has begun is an evening people can go to — whether it was started by the
    // schedule or by somebody pressing Run the Show. The decision is still the character's own:
    // the button never places anyone, and before the evening begins it places nobody either.
    const eventStartMs = event.start_date ? new Date(event.start_date).getTime() : NaN;
    const eventHasBegun = Number.isFinite(eventStartMs)
      && eventStartMs <= Date.now()
      && Date.now() - eventStartMs <= 24 * 60 * 60 * 1000;

    if (!event.location_id && venueNameKey && (autonomous || eventHasBegun)) {
      // An established intention to be there — carried out here, and weighted as the person's
      // own decision rather than as a substitute for actually attending.
      const dueCommitments = new Set(
        (await base44.asServiceRole.entities.CharacterCommitment
          .filter({ owner_email: actingEmail, status: 'active' }, null, 100)
          .catch(() => []) || [])
          .filter((c) => clean(c.destination_location_name).toLowerCase() === venueNameKey)
          .map((c) => c.character_id),
      );

      // What about this evening fits this particular person, read from what they already are.
      const eventWords = `${event.name} ${event.event_type || ''} ${event.entertainment_format || ''} ${event.description || ''} ${event.vibe || ''}`.toLowerCase();
      const eventFit = (person) => {
        let score = 0;
        const signals = [
          ...(Array.isArray(person.personality_traits) ? person.personality_traits : []),
          ...(Array.isArray(person.quirks) ? person.quirks : []),
          person.favorites?.favorite_hobby,
          person.favorites?.favorite_music,
          person.favorites?.favorite_place,
          person.occupation,
          person.current_activity,
        ].filter(Boolean).map((value) => String(value).toLowerCase());
        for (const signal of signals) {
          const words = signal.split(/[^a-z0-9]+/).filter((word) => word.length >= 4);
          if (words.some((word) => eventWords.includes(word))) score += 2;
        }
        if ((person.social_value ?? 70) < 60) score += 1;   // wanting company counts, but is not the reason
        if (dueCommitments.has(person.id)) score += 3;      // they already said they would be there
        return score;
      };

      const eligible = (roster || [])
        .filter((c) => c && c.life_status !== 'deceased' && c.status !== 'deleted')
        .filter((c) => c.is_jailed !== true && c.house_arrest_active !== true)
        .filter((c) => c.presence_stay_lock !== true)
        .filter((c) => !['sleeping', 'napping', 'passed_out', 'hospitalized', 'at_work', 'at_school']
          .includes(c.resolved_presence_status || ''))
        .filter((c) => clean(c.resolved_current_location_name).toLowerCase() !== venueNameKey)
        // ── WHY THIS PERSON, NOT "WHO IS LONELIEST" ──────────────────────────
        // Attendance is a choice about this evening, not a correction for a deficient Social
        // bar. The signals are the ones the person already carries: what they enjoy, what they
        // listen to, what they do, what they are already carrying, and whether they already
        // said they would come. A low Social value counts for something, never as the reason.
        .sort((a, b) => eventFit(b) - eventFit(a))
        .slice(0, 6);

      for (const person of eligible) {
        try {
          await base44.asServiceRole.functions.invoke('enforceCharacterLocationPresence', {
            character_id: person.id,
            owner_email: actingEmail,
            requested_presence_status: 'visiting',
            requested_location_id: 'rabbit_hole',
            requested_location_name: event.location_name,
            requested_location_type: 'rabbit_hole',
            requested_source_reason: `community_event_attendance: ${event.name}`,
            requested_relocation: true,
            clear_stay_lock: true,
          });
          // The record in memory follows the committed move, so this evening counts the
          // people who actually went rather than the state they were in a moment ago.
          person.resolved_current_location_id = 'rabbit_hole';
          person.resolved_current_location_name = event.location_name;
          person.resolved_location_type = 'rabbit_hole';
          person.resolved_presence_status = 'visiting';
          person.resolved_source_reason = `community_event_attendance: ${event.name}`;
          await base44.asServiceRole.entities.Character
            .update(person.id, { current_activity: `at ${event.name}` })
            .catch(() => {});
        } catch (_) { /* the authority refused — they are not there, and are not counted */ }
      }
    }

    // ── ATTENDANCE IS PRESENCE, NOT MEMBERSHIP OF AN ACCOUNT ────────────────
    // A venue with no built record is a rabbit-hole venue: the event's own venue name is
    // its identity. Being on the account establishes nothing — a person is there when their
    // own presence names that venue, or when they established a commitment to be there.
    // Potential attendance stays potential, and an event nobody came to is reported as
    // such rather than filled with people who were elsewhere.
    const venueKey = clean(event.location_name).toLowerCase();
    let committedIds = new Set();
    if (!event.location_id && venueKey) {
      const commitments = await base44.asServiceRole.entities.CharacterCommitment
        .filter({ owner_email: actingEmail, status: 'active' }, null, 100)
        .catch(() => []);
      // ── INTENT IS NOT ARRIVAL ─────────────────────────────────────────────
      // A commitment establishes that the person means to be there. It becomes attendance only
      // once its time has actually arrived — a promise about tonight is not evidence that
      // somebody is standing in the room this afternoon. Until then they may attend; they are
      // not counted, and their own movement carries the decision out when the time comes.
      const nowMs = Date.now();
      committedIds = new Set((commitments || [])
        .filter((c) => clean(c.destination_location_name).toLowerCase() === venueKey)
        .filter((c) => {
          const dueMs = c.expected_arrival_time ? new Date(c.expected_arrival_time).getTime() : NaN;
          return Number.isFinite(dueMs) && dueMs <= nowMs;
        })
        .map((c) => c.character_id));
    }

    const present = (roster || []).filter((character) => {
      if (!character || character.life_status === 'deceased' || character.status === 'deleted') return false;
      if (character.is_jailed === true || character.house_arrest_active === true) return false;
      if (!event.location_id) {
        const theirPlace = clean(character.resolved_current_location_name).toLowerCase();
        return (!!venueKey && theirPlace === venueKey) || committedIds.has(character.id);
      }
      if (character.resolved_current_location_id === event.location_id) return true;
      if (residentIds.has(character.id)) return true;
      return false;
    });

    if (present.length === 0) {
      return Response.json({
        success: true,
        participants: 0,
        message: 'Nobody is at that location, so nothing happened there yet.',
      });
    }

    const cast = present.slice(0, 6).map((c) => ({ id: c.id, name: clean(c.name || c.display_name) }));

    // ── WRITE THE EVENING ─────────────────────────────────────────────────
    const written = await base44.asServiceRole.integrations.Core.InvokeLLM({
      prompt: `You are staging one evening at "${event.name}" — a ${format.replace(/_/g, ' ')} at ${location?.name || event.location_name || 'a local venue'} in a living fictional world.

The people in this world who are actually at the venue tonight are listed below. Write the evening as it happened, using only them and only what the venue and the event already are.

RULES
- Every performer and every member of the audience is one of the listed people. Never add a named person who is not listed.
- Write what each performer actually did on stage — specific and concrete, not generic praise.
- Judge honestly: one winner or first place, with the reasoning a real judge would give. The result must be plausible from what the performances were.
- Do not create a relationship, a history, a crime, a job or a school change, and do not state anything about these people outside this evening.
- No invented celebrities, no real-world names, no real-world songs.

LISTED PEOPLE
${JSON.stringify(cast, null, 2)}

Return the evening: a host, a short summary of what happened, one performance entry per listed person who performed, the placements, and 5 to 7 short narration lines that could be read over the evening's broadcast.`,
      response_json_schema: {
        type: 'object',
        properties: {
          host_character_id: { type: 'string' },
          summary: { type: 'string' },
          performances: {
            type: 'array',
            items: {
              type: 'object',
              properties: {
                character_id: { type: 'string' },
                act: { type: 'string' },
                note: { type: 'string' },
              },
            },
          },
          placements: {
            type: 'array',
            items: {
              type: 'object',
              properties: {
                character_id: { type: 'string' },
                place: { type: 'number' },
                note: { type: 'string' },
              },
            },
          },
          narration_lines: { type: 'array', items: { type: 'string' } },
        },
      },
    });

    const nameOf = (id) => cast.find((c) => c.id === id)?.name || null;
    const hostId = cast.some((c) => c.id === written?.host_character_id) ? written.host_character_id : cast[0].id;

    const performances = (Array.isArray(written?.performances) ? written.performances : [])
      .filter((p) => cast.some((c) => c.id === p.character_id))
      .map((p) => ({
        character_id: p.character_id,
        character_name: nameOf(p.character_id),
        act: clean(p.act).slice(0, 200),
        note: clean(p.note).slice(0, 300),
      }));

    const placements = (Array.isArray(written?.placements) ? written.placements : [])
      .filter((p) => cast.some((c) => c.id === p.character_id) && Number.isFinite(Number(p.place)))
      .map((p) => ({
        character_id: p.character_id,
        character_name: nameOf(p.character_id),
        place: Number(p.place),
        note: clean(p.note).slice(0, 300),
      }))
      .sort((a, b) => a.place - b.place);

    const winner = placements.find((p) => p.place === 1) || null;
    const summary = clean(written?.summary) || `${event.name} took place at ${location?.name || event.location_name || 'the venue'}.`;
    const ranAt = new Date().toISOString();

    const outcome = {
      ran_at: ranAt,
      summary,
      host_character_id: hostId,
      host_character_name: nameOf(hostId),
      winner_character_id: winner?.character_id || null,
      winner_character_name: winner?.character_name || null,
      performances,
      placements,
      attendance_count: cast.length,
    };

    // ── RECORD WHAT ACTUALLY HAPPENED ────────────────────────────────────
    const performedIds = new Set(performances.map((p) => p.character_id));

    const participations = cast.map((person) => ({
      event_id: event.id,
      event_name: event.name,
      character_id: person.id,
      character_name: person.name,
      owner_email: actingEmail,
      participation_date: ranAt,
      participation_type: performedIds.has(person.id) ? 'performed' : 'attended',
      saw_character_ids: cast.filter((other) => other.id !== person.id).map((other) => other.id),
      emotional_tone: placements.find((p) => p.character_id === person.id)?.place === 1
        ? 'energized'
        : (performedIds.has(person.id) ? 'enjoyed' : 'enjoyed'),
      memory_strength: performedIds.has(person.id) ? 'strong' : 'moderate',
      notes: performedIds.has(person.id)
        ? (performances.find((p) => p.character_id === person.id)?.act || 'Performed')
        : 'In the audience',
    }));

    const memories = cast.map((person) => {
      const performance = performances.find((p) => p.character_id === person.id);
      const placement = placements.find((p) => p.character_id === person.id);
      const description = performance
        ? `Performed at ${event.name}${location?.name ? ` at ${location.name}` : ''}: ${performance.act}${placement ? ` — finished ${placement.place === 1 ? 'first' : `${placement.place}${placement.place === 2 ? 'nd' : placement.place === 3 ? 'rd' : 'th'}`}` : ''}.`
        : `Was in the audience at ${event.name}${location?.name ? ` at ${location.name}` : ''}. ${summary}`;
      return {
        character_id: person.id,
        title: event.name,
        description,
        emotional_impact: placement?.place === 1 ? 'thrilled' : performance ? 'proud' : 'entertained',
        timestamp: ranAt,
        source_context: `community_event:${event.id}`,
      };
    });

    // Participation is the record The Weekly and Public Recognition already read, so it is
    // written first and its outcome reported — a silent failure here would look like an
    // evening nobody attended.
    let participationRecorded = false;
    try {
      await base44.asServiceRole.entities.EventParticipation.bulkCreate(participations);
      participationRecorded = true;
    } catch (_) {
      participationRecorded = false;
    }

    let memoriesRecorded = false;
    try {
      await base44.asServiceRole.entities.Memory.bulkCreate(memories);
      memoriesRecorded = true;
    } catch (_) {
      memoriesRecorded = false;
    }

    await base44.asServiceRole.entities.CommunityEvent.update(event.id, {
      outcome,
      participations_count: (event.participations_count || 0) + cast.length,
      last_occurrence_date: ranAt,
    }).catch(() => null);

    // ── PUT THE EVENING ON TELEVISION ────────────────────────────────────
    // A community broadcast of what actually happened — the same evening, not a second one.
    const narrationLines = (Array.isArray(written?.narration_lines) ? written.narration_lines : [])
      .map((line) => clean(line))
      .filter(Boolean)
      .slice(0, 7);

    const segments = [
      {
        kind: 'title_card',
        heading: event.name,
        on_screen_text: `DiGi Community · ${location?.name || event.location_name || ''}`.trim(),
        narration: `From ${location?.name || event.location_name || 'the community'}, this is ${event.name}.`,
        duration_seconds: 8,
      },
      ...narrationLines.map((line, index) => ({
        kind: index === 0 ? 'highlight' : 'performance',
        heading: index === 0 ? 'The evening' : (performances[index - 1]?.character_name || event.name),
        on_screen_text: performances[index - 1]?.character_name || '',
        narration: line,
        speaker: null,
        image_url: '',
        caption: '',
        duration_seconds: speakingLength(line),
      })),
      {
        kind: 'sign_off',
        heading: winner ? `${winner.character_name} takes first place` : 'Good night',
        on_screen_text: summary.slice(0, 160),
        narration: winner
          ? `${winner.character_name} takes first place. ${summary}`
          : summary,
        duration_seconds: speakingLength(summary),
      },
    ];

    const program = await base44.asServiceRole.entities.TelevisionProgram.create({
      title: event.name,
      kind: 'community',
      channel: 'DiGi Community',
      air_date: new Date().toLocaleDateString('en-CA', { timeZone: 'America/New_York' }),
      owner_email: actingEmail,
      is_network: false,
      status: 'ready',
      synopsis: summary.slice(0, 300),
      host_name: nameOf(hostId),
      guest_names: cast.filter((c) => c.id !== hostId).map((c) => c.name).slice(0, 4),
      source_event_id: event.id,
      related_character_ids: cast.map((c) => c.id),
      related_location_id: event.location_id || null,
      related_location_name: location?.name || event.location_name || null,
      segments,
      generated_at: ranAt,
    }).catch(() => null);

    return Response.json({
      success: true,
      outcome,
      program_id: program?.id || null,
      participants: cast.length,
      participation_recorded: participationRecorded,
      memories_recorded: memoriesRecorded,
    });
  } catch (error) {
    return Response.json({ error: error.message }, { status: 500 });
  }
});