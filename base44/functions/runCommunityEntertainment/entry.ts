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

// Build marker: format-governed results and per-act imagery (2026-12-24).
const ENTERTAINMENT_FORMATS = ['talent_show', 'concert', 'comedy_night', 'competition', 'showcase', 'open_mic'];

// Only a competition or a talent show is judged. A festival, a concert, a showcase, an open
// mic and a comedy night are performers entertaining an audience: no judges, no scoring, no
// rankings, no placements and no winner.
const COMPETITIVE_FORMATS = ['competition', 'talent_show'];

/**
 * What kind of evening this actually is.
 *
 * The event's own nature decides how it is presented — never the fact that several people
 * performed. A stored entertainment_format is honoured; when the record carries none, the
 * event's own name and description say what it is (AmpFest and PulseFest are music
 * festivals, not competitions).
 */
const resolveFormat = (event) => {
  if (ENTERTAINMENT_FORMATS.includes(event?.entertainment_format)) return event.entertainment_format;
  const text = `${event?.name || ''} ${event?.description || ''}`.toLowerCase();
  if (/festival|fest\b|concert|live music|tour\b|gig\b/.test(text)) return 'concert';
  if (/talent/.test(text)) return 'talent_show';
  if (/competition|contest|battle|championship|\bslam\b/.test(text)) return 'competition';
  if (/open mic|open-mic/.test(text)) return 'open_mic';
  if (/comedy|stand-up|standup/.test(text)) return 'comedy_night';
  if (event?.event_type === 'entertainment') return 'showcase';
  return null;
};

// How widely known a person already is, read from their existing Public Relations record.
// This weights casting and billing; it calculates nothing and stores nothing.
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

    const format = resolveFormat(event);
    if (!format) {
      return Response.json({ error: 'That event is not an entertainment event.' }, { status: 400 });
    }

    // The format — not the number of performers — decides whether this evening is judged.
    const competitive = COMPETITIVE_FORMATS.includes(format);
    const formatLabel = format.replace(/_/g, ' ');

    // Already run: an evening happens once. A second request returns what happened — and the
    // broadcast it is already on, so the completed show stays reachable without being staged
    // again. Watching is never running again.
    // (The card also resolves this broadcast itself from the event it came from.)
    if (event.outcome?.ran_at) {
      const existingProgram = await base44.asServiceRole.entities.TelevisionProgram
        .filter({ source_event_id: event.id }, '-created_date', 1)
        .catch(() => []);
      return Response.json({
        success: true,
        outcome: event.outcome,
        program_id: existingProgram?.[0]?.id || null,
        already_run: true,
      });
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
        let committed = null;
        try {
          const res = await base44.asServiceRole.functions.invoke('enforceCharacterLocationPresence', {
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
          committed = res?.data || res;
        } catch (_) { committed = null; }

        // ── ONLY AN ACTUAL ARRIVAL COUNTS ───────────────────────────────────
        // The authority's own committed result is what establishes presence. A refused,
        // deferred or rejected move means the person is NOT there — and a decision in memory
        // is never allowed to stand in for an arrival that did not happen.
        const accepted = ['accepted', 'redirected', 'modified'].includes(committed?.disposition);
        if (!accepted) continue;

        const result = committed?.committed_result || {};
        person.resolved_current_location_id = result.resolved_current_location_id || 'rabbit_hole';
        person.resolved_current_location_name = result.resolved_current_location_name || event.location_name;
        person.resolved_location_type = result.resolved_location_type || 'rabbit_hole';
        person.resolved_presence_status = result.resolved_presence_status || 'visiting';
        person.resolved_source_reason = `community_event_attendance: ${event.name}`;
        await base44.asServiceRole.entities.Character
          .update(person.id, { current_activity: `at ${event.name}` })
          .catch(() => {});
      }
    }

    // ── ATTENDANCE IS PRESENCE, NOT MEMBERSHIP OF AN ACCOUNT ────────────────
    // A venue with no built record is a rabbit-hole venue: the event's own venue name is
    // its identity. Being on the account establishes nothing, and neither does an intention:
    // a person is in the room when their OWN presence says so — which only the authoritative
    // move can write. A commitment whose time has passed is a due intention, not a body in
    // the room; it may cause the move above, never substitute for it.
    // Potential attendance stays potential, and an event nobody came to is reported as such.
    const venueKey = clean(event.location_name).toLowerCase();

    const present = (roster || []).filter((character) => {
      if (!character || character.life_status === 'deceased' || character.status === 'deleted') return false;
      if (character.is_jailed === true || character.house_arrest_active === true) return false;
      if (!event.location_id) {
        const theirPlace = clean(character.resolved_current_location_name).toLowerCase();
        return !!venueKey && theirPlace === venueKey;
      }
      if (character.resolved_current_location_id === event.location_id) return true;
      if (residentIds.has(character.id)) return true;
      return false;
    });

    // ── ESTABLISHED DIGI RADIO ARTISTS ARE CONSIDERED, NEVER ASSUMED ────────
    // The collective catalog says who records; the connected character id is that association.
    // Their own professional information decides the role, and their existing Public Relations
    // record says how prominent the billing is. None of that is a booking, and none of it is
    // attendance — an artist is on the stage only once their own presence says they are here.
    const MUSICAL_FORMATS = ['concert', 'talent_show', 'open_mic', 'showcase'];
    const isMusicalEvening = MUSICAL_FORMATS.includes(format)
      || /music|concert|sing|band|song|album|tour|festival/i.test(`${event.name} ${event.description || ''} ${event.event_type || ''}`);

    // Professional information only — what an audience would know about the act.
    let radioArtists = [];
    let radioCandidates = [];
    let standingOf = new Map();

    if (isMusicalEvening) {
      const catalog = await base44.asServiceRole.entities.MusicCatalogEntry
        .filter({ is_official: true }, 'created_date', 300).catch(() => []);
      const songsByArtist = new Map();
      for (const entry of (catalog || [])) {
        if (!entry?.artist_character_id || !clean(entry.title)) continue;
        if (!songsByArtist.has(entry.artist_character_id)) songsByArtist.set(entry.artist_character_id, []);
        songsByArtist.get(entry.artist_character_id).push(entry);
      }
      const artistIds = [...songsByArtist.keys()];
      const artistChars = artistIds.length
        ? await base44.asServiceRole.entities.Character
          .filter({ id: { $in: artistIds } }, null, artistIds.length).catch(() => [])
        : [];
      // Their existing Public Relations record, read exactly as recorded. No equivalency table,
      // no attention threshold and no second fame measure is introduced.
      const profiles = artistIds.length
        ? await base44.asServiceRole.entities.PublicProfile
          .filter({ character_id: { $in: artistIds } }, null, artistIds.length).catch(() => [])
        : [];
      standingOf = new Map((profiles || []).map((p) => [p.character_id, p]));
      const eventWords = `${event.name} ${event.event_type || ''} ${format} ${event.description || ''} ${event.vibe || ''}`.toLowerCase();

      radioCandidates = (artistChars || [])
        .filter((c) => c && c.life_status !== 'deceased' && c.status !== 'deleted')
        .filter((c) => c.is_jailed !== true && c.house_arrest_active !== true)
        .map((c) => {
          const songs = (songsByArtist.get(c.id) || []).filter((e) => clean(e.title));
          // Contextual suitability only: an act whose own work answers this evening is offered
          // first. Recognition is not scored — it travels as the standing already recorded.
          const words = songs
            .flatMap((s) => `${s.genre || ''} ${s.subgenre || ''} ${s.mood || ''}`.toLowerCase().split(/[^a-z0-9]+/))
            .filter((w) => w.length >= 4);
          return { person: c, songs, fit: words.filter((w) => eventWords.includes(w)).length };
        })
        .filter((row) => row.songs.length > 0)
        .sort((a, b) => b.fit - a.fit)
        .slice(0, 4);
    }

    // ── ONLY A CONFIRMED ARRIVAL AT THIS VENUE PUTS ANYONE ON THE STAGE ─────
    // Their own presence is the authority. A refusal, a deferral, or a redirect somewhere else
    // means they are not here, and the evening is staged without them by the existing fictional
    // performer fallback. No commitment, stay arrangement, work or school obligation, sleep or
    // travel requirement is overridden for a show.
    if (isMusicalEvening && radioCandidates.length) {
      for (const candidate of radioCandidates) {
        if (radioArtists.length >= 2) break;

        const theirPlaceId = candidate.person.resolved_current_location_id;
        const theirPlaceName = clean(candidate.person.resolved_current_location_name).toLowerCase();
        const alreadyHere = event.location_id
          ? theirPlaceId === event.location_id
          : (!!venueKey && theirPlaceName === venueKey);

        let arrived = alreadyHere;

        if (!arrived && (autonomous || eventHasBegun)) {
          let committed = null;
          try {
            const res = await base44.asServiceRole.functions.invoke('enforceCharacterLocationPresence', {
              character_id: candidate.person.id,
              owner_email: candidate.person.owner_email || actingEmail,
              requested_presence_status: 'visiting',
              // The venue as the event names it. Whether that place is an ordinary location, a
              // destination or a rabbit hole is resolved by the authority from the record —
              // never asserted by this caller.
              requested_location_id: event.location_id || 'rabbit_hole',
              requested_location_name: event.location_name,
              requested_source_reason: `scheduled_performance: ${event.name}`,
              requested_relocation: true,
            });
            committed = res?.data || res;
          } catch (_) { committed = null; }

          const result = committed?.committed_result || {};
          // A redirected or modified outcome counts only when the authoritative result actually
          // places them at this venue. It is never assumed from the request.
          arrived = event.location_id
            ? result.resolved_current_location_id === event.location_id
            : (!!venueKey && clean(result.resolved_current_location_name).toLowerCase() === venueKey);
        }

        if (!arrived) continue;   // that act on the bill goes to a fictional performer instead

        if (!alreadyHere) {
          present.push({
            ...candidate.person,
            resolved_presence_status: 'visiting',
            resolved_current_location_id: event.location_id || candidate.person.resolved_current_location_id,
            resolved_current_location_name: event.location_name || candidate.person.resolved_current_location_name,
          });
        }

        // Written only now that the arrival is established.
        await base44.asServiceRole.entities.Character
          .update(candidate.person.id, { current_activity: `performing at ${event.name}` })
          .catch(() => {});

        const standing = standingOf.get(candidate.person.id) || {};
        radioArtists.push({
          character_id: candidate.person.id,
          name: clean(candidate.person.name || candidate.person.display_name),
          // The professional recording name is what the billing uses; the character id stays
          // the authority for likeness, continuity and participation.
          artistName: clean(candidate.songs[0]?.artist_name) || clean(candidate.person.name || candidate.person.display_name),
          // Their established professional identity and Public Relations standing, exactly as
          // recorded. No private character information is carried into entertainment generation.
          occupation: clean(candidate.person.occupation),
          recognition_level: standing.recognition_level || null,
          songs: candidate.songs.map((e) => ({
            id: e.id,
            title: clean(e.title),
            artist_name: clean(e.artist_name),
            genre: clean(e.genre),
            subgenre: clean(e.subgenre),
            mood: clean(e.mood),
            songwriters: clean(e.songwriters),
            meaning: clean(e.meaning_themes).slice(0, 240),
            cover_image_url: e.cover_image_url || null,
          })),
        });
      }
    }

    if (present.length === 0) {
      return Response.json({
        success: true,
        participants: 0,
        message: 'Nobody is at that location, so nothing happened there yet.',
      });
    }

    // An established artist in the room leads the evening; everyone else present follows.
    const cast = Array.from(new Map([
      ...radioArtists.slice(0, 2).map((a) => ({ id: a.character_id, name: a.name })),
      ...present.map((c) => ({ id: c.id, name: clean(c.name || c.display_name) })),
    ].map((person) => [person.id, person])).values()).slice(0, 6);

    // ── WRITE THE EVENING ─────────────────────────────────────────────────
    const written = await base44.asServiceRole.integrations.Core.InvokeLLM({
      prompt: `You are staging one evening at "${event.name}" — a ${format.replace(/_/g, ' ')} at ${location?.name || event.location_name || 'a local venue'} in a living world.

The people in this world who are actually at the venue tonight are listed below. They are the people of this world who are here. Write the evening as it happened, using them and only what the venue and the event already are.

RULES
- Write this evening as it happened in this world. Everyone on this stage is an entertainer who belongs here. Never describe anyone as fictional, invented, generated, simulated, virtual, synthetic, made-up or otherwise not a real person — and never use those words anywhere in your output: not in the summary, an act, a note, a placement or a narration line.
- Any performer who is an established person in this world is one of the listed people. Never attribute an act to an established person who is not listed.
- A performer who is not one of the listed people is simply another act on the bill: give them their own stage name, their own act and their own material, and introduce them the way a host would introduce a guest act. They are never an established person's name, likeness, songs or billing.
- Give an established person priority for the role their own established abilities fit. When that person cannot legitimately be here, or is not suited to it, that act belongs to another act on the bill instead. Priority applies to each act on the bill, not to the whole evening.
- Write what each performer actually did on stage — specific and concrete, not generic praise.
- Do not create a relationship, a history, a crime, a job or a school change, and do not state anything about these people outside this evening.
- No real-world celebrities, no real-world names, no real-world songs.

THIS EVENING'S FORMAT
${competitive
  ? `This is a judged ${formatLabel}. Judge each act honestly, and give placements and one winner, with the reasoning a real judge would give. The result must be plausible from what the performances were.`
  : `This is a ${formatLabel} — a live show for an audience, not a competition. There are NO judges, NO scoring, NO rankings, NO placements and NO winner. Nobody is announced as first place, best act or winner, and no act is judged or compared competitively. Write it as a live bill: a host welcoming the crowd, an opening act, supporting acts, featured performers, a headliner, audience reactions between sets, and a closing performance with closing remarks.`}

LISTED PEOPLE
${JSON.stringify(cast, null, 2)}

ESTABLISHED DIGI RADIO ARTISTS IN THE ROOM
${radioArtists.length ? JSON.stringify(radioArtists, null, 2) : 'None tonight.'}

HOW TO USE THE CATALOG
- Bill an artist under their professional recording name (artistName), even when it differs from the name they are known by personally. It is the same person; the character id stays the authority for who they are.
- A listed Digi Radio artist performs one of their OWN listed songs, named exactly as it is listed. Never invent a song for them, never substitute a different song, and never give their song to somebody else.
- Their genre, mood and what the song is about shape how the performance is described and how the room receives it.
- The songwriter credit listed belongs to whoever it names. The performer performs the song; they claim to have written it only when the credit says so. When no credit is listed, nobody states who wrote it.
- An artist's songs are their work, not their autobiography: never claim a lyric happened to them personally.
- When a listed Digi Radio artist performs, set performed_song_id to the id of the listed song they actually performed. Choose the song that fits this evening — its genre, mood and meaning against the event — not simply the first one listed.
- A performer's role follows their own established professional abilities: a vocalist sings, a rapper raps, an instrumentalist plays what they play. Never hand someone an instrument or a role their own professional identity does not support.
- A fictional act is its own act: never an established artist's name, likeness, songs or billing, even when it takes the place that artist would have had.
- For a fictional performer, leave character_id empty and give performer_name. For an established person, give character_id.

Return the evening: a host, a short summary of what happened, one performance entry per act that performed, ${competitive ? 'the placements, ' : 'an empty placements list, '}and 5 to 7 short narration lines that could be read over the evening's broadcast.`,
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
                // The established person, when the performer is one. Empty for a fictional act.
                character_id: { type: 'string' },
                // The stage name of a fictional performer created for this evening.
                performer_name: { type: 'string' },
                act: { type: 'string' },
                note: { type: 'string' },
                // The exact catalog recording performed, chosen from that artist's own list.
                performed_song_id: { type: 'string' },
              },
            },
          },
          placements: {
            type: 'array',
            items: {
              type: 'object',
              properties: {
                character_id: { type: 'string' },
                performer_name: { type: 'string' },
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

    // A performance belongs to an established person only when that person is actually in the
    // cast. A fictional act is recorded as its own act — no character id, no participation, no
    // memory, and never an established person's name, likeness or catalog — and it stands on the
    // same bill as established performers rather than replacing the whole evening.
    const establishedId = (p) => (cast.some((c) => c.id === p.character_id) ? p.character_id : null);
    const fictionalName = (p) => (establishedId(p) ? null : clean(p.performer_name) || null);

    const performances = (Array.isArray(written?.performances) ? written.performances : [])
      .filter((p) => establishedId(p) || fictionalName(p))
      .map((p) => ({
        character_id: establishedId(p),
        character_name: establishedId(p) ? nameOf(p.character_id) : null,
        performer_name: fictionalName(p),
        act: clean(p.act).slice(0, 200),
        note: clean(p.note).slice(0, 300),
        // The recording that was actually performed — identity kept, never re-guessed later.
        song: (() => {
          const artist = radioArtists.find((a) => a.character_id === p.character_id);
          const song = artist?.songs.find((s) => s.id === p.performed_song_id) || null;
          return song
            ? {
              id: song.id,
              title: song.title,
              artist_name: song.artist_name,
              cover_image_url: song.cover_image_url,
              character_id: p.character_id,
              character_name: nameOf(p.character_id),
            }
            : null;
        })(),
      }));

    // Only a judged evening has placements. A festival or any other show for an audience
    // keeps none, however many acts performed, and nobody is announced as a winner.
    const placements = competitive
      ? (Array.isArray(written?.placements) ? written.placements : [])
        .filter((p) => (establishedId(p) || fictionalName(p)) && Number.isFinite(Number(p.place)))
        .map((p) => ({
          character_id: establishedId(p),
          character_name: establishedId(p) ? nameOf(p.character_id) : null,
          performer_name: fictionalName(p),
          place: Number(p.place),
          note: clean(p.note).slice(0, 300),
        }))
        .sort((a, b) => a.place - b.place)
      : [];

    const winner = competitive ? (placements.find((p) => p.place === 1) || null) : null;
    const summary = clean(written?.summary) || `${event.name} took place at ${location?.name || event.location_name || 'the venue'}.`;
    const ranAt = new Date().toISOString();

    const outcome = {
      ran_at: ranAt,
      summary,
      host_character_id: hostId,
      host_character_name: nameOf(hostId),
      winner_character_id: winner?.character_id || null,
      winner_character_name: winner?.character_name || winner?.performer_name || null,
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

    // ── THE PROGRAM, AS IT WILL BE WATCHED ────────────────────────────────
    // One segment per performance, so the name on screen always matches what is being
    // described — the picture, the caption and the narration all belong to the same act.
    const venueName = location?.name || event.location_name || 'the venue';

    const venueRefs = [
      ...(location?.image_urls || []),
      ...((location?.zones || []).flatMap((zone) => zone.image_urls || [])),
    ].filter((url) => typeof url === 'string' && url.startsWith('https://media.base44.com/')).slice(0, 3);

    const avatarOf = (characterId) => {
      const record = (roster || []).find((c) => c.id === characterId);
      const url = record?.avatar_url;
      return typeof url === 'string' && url.startsWith('https://media.base44.com/') ? url : null;
    };

    const picture = async (prompt, refs) => {
      try {
        const result = await base44.asServiceRole.integrations.Core.GenerateImage({
          prompt,
          aspect_ratio: '16:9',
          existing_image_urls: (refs || []).filter(Boolean).slice(0, 4),
        });
        return result?.url || null;
      } catch (_) {
        return null;
      }
    };

    const openingLine = clean(narrationLines[0]) || summary;

    const segments = [
      {
        kind: 'title_card',
        heading: event.name,
        on_screen_text: `DiGi Community · ${venueName}`,
        narration: `From ${venueName}, this is ${event.name}.`,
        image_url: '',
        caption: venueName,
        duration_seconds: 8,
      },
      {
        kind: 'highlight',
        heading: nameOf(hostId) ? `${nameOf(hostId)} hosts` : 'The evening',
        on_screen_text: nameOf(hostId) || '',
        narration: openingLine,
        speaker: nameOf(hostId),
        image_url: '',
        caption: '',
        duration_seconds: speakingLength(openingLine),
      },
      ...performances.map((performance) => ({
        kind: 'performance',
        heading: performance.character_name || performance.performer_name,
        on_screen_text: performance.act,
        narration: performance.note || performance.act,
        speaker: performance.character_name || performance.performer_name,
        image_url: '',
        caption: performance.song?.title || '',
        duration_seconds: speakingLength(performance.note || performance.act),
      })),
      // The evening points to the recording that was actually performed — the existing DiGi
      // Radio catalog, never a copy of the file and never a second player.
      ...(() => {
        const performed = performances.find((p) => p.song);
        if (!performed) return [];
        const song = performed.song;
        const billing = song.artist_name || performed.character_name;
        return [{
          kind: 'listing',
          heading: 'Listen on DiGi Radio',
          on_screen_text: `${billing} — ${song.title}`,
          narration: `${billing} performed "${song.title}" tonight. You can hear it now on DiGi Radio.`,
          image_url: song.cover_image_url || '',
          caption: song.title,
          duration_seconds: 8,
        }];
      })(),
      {
        kind: 'sign_off',
        heading: winner
          ? `${winner.character_name || winner.performer_name} takes first place`
          : 'Good night',
        on_screen_text: summary.slice(0, 160),
        narration: winner
          ? `${winner.character_name || winner.performer_name} takes first place. ${summary}`
          : summary,
        duration_seconds: speakingLength(summary),
      },
    ];

    // ── THE PICTURE FOR EACH SEGMENT ──────────────────────────────────────
    // Every segment is given its own scene: the venue, the stage, the audience and the act
    // that is on. An established performer's own portrait travels with the request, so the
    // person on screen is that person. Album artwork stays where it belongs — the DiGi Radio
    // segment — and never stands in for a performance.
    const toIllustrate = segments.filter((segment) => segment.kind !== 'listing');
    const illustrations = await Promise.all(toIllustrate.map((segment) => {
      if (segment.kind === 'title_card') {
        return picture(
          `Wide establishing photograph of ${venueName} during ${event.name}: the grounds and the main stage, lighting rig and video wall lit up, a large crowd facing the stage at night. ${clean(event.description)} Photorealistic live-event photography, cinematic stage lighting, wide 16:9 composition.`,
          venueRefs,
        );
      }
      if (segment.kind === 'highlight') {
        return picture(
          `Live event photograph at ${venueName} during ${event.name}: the host ${nameOf(hostId) || 'of the evening'} on the main stage with a microphone, speaking to the crowd, stage lights behind them. Photorealistic live-event photography, wide 16:9 composition.`,
          [avatarOf(hostId), ...venueRefs],
        );
      }
      if (segment.kind === 'performance') {
        const performerId = performances.find((p) => (p.character_name || p.performer_name) === segment.heading)?.character_id;
        return picture(
          `Live performance photograph at ${venueName} during ${event.name}: ${segment.heading} on the main stage, ${segment.on_screen_text || 'performing'}. Stage lighting and atmosphere of a ${formatLabel}, the audience visible in the foreground, wide 16:9 composition. Photorealistic live-event photography.`,
          [avatarOf(performerId), ...venueRefs],
        );
      }
      return picture(
        `The closing moment of ${event.name} at ${venueName}: the stage bathed in light, the crowd cheering and lit up, wide 16:9 composition. Photorealistic live-event photography.`,
        venueRefs,
      );
    }));

    toIllustrate.forEach((segment, index) => {
      segment.image_url = illustrations[index] || '';
    });

    const program = await base44.asServiceRole.entities.TelevisionProgram.create({
      title: event.name,
      kind: 'community',
      channel: 'DiGi Community',
      air_date: new Date().toLocaleDateString('en-CA', { timeZone: 'America/New_York' }),
      owner_email: actingEmail,
      // A community broadcast is shared across accounts: the completed event's show is
      // watchable by anyone who can see that event. It grants no editing.
      is_network: true,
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