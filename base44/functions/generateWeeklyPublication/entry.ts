import { createClientFromRequest } from 'npm:@base44/sdk@0.8.40';
import { buildFallbackPlacePool } from './fallbackPremises.ts';
import { buildFallbackPrompt } from './fallbackPrompt.ts';
import { buildEditionPlan, classifyEditionArticles, isOriginalReporting } from './origin.ts';
import {
  buildParticipantIndex,
  resolveArticleParticipants,
  resolveArticleDepictedIds,
} from './participants.ts';

/**
 * generateWeeklyPublication
 *
 * Modes:
 *   official        — Scheduled Sunday publication. Covers the previous complete
 *                     7-day period. Creates a new numbered edition.
 *   manual_refresh  — User-requested up-to-date view. Covers this week's Sunday
 *                     through now. Updates the existing manual_refresh edition for
 *                     this week in place (does NOT create a new numbered edition).
 *
 * Source material: completed StoryEvents, CommunityEvents, EventParticipation,
 * and PublicProfile.public_record entries within the date window. No fabrication.
 *
 * Output: actual short newspaper articles with a required headline image.
 */

// Fictional reporter names for bylines
const REPORTER_NAMES = [
  'Jordan Price', 'Maya Carter', 'Devon Brooks', 'Aisha Patel',
  'Marcus Chen', 'Riley Foster', 'Nadia Kim', 'Trevor Hayes',
  'Lena Rodriguez', 'Caleb Wells',
];

function pickReporter() {
  return REPORTER_NAMES[Math.floor(Math.random() * REPORTER_NAMES.length)];
}

/**
 * THE NEWSROOM — the paper's own employees, read from the workplace record that already
 * employs them. A person's established job title decides what they may be credited with:
 * editorial staff take bylines, photographers take photo credits. Nothing is assigned here
 * and no contribution is invented — a credit is only a name on a page, and it never moves
 * anyone, changes a shift or overrides where they actually are.
 *
 * Resolved dynamically, so a future hire at The Weekly is picked up with no change here.
 */
async function resolveNewsroom(base44, roster, places) {
  try {
    const list = places?.length
      ? places
      : (await base44.asServiceRole.entities.LocationReference.list(null, 150).catch(() => []) || []);
    // THE WORKPLACE IS IDENTIFIED BY ITS OWN NAME, EXACTLY. A substring match found a
    // "Weekly Tribune" or a "Weekly Newsstand" and credited its staff as this paper's.
    // The paper is a workplace inside a parent property — its own record is the authority,
    // and the parent is only the property that contains it.
    const norm = (v) => String(v || '').trim().toLowerCase().replace(/\s+/g, ' ');
    let weeklyWorkplace = null;
    let weeklyPlace = null;
    for (const p of (list || [])) {
      const w = (p?.workplaces || []).find((wp) => norm(wp?.name) === 'the weekly' && wp?.workplace_id);
      if (w) { weeklyWorkplace = w; weeklyPlace = p; break; }
    }
    if (!weeklyWorkplace) return [];
    // THE WORKPLACE'S OWN EMPLOYEES, AND NOBODY ELSE. The parent property's general roster
    // is a different list: borrowing it would credit a fitness instructor or a coordinator
    // as a reporter, and an empty newsroom roster never authorizes that substitution.
    const staffIds = (weeklyWorkplace.worker_character_ids || []).filter(Boolean);
    if (staffIds.length === 0) return [];
    // A position is read only for the people this workplace actually employs — the parent's
    // title map is keyed by character, so scoping by staffIds keeps unrelated property
    // employment out of the paper entirely.
    const titles = { ...(weeklyPlace.worker_job_titles || {}) };
    const byId = new Map((roster || []).map((c) => [c?.id, c]));
    const staff = [];
    for (const id of staffIds) {
      // The roster handed in is one page of the world, not the whole of it. An employee who
      // is not on that page is still this paper's employee, so they are read directly by the
      // id their own workplace already lists — never dropped, and never replaced by someone
      // else who happens to work in the same parent property.
      let person = byId.get(id);
      if (!person) person = await base44.asServiceRole.entities.Character.get(id).catch(() => null);
      if (!person) continue;
      const role = String(titles[id] || person.occupation || 'Staff').trim();
      const t = role.toLowerCase();
      const creditAs = /photo/.test(t) ? 'photographer'
        : /(editor|reporter|writer|journalist|columnist|correspondent)/.test(t) ? 'editorial'
        : 'other';
      const name = person.name || person.display_name || null;
      if (!name || creditAs === 'other') continue;
      staff.push({ name, role, credit_as: creditAs });
    }
    return staff;
  } catch (_) {
    return [];
  }
}

// ── CDN URL UTILITIES (aligned with generateImageAsync proven pathway) ───────
function toPublicCDN(url) {
  if (!url || typeof url !== 'string') return url;
  if (url.startsWith('https://media.base44.com/')) return url;
  const match = url.match(/https:\/\/base44\.app\/api\/apps\/[^\/]+\/files\/mp\/public\/([^\/]+\/[^?]+)/);
  if (match) return `https://media.base44.com/images/public/${match[1]}`;
  return url;
}

function isAccessible(url) {
  if (!url || typeof url !== 'string') return false;
  if (!url.startsWith('https://')) return false;
  if (url.includes('/files/mp/private/') || url.includes('/files/private/')) return false;
  if (url.includes('?token=') || url.includes('?signed=') || url.includes('X-Amz-Signature')) return false;
  if (url.includes('base44.app/api/apps/')) return false;
  return true;
}

function cdnFilter(urls) {
  return (urls || []).map(toPublicCDN).filter(isAccessible);
}

// Resolve a character's authoritative reference images with the SAME pathway the
// app's Story Event images already use: the AVATAR is the character's canonical
// face and is always included first, reference photographs follow. Previously the
// avatar was dropped as soon as any loose reference photo existed, and a character
// whose only imagery lived behind a private URL resolved to nothing at all — the
// article photograph then fell back to a generic person.
function resolveCharacterRefImages(charRecord) {
  if (!charRecord) return [];
  const out = [];
  const pushUrl = (url) => {
    const pub = toPublicCDN(url);
    if (!pub || !isAccessible(pub) || out.includes(pub)) return;
    out.push(pub);
  };
  pushUrl(charRecord.avatar_url);
  pushUrl(charRecord.image_avatar_url);
  // Original avatar reference photos are never supplied here. They exist to create the
  // avatar, and the clothing they depict is not this character's established clothing.
  return out.slice(0, 2);
}

// Build appearance lock text from character record — aligned with the proven
// generateImageAsync buildAppearanceLockText: ethnicity-first, anti-whitewashing
// guards, hair-type-specific rejection rules, canonical-hierarchy declaration.
function buildAppearanceLockText(rec) {
  if (!rec) return null;
  const lock = rec.appearance_lock || {};
  const ethnicities = (rec.ethnicities || []).filter(Boolean);
  const skinTone = lock.skin_tone || null;
  const hairstyle = lock.hairstyle || lock.hair_type || null;
  const facialHair = lock.facial_hair || null;
  const bodyType = lock.body_type || lock.overall_aesthetic || null;
  const hasAny = ethnicities.length > 0 || skinTone || hairstyle || facialHair || bodyType;
  if (!hasAny) return null;
  const r = [];
  if (ethnicities.length > 0) {
    r.push(`ETHNICITY / RACE: ${ethnicities.join(', ')} — render EXACTLY this ethnicity. ⛔ DO NOT default to Caucasian/white/European. ⛔ DO NOT soften, lighten, or alter ethnic features toward any other baseline.`);
  }
  if (skinTone) {
    const skinLower = skinTone.toLowerCase();
    const hasAmbiguousLight = /\b(light|caramel|honey|tan|medium)\b/.test(skinLower);
    const hasBlackOrAA = ethnicities.some(e => /\b(black|african american|afro)\b/i.test(e));
    if (hasAmbiguousLight && hasBlackOrAA) {
      r.push(`SKIN TONE: ${skinTone} — warm brown melanated skin tone. ⛔ DO NOT render as pale, fair, or Caucasian-light. ⛔ DO NOT interpret "light" as white or European.`);
    } else {
      r.push(`SKIN TONE: ${skinTone} — do not lighten, soften, or alter in any direction.`);
    }
  }
  if (hairstyle) {
    r.push(`HAIR: ${hairstyle}`);
    if (/dreadlocks?|locs?/i.test(hairstyle)) r.push('⛔ REJECT: fade, short, bald, generic curls — DREADLOCKS ONLY');
    else if (/long hair/i.test(hairstyle)) r.push('⛔ REJECT: short, buzz, fade, cropped — LONG HAIR ONLY');
    else if (/afro/i.test(hairstyle)) r.push('⛔ REJECT: straight, slicked, fade — AFRO ONLY');
    else if (/braids?|cornrows/i.test(hairstyle)) r.push('⛔ REJECT: loose/straight/fade — BRAIDS ONLY');
  }
  if (facialHair) {
    r.push(`FACIAL HAIR: ${facialHair}`);
    if (/clean-?shaven|no facial hair/i.test(facialHair)) r.push('⛔ REJECT beard/stubble — CLEAN-SHAVEN ONLY');
    else r.push(`⛔ REJECT clean-shaven — ${facialHair} MUST EXIST`);
  }
  if (bodyType) r.push(`BODY TYPE: ${bodyType} — do not slim, bulk, age-down, or beautify beyond what is described.`);
  r.push('CANONICAL > REFS > PROMPT. Prompt controls pose/scene ONLY — NOT ethnicity/hair/face/skin/body.');
  return r.join('\n');
}

Deno.serve(async (req) => {
  try {
    const base44 = createClientFromRequest(req);
    const user = await base44.auth.me().catch(() => null);

    let payload = {};
    try { payload = await req.json(); } catch (_) {}
    const mode = payload.mode === 'manual_refresh' ? 'manual_refresh' : 'official';

    // ── VERIFICATION RUN ──────────────────────────────────────────────────
    // A dry run executes the real pipeline — the real prompt, the real writer, the real
    // classification, participant resolution and photograph decisions — and writes
    // nothing: no edition record, no public-profile stamp, no image, no world change.
    // It exists so a generation pathway can be exercised with isolated, clearly
    // non-canon material instead of being "verified" by inspection or by an early return.
    const dryRun = payload.dry_run === true;
    const fixture = dryRun && payload.fixture && typeof payload.fixture === 'object' ? payload.fixture : null;
    const imageDiagnostics: any[] = [];

    // A verification run may instead hand in finished article objects, to exercise the
    // real classification and the real participant resolution against deliberately
    // adversarial input — an original article carrying an established id, a real story
    // whose returned associations were left empty. Nothing is generated and nothing is
    // written; the outcome is the actual behaviour of the code under test.
    if (dryRun && Array.isArray(fixture?.articles)) {
      const protectionIndex = buildParticipantIndex(fixture.material || []);
      const classified = classifyEditionArticles(
        { headliner: null, sections: fixture.articles },
        { plan: buildEditionPlan(fixture.material || []) },
      );
      return Response.json({
        success: true,
        dry_run: true,
        branch: 'article_protection',
        articles: (classified.sections || []).map((a) => ({
          title: a.title || null,
          origin: isOriginalReporting(a) ? 'original' : 'actual',
          character_ids_after_classification: a.character_ids || [],
          story_event_ids_after_classification: a.story_event_ids || [],
          image_depicts_characters_after_classification: a.image_depicts_characters,
          resolved_participant_ids: resolveArticleParticipants(a, protectionIndex),
          depicted_ids: resolveArticleDepictedIds(a, protectionIndex),
        })),
      });
    }

    // ── EASTERN TIME DATE WINDOW ──────────────────────────────────────────
    const nowET = new Date(new Date().toLocaleString('en-US', { timeZone: 'America/New_York' }));
    const dayOfWeek = nowET.getDay(); // 0=Sun
    const thisSunday = new Date(nowET);
    thisSunday.setDate(nowET.getDate() - (dayOfWeek === 0 ? 0 : dayOfWeek));
    thisSunday.setHours(0, 0, 0, 0);

    let weekStart, weekEnd, editionDate;
    if (mode === 'manual_refresh') {
      // This week's Sunday through now
      weekStart = new Date(thisSunday);
      weekEnd = new Date(nowET);
      editionDate = thisSunday.toISOString().slice(0, 10);
    } else {
      // Official: previous complete 7-day period (previous Sunday through Saturday)
      weekStart = new Date(thisSunday);
      weekStart.setDate(thisSunday.getDate() - 7);
      weekEnd = new Date(thisSunday);
      weekEnd.setDate(thisSunday.getDate() - 1);
      weekEnd.setHours(23, 59, 59, 999);
      editionDate = thisSunday.toISOString().slice(0, 10);
    }

    // ── REGENERATING ONE EXISTING EDITION ─────────────────────────────────
    // A correction run rebuilds the edition that already exists, from the period that
    // edition actually covered. Its own record is the authority for its number, its
    // reporting window, its publication date and its type — so a correction can never
    // become a new edition, a duplicate, or a differently-dated one, and no other edition
    // is touched.
    const regenerateId = typeof payload.regenerate_edition_id === 'string' ? payload.regenerate_edition_id.trim() : '';
    let targetEdition: any = null;
    if (regenerateId && !dryRun) {
      if (user && user.role !== 'admin') return Response.json({ error: 'Forbidden' }, { status: 403 });
      targetEdition = await base44.asServiceRole.entities.WeeklyPublication.get(regenerateId).catch(() => null);
      if (!targetEdition) return Response.json({ error: 'Edition not found' }, { status: 404 });
      if (!targetEdition.week_start || !targetEdition.week_end) {
        return Response.json({ error: 'This edition carries no reporting period to regenerate' }, { status: 400 });
      }
    }

    let weekStartStr, weekEndStr, weekStartMs, weekEndMs;
    if (targetEdition) {
      weekStartStr = targetEdition.week_start;
      weekEndStr = targetEdition.week_end;
      weekStartMs = new Date(`${targetEdition.week_start}T00:00:00`).getTime();
      weekEndMs = new Date(`${targetEdition.week_end}T23:59:59.999`).getTime();
      editionDate = targetEdition.edition_date || weekEndStr;
    } else {
      weekStartStr = weekStart.toISOString().slice(0, 10);
      weekEndStr = weekEnd.toISOString().slice(0, 10);
      weekStartMs = weekStart.getTime();
      weekEndMs = weekEnd.getTime();
    }
    const nowIso = new Date().toISOString();

    // ── CHECK FOR EXISTING EDITION ────────────────────────────────────────
    if (mode === 'official' && !dryRun && !targetEdition) {
      // Don't create duplicate official editions for the same week
      const existing = await base44.asServiceRole.entities.WeeklyPublication.filter(
        { week_start: weekStartStr, publication_type: 'official' }, null, 1
      );
      if (existing[0]) {
        return Response.json({ success: true, message: 'Official edition already exists for this week', edition: existing[0], created: false });
      }
    }

    // ── LOAD SOURCE MATERIAL ──────────────────────────────────────────────
    // 1. Completed StoryEvents in the date window
    const allStoryEvents = await base44.asServiceRole.entities.StoryEvent.list('-created_date', 200);

    // ── PRIVATE STORY EVENTS ARE EXCLUDED AT THE SOURCE, NOT AT THE PROMPT ──
    // The existing Public/Private setting is the only authority. A Private event is
    // removed here, before any material is assembled, so its title, plot, notes,
    // participants, venue, narrative or outcome is never handed to the writer and can
    // never be summarised, paraphrased or anonymised into an article. An event whose
    // setting is absent is Public, as the setting itself defines.
    const privateStoryEventIds = new Set(
      allStoryEvents.filter(e => e.is_public === false).map(e => e.id)
    );

    // ── AN EVENT THAT ACTUALLY HAPPENED IS ELIGIBLE NEWS ──────────────────
    // `status` is the record's own generation state, not a statement that the event did not
    // take place. An event that carries its recorded account and the people who took part in
    // it plainly happened, and the paper reporting it is not a substitution for reporting —
    // it IS the reporting. A stuck 'generating' flag therefore no longer hides a real event
    // from the newsroom.
    const actuallyHappened = (e) => e.status === 'complete'
      || (!!e.generated_narrative && (e.participant_character_ids || []).length > 0);

    const qualifyingStoryEvents = allStoryEvents.filter(e => {
      if (!actuallyHappened(e)) return false;
      // Private Story Events are never reported in the newsletter.
      if (e.is_public === false) return false;
      if (!e.event_date) return false;
      return e.event_date >= weekStartStr && e.event_date <= weekEndStr;
    });

    // 2. CommunityEvents in the date window
    let qualifyingCommunityEvents = [];
    try {
      const allCommunityEvents = await base44.asServiceRole.entities.CommunityEvent.list(null, 200);
      qualifyingCommunityEvents = allCommunityEvents.filter(e => {
        if (!e.is_active) return false;
        if (!e.start_date) return false;
        const eventMs = new Date(e.start_date).getTime();
        return eventMs >= weekStartMs && eventMs <= weekEndMs;
      });
    } catch (_) { /* non-fatal */ }

    // 3. EventParticipation in the date window
    let qualifyingParticipations = [];
    try {
      const allParticipations = await base44.asServiceRole.entities.EventParticipation.list('-participation_date', 200);
      qualifyingParticipations = allParticipations.filter(p => {
        // ── A PARTICIPATION ROW IS A RECORD OF ITS EVENT ──
        // A Story Event writes one row per participant, carrying that event's id, the
        // event's name and a note describing what happened there. Those rows are a second
        // copy of the event, so a Private event reached the newsletter through them even
        // while its own record was correctly excluded — its name, its people and its
        // content all arrived here. The event's own setting now governs its participation
        // rows too, before any of it is assembled as material.
        if (p.event_id && privateStoryEventIds.has(p.event_id)) return false;
        if (!p.participation_date) return false;
        const partMs = new Date(p.participation_date).getTime();
        return partMs >= weekStartMs && partMs <= weekEndMs;
      });
    } catch (_) { /* non-fatal */ }

    // 4. PublicProfile.public_record entries in the date window
    const allProfiles = await base44.asServiceRole.entities.PublicProfile.list('-last_public_impact_at', 200);
    const qualifyingPublicRecords = [];
    for (const profile of allProfiles) {
      for (const entry of profile.public_record || []) {
        // ── A PUBLIC RECORD CANNOT OUTLIVE ITS EVENT'S PRIVACY ──
        // A public-record entry carries the id of the Story Event it came from. If that
        // event is now Private — the setting can be changed after the event ran — the
        // entry is stale publicity and must not reach the newsletter. This is the route
        // a Private event used to take into print without its own record being read.
        if (entry.story_event_id && privateStoryEventIds.has(entry.story_event_id)) continue;
        const entryDate = entry.designated_at || entry.event_date;
        if (!entryDate) continue;
        const entryMs = new Date(entryDate).getTime();
        if (entryMs >= weekStartMs && entryMs <= weekEndMs) {
          qualifyingPublicRecords.push({
            ...entry,
            character_id: profile.character_id,
            character_name: profile.character_name,
            owner_email: profile.owner_email,
          });
        }
      }
    }

    // 5. Court cases the user made public for reporting. The case's own description and the
    //    summary of what has happened in it are the material, so the paper can report a
    //    proceeding while it is still under way as well as its later developments. A case
    //    the user did not make public has no record and is never read here.
    let qualifyingCourtCases = [];
    try {
      const courtCases = await base44.asServiceRole.entities.CourtCaseRecord.filter(
        { is_public: true }, '-updated_at', 50
      );
      qualifyingCourtCases = (courtCases || []).filter(c => c?.is_public === true);
    } catch (_) { /* non-fatal */ }

    // ── LOAD PREVIOUSLY REPORTED STORY IDS ───────────────────────────────
    const allEditions = await base44.asServiceRole.entities.WeeklyPublication.list('-edition_date', 50);
    const previouslyReportedIds = new Set();
    const previousHeadlines = [];
    for (const ed of allEditions) {
      if (ed.headliner?.story_event_ids) {
        for (const id of ed.headliner.story_event_ids) previouslyReportedIds.add(id);
      }
      if (ed.headliner?.title) {
        previousHeadlines.push({ title: ed.headliner.title, edition: ed.edition_number, date: ed.edition_date });
      }
      for (const s of ed.sections || []) {
        if (s.story_event_ids) for (const id of s.story_event_ids) previouslyReportedIds.add(id);
      }
    }

    // ── CHECK FOR MANUAL REFRESH: NO NEW MATERIAL ────────────────────────
    // If manual refresh and there's no new material beyond what's already in the
    // existing edition, return the existing edition without creating a new one.
    if (mode === 'manual_refresh' && !dryRun) {
      const existingRefresh = await base44.asServiceRole.entities.WeeklyPublication.filter(
        { week_start: weekStartStr, publication_type: 'manual_refresh' }, null, 1
      );
      const existingOfficial = await base44.asServiceRole.entities.WeeklyPublication.filter(
        { week_start: weekStartStr, publication_type: 'official' }, null, 1
      );
      const existing = existingRefresh[0] || existingOfficial[0];

      // Check if any source material is newer than the existing edition
      const existingPublishedMs = existing ? new Date(existing.published_at || existing.created_at).getTime() : 0;
      const hasNewerMaterial =
        qualifyingStoryEvents.some(e => new Date(e.updated_date || e.created_date).getTime() > existingPublishedMs) ||
        qualifyingPublicRecords.some(r => new Date(r.designated_at).getTime() > existingPublishedMs) ||
        qualifyingParticipations.some(p => new Date(p.participation_date).getTime() > existingPublishedMs) ||
        qualifyingCourtCases.some(c => new Date(c.updated_at || c.created_date).getTime() > existingPublishedMs);

      if (existing && !hasNewerMaterial && qualifyingStoryEvents.length === 0 && qualifyingPublicRecords.length === 0 && qualifyingParticipations.length === 0 && qualifyingCourtCases.length === 0) {
        return Response.json({ success: true, message: 'No new material since last edition', edition: existing, created: false, up_to_date: true });
      }
    }

    // ── COMBINE ALL SOURCE MATERIAL FOR LLM ───────────────────────────────
    const allMaterial = [];

    for (const e of qualifyingStoryEvents) {
      // Pair each participant name with its ID so the LLM can return actual IDs
      const participantIds = e.participant_character_ids || [];
      const participantNames = e.participant_character_names || [];
      const participants = participantIds.map((id, i) => ({ id, name: participantNames[i] || '' }));
      const focusIds = e.focus_character_ids || [];
      const focusNames = e.focus_character_names || [];
      const focus_characters = focusIds.map((id, i) => ({ id, name: focusNames[i] || '' }));
      allMaterial.push({
        type: 'story_event',
        id: e.id,
        title: e.title,
        event_date: e.event_date,
        venue: e.venue_name || e.rabbit_hole_venue_name,
        plot: e.plot,
        narrative_preview: e.narrative_preview || null,
        // The event's own recorded account is the reporting, not a caption for it. The writer
        // gets it in full (bounded only to keep the request a sane size), so an article can be
        // developed from what happened instead of from the event's own listing.
        narrative: String(e.generated_narrative || '').slice(0, 4000),
        notes: e.additional_notes || null,
        participants,
        focus_characters,
        previously_reported: previouslyReportedIds.has(e.id),
        // The activity that created this event — the only thing that makes it an interview.
        source_activity: e.source_activity || null,
        // An interview this newsroom conducted (a printed-media venue), and an interview
        // conducted and broadcast by a television or radio outlet. Neither is inferred from
        // the event's title or its narrative.
        conducted_interview: e.source_activity === 'press_participate_interview',
        interview_broadcast: ['studio_participate_interview', 'tv_participate_interview', 'radio_participate_interview'].includes(e.source_activity || ''),
        // A performance this event already gave its own clothing to. The paper reuses that
        // clothing rather than selecting another outfit for the same performance.
        performance_character_ids: e.performance_character_ids || [],
        performance_outfits: e.performance_outfits || {},
      });
    }

    for (const e of qualifyingCommunityEvents) {
      allMaterial.push({
        type: 'community_event',
        id: e.id,
        title: e.name,
        event_date: e.start_date ? new Date(e.start_date).toISOString().slice(0, 10) : null,
        venue: e.location_name,
        description: e.description,
        event_type: e.event_type,
        vibe: e.vibe,
        // WHAT ACTUALLY HAPPENED THERE. The event's own recorded outcome — who hosted it, who
        // performed, what each act was and how it went — is the material a report is written
        // from. Without it the newsroom could only repeat the event's own listing.
        outcome_summary: e.outcome?.summary || null,
        host: e.outcome?.host_character_name || null,
        performances: (e.outcome?.performances || []).map((p) => ({
          character_id: p?.character_id || null,
          character_name: p?.character_name || null,
          act: p?.act || null,
          note: p?.note || null,
        })),
      });
    }

    for (const p of qualifyingParticipations) {
      allMaterial.push({
        type: 'event_participation',
        id: p.id,
        title: p.event_name,
        event_date: p.participation_date ? new Date(p.participation_date).toISOString().slice(0, 10) : null,
        character_id: p.character_id,
        character_name: p.character_name,
        participation_type: p.participation_type,
        notes: p.notes,
      });
    }

    for (const c of qualifyingCourtCases) {
      allMaterial.push({
        type: 'court_case',
        id: c.case_id || c.id,
        title: c.label || `${c.case_type || 'Court'} case`,
        event_date: (c.updated_at || c.created_date || '').slice(0, 10) || null,
        venue: c.location_name || null,
        description: `A court case at ${c.location_name || 'the courthouse'}. The case: ${c.description || ''}`,
        narrative: c.summary || null,
        // When the written account could not be produced, the courtroom's own record of the
        // latest session is what the paper receives — never a list of activities.
        transcript: c.summary ? null : (c.transcript || null),
        // Only people with a real character record are listed, so the paper can name exactly
        // who took part and nobody else.
        participants: (c.assignments || [])
          .filter((a) => a?.characterId && !String(a.characterId).startsWith('npc_court_'))
          .map((a) => ({ id: a.characterId, name: a.name })),
      });
    }

    for (const r of qualifyingPublicRecords) {
      allMaterial.push({
        type: 'public_record',
        id: r.story_event_id || r.id,
        title: r.event_title,
        event_date: r.event_date,
        character_id: r.character_id,
        character_name: r.character_name,
        public_category: r.public_category,
        exposure_scope: r.exposure_scope,
        impact_tier: r.impact_tier,
        impact_summary: r.impact_summary,
        role_description: r.role_description,
      });
    }

    // ── DETERMINE EDITION NUMBER ──────────────────────────────────────────
    let editionNumber;
    if (targetEdition) {
      // A correction keeps the edition's own number. It never becomes the next edition.
      editionNumber = targetEdition.edition_number;
    } else if (mode === 'manual_refresh') {
      // Reuse the latest official edition number — don't increment
      const latestOfficial = allEditions.find(e => e.publication_type === 'official' || !e.publication_type);
      editionNumber = latestOfficial?.edition_number || 1;
    } else {
      const latestOfficial = allEditions.find(e => e.publication_type === 'official' || !e.publication_type);
      editionNumber = (latestOfficial?.edition_number || 0) + 1;
    }

    // A verification run supplies its own isolated material instead of reading records.
    if (fixture && Array.isArray(fixture.material)) {
      allMaterial.length = 0;
      allMaterial.push(...fixture.material);
    }

    // ── WHAT THE NEWSROOM HAS, AND HOW IT DECIDES WHAT TO PRINT ──────────
    // Sufficiency is an editorial judgement, made from the significance, substance,
    // variety and reporting potential of what actually happened — never from a count of
    // records, developments, articles or words.
    //
    // The plan groups the records that describe the same development and gives each
    // development a key. That key is the ONLY provenance the writer returns; the newsroom
    // itself attaches the ids and the people (see origin.ts), so generated prose, a
    // repeated title or the writer's own declaration can never authenticate an association.
    const plan = buildEditionPlan(allMaterial);
    const hasMaterial = allMaterial.length > 0;
    const useFallback = !hasMaterial;
    const useSupplement = hasMaterial;

    if (useFallback && mode === 'manual_refresh' && !dryRun) {
      // A refresh that finds nothing must never publish an empty edition: an empty
      // record carries a newer published_at than the real edition and would replace it
      // on screen with nothing. The reader keeps the newest edition that actually has
      // stories, and no record is written.
      const hasContent = (edition) => !!edition
        && (!!edition.headliner || (edition.sections || []).length > 0 || (edition.around_town || []).length > 0);
      const existing = await base44.asServiceRole.entities.WeeklyPublication.filter(
        { week_start: weekStartStr }, null, 1
      );
      const current = (hasContent(existing[0]) ? existing[0] : null)
        || allEditions.find(hasContent)
        || null;
      if (current) {
        return Response.json({ success: true, message: 'No new material — existing edition remains current', edition: current, created: false, up_to_date: true });
      }
    }

    // ── FALLBACK CONTEXT — THE ESTABLISHED WORLD, READ NOT INVENTED ───────
    // An original article is set in a place that already exists, so the places are read
    // from their own records: names, categories, cities, descriptions, the businesses
    // inside them and the positions their configuration already fills. Nothing is
    // created or changed. Established character names are read only so an invented name
    // can never collide with a real person — never as source material for an invented
    // experience involving them.
    // THE EDITION'S WORLD CONTEXT IS ASSEMBLED FOR EVERY EDITION — the places, the
    // established names and the paper's own newsroom. Attribution is not a fallback
    // feature: a week with enough real news is reported by The Weekly's own staff exactly
    // as a supplemented or autonomous week is. Only the rules governing invented content
    // depend on how much real material there is.
    let fallbackContext = null;
    {
      // The edition's settings are the world's own listed places, resolved against the
      // records that exist: their real names, their own descriptions, the districts they
      // contain and the positions they already fill. Nothing is created or changed.
      const places = fixture?.places
        || await base44.asServiceRole.entities.LocationReference.list(null, 150).catch(() => []) || [];
      const placeContext = fixture?.places || buildFallbackPlacePool(places);

      // Established character names are collected for BOTH the complete autonomous edition
      // and a supplemented one: an invented person must never be given a name that already
      // belongs to someone in this world.
      const roster = fixture ? [] : (await base44.asServiceRole.entities.Character.list(null, 400).catch(() => []) || []);
      const establishedNames = fixture?.established_names || [...new Set(
        roster.map((c) => c?.name || c?.display_name).filter(Boolean)
      )].slice(0, 200);

      // What the paper has already printed — used to avoid telling the same story again
      // in different words. Two different headlines can still be one repeated story.
      const previousArticles = [];
      for (const ed of allEditions.slice(0, 14)) {
        const articles = [ed.headliner, ...(ed.sections || [])].filter((a) => a?.title);
        for (const a of articles) {
          previousArticles.push({
            edition: ed.edition_number,
            title: a.title,
            summary: String(a.body || '').replace(/\s+/g, ' ').slice(0, 140) || null,
          });
        }
      }

      fallbackContext = {
        places: placeContext,
        established_names: establishedNames,
        previous_articles: fixture?.previous_articles || previousArticles.slice(0, 50),
        newsroom: fixture?.newsroom || await resolveNewsroom(base44, roster, places),
      };
    }

    // ── THE FALLBACK EDITION — ORIGINAL REPORTING, ESTABLISHED WORLD ──────
    // Reached only when no eligible Public Story Event exists. The editorial direction
    // lives in fallbackPrompt.ts: original stories set in the authorized places, with
    // their own established character, and no established character taking part.
    // ── ONE COHERENT EDITORIAL POLICY ─────────────────────────────────────
    // A week with enough real news uses the established actual-reporting instruction
    // unchanged. A week that needs filling — or has no news at all — uses the paper's own
    // autonomous editorial mechanism, which now states all three circumstances in one
    // request: report the eligible stories as they are, add original reporting to fill the
    // issue, and never let an original article touch an established person. No instruction
    // telling the writer to invent nothing is ever combined with one telling it to invent
    // something, so there is nothing for the writer to reconcile.
    // ── INTERVIEWS, TOLD AS WHAT THEY ARE ───────────────────────────────────
    // A Story Event that originated from Participate in Interview at a printed-media venue is
    // an interview this newsroom conducted: it is reported as that sit-down, from the
    // conversation that was actually recorded. An interview conducted and broadcast by a
    // television or radio outlet is coverage of that broadcast, never claimed as its own.
    // Both are known from the event's originating activity — never from its title or wording.
    const llmPrompt = buildFallbackPrompt(fallbackContext, {
      actualStories: hasMaterial ? plan.developments : null,
      // A correction of a published edition keeps that edition's own lead story as its lead.
      establishedLead: payload.established_lead || targetEdition?.headliner?.title || null,
    }) + (() => {
      const conducted = allMaterial.filter((m) => m?.conducted_interview);
      const broadcast = allMaterial.filter((m) => m?.interview_broadcast);
      const lines = [];
      if (conducted.length > 0) {
        lines.push(`INTERVIEWS THIS NEWSROOM CONDUCTED: ${conducted.map((m) => `"${m.title}" at ${m.venue || 'our offices'}`).join('; ')}. Each is The Weekly's own interview. Report it as a sit-down this paper conducted: who sat down with whom, where, and what was actually said — taken from the recorded conversation in that event's material. It is an interview, not a general event notice.`);
      }
      if (broadcast.length > 0) {
        lines.push(`INTERVIEWS BROADCAST ELSEWHERE: ${broadcast.map((m) => `"${m.title}" at ${m.venue || 'a broadcast studio'}`).join('; ')}. These were conducted and broadcast by the outlet named, not by The Weekly. Report or follow up on them as coverage of that broadcast, and never as an interview this paper conducted.`);
      }
      return lines.length > 0 ? `\n\n${lines.join('\n\n')}` : '';
    })();

    const llmResult = await base44.asServiceRole.integrations.Core.InvokeLLM({
      prompt: llmPrompt,
      response_json_schema: {
        type: "object",
        properties: {
          headliner: {
            type: "object",
            properties: {
              title: { type: "string" },
              subtitle: { type: "string" },
              body: { type: "string" },
              byline: { type: "string" },
              role: { type: "string" },
              // The paper's own photographer, when a staff photographer is credited for the
              // photograph. A name on the page only — it never puts anyone at the event.
              photo_credit: { type: ["string", "null"] },
              pull_quote: { type: "string" },
              image_prompt: { type: "string" },
              image_depicts_characters: { type: "boolean" },
              // True only when the photograph shows a performance on stage. The performers'
              // own On Stage Appearance clothing is then used for it.
              image_depicts_performance: { type: "boolean" },
              image_caption: { type: "string" },
              secondary_image_caption: { type: ["string", "null"] },
              category: { type: "string" },
              // The one piece of provenance the writer may return. The newsroom attaches the
              // real ids and people from its own plan — the writer never supplies them.
              source_key: { type: ["string", "null"] },
            }
          },
          sections: {
            type: "array",
            items: {
              type: "object",
              properties: {
                category: { type: "string" },
                title: { type: "string" },
                body: { type: "string" },
                byline: { type: "string" },
                role: { type: "string" },
                photo_credit: { type: ["string", "null"] },
                image_prompt: { type: ["string", "null"] },
                image_depicts_characters: { type: "boolean" },
                image_depicts_performance: { type: "boolean" },
                image_caption: { type: ["string", "null"] },
                source_key: { type: ["string", "null"] },
                impact_tier: { type: "string" },
              }
            }
          },
          around_town: {
            type: "array",
            items: {
              type: "object",
              properties: {
                text: { type: "string" }
              }
            }
          }
        }
      }
    });

    // ── WHERE EACH ARTICLE CAME FROM ──────────────────────────────────────
    // The writer declares it, the declaration travels on the article object, and only an
    // article that declared itself original is stripped of record ids (origin.ts). A real
    // story is never stripped — including one whose returned associations were incomplete,
    // which the existing recovery pathway still resolves — and an original article can
    // never acquire an established person, whatever ids or names it came back with.
    // Associations are attached here, from the plan — never from anything the writer said
    // about itself or about the article's own words.
    const editionData = classifyEditionArticles(llmResult, { plan });

    // ── AUTHORITATIVE PARTICIPANTS, FROM THE SOURCE RECORDS ──────────────
    // The Weekly already knows which established characters each story involved:
    // the StoryEvent's participant/focus character IDs, and the character ID carried
    // by a participation or public-record entry. That association — not a name in the
    // finished prose, and not a flag the editor model happened to set — decides who
    // appears in an article's photograph. The IDs are preserved from the source; the
    // editor's own character_ids are accepted only when they validate against a real
    // record (a bare name is never treated as an identity).
    // Both rules are enforced in participants.ts, on the same article objects the rest of
    // this run uses: a real story keeps the people who were actually there (recovered by
    // name when the writer returned incomplete associations), and an article written from
    // the newsroom's own list resolves nobody.
    const participantIndex = buildParticipantIndex(allMaterial);
    const { knownPeople } = participantIndex;
    const articleParticipantIds = (article) => resolveArticleParticipants(article, participantIndex);
    const articleDepictedIds = (article) => resolveArticleDepictedIds(article, participantIndex);

    // characterId → { id, record, name, refUrls, appearanceLockText }
    // Resolved with the service role — the existing authorized cross-account pathway
    // this newsletter already uses for its source records. A character belonging to
    // another Pocketfriend account resolves and supplies references exactly like one
    // of the reader's own, and is never swapped for a generic person.
    const charRefMap = new Map();
    const resolveCharacterEntry = async (characterId) => {
      if (charRefMap.has(characterId)) return charRefMap.get(characterId);
      let entry = null;
      try {
        let char = null;
        try { char = await base44.asServiceRole.entities.Character.get(characterId); } catch (_) { /* not found */ }
        if (!char) {
          const byName = knownPeople.get(characterId);
          if (byName) {
            const found = await base44.asServiceRole.entities.Character.filter({ name: byName }, null, 1);
            char = found?.[0] || null;
          }
        }
        if (char) {
          entry = {
            id: char.id,
            record: char,
            name: char.name || char.display_name || '',
            refUrls: resolveCharacterRefImages(char),
            appearanceLockText: buildAppearanceLockText(char),
          };
        }
      } catch (_) { /* non-fatal */ }
      charRefMap.set(characterId, entry);
      return entry;
    };

    // ── CULTURAL SCENE ACCURACY ────────────────────────────────────────
    // A keyword is not a scene. In this world "ballroom" almost always means LGBTQ
    // ballroom culture — houses, categories walked on a runway, vogue performance,
    // judges and the community around the floor — while a photograph of couples in
    // closed partner-dance posture is a different event entirely. The article's own
    // words decide which one this is, and the answer is added to the image request
    // itself, so the scene is read as the culture being reported whether or not the
    // article names anyone.
    const BALLROOM_CULTURE = /\b(vogue|voguing|vogue femme|realness|kiki ball|house ball|femme queen|butch queen|tens across the board|007s?|ballroom (?:&|and) vogue)\b/i;
    const BALLROOM_HOUSES = /\b(?:the |local |competing )houses\b/i;

    const articleSceneText = (article) => {
      const parts = [article?.title, article?.subtitle, article?.body, article?.image_prompt, article?.pull_quote];
      (article?.story_event_ids || []).forEach((sid) => {
        const material = allMaterial.find((m) => m.id === sid);
        if (material) parts.push(material.title, material.plot, material.venue_name);
      });
      return parts.filter(Boolean).join(' ');
    };

    // The categories the article actually names, so the styling follows the category
    // being presented instead of one generic "ballroom" look.
    const ballroomCategoryLines = (text) => {
      const lines = [];
      if (/schoolboy|school boy|school girl|schoolgirl/i.test(text)) lines.push('Schoolboy / School Girl Realness — student styling (caps, backpacks, oversized hoodies, sneakers, school uniforms where allowed); never businesswear.');
      if (/executive realness/i.test(text)) lines.push('Executive Realness — professional tailoring and corporate bearing.');
      if (/femme queen/i.test(text)) lines.push('Femme Queen Realness — its own established presentation.');
      if (/runway/i.test(text)) lines.push('Runway — the walk: strut, posture, carriage, the turn, the garment moving with the body. Walked, never danced.');
      if (/vogue femme|cunty|dramatics|vogu(?:e|ing)/i.test(text)) lines.push('Vogue performance — hand performance, catwalk, duckwalk, floor work, spins and dips.');
      return lines;
    };

    const cultureSceneGuide = (article) => {
      const text = articleSceneText(article);
      // A culture signal outranks the phrase "ballroom dance" in the same article: the
      // article about a Vogue Social is exactly the one that calls it a ballroom dance
      // competition. Only an article with no culture signal at all is left alone.
      const ballroomCulture = BALLROOM_CULTURE.test(text)
        || (/ballroom/i.test(text) && BALLROOM_HOUSES.test(text));
      if (!ballroomCulture) return '';
      const categoryLines = ballroomCategoryLines(text);
      return [
        '',
        '═══════════════════════════════════════════════════════════',
        'SCENE CULTURE — LGBTQ BALLROOM CULTURE, NOT A FORMAL DANCE',
        '═══════════════════════════════════════════════════════════',
        'This is a community ball in LGBTQ ballroom culture: a runway or floor where categories are presented, vogue performance, judges scoring, houses and the community crowded around the floor. Styling, posture and activity follow the category being presented.',
        categoryLines.length ? `Categories this article names:\n- ${categoryLines.join('\n- ')}` : '',
        '⛔ NOT a traditional partner ballroom dance. No waltz, foxtrot, quickstep, tango, ballgowns, tuxedoed couples, chandeliered dance hall, and no couple in closed partner-dance posture. A photograph showing that is a different event and is invalid for this article.',
        '⛔ A venue named "ballroom" is not a formal dance hall. Read the event from the article, never from the word alone.',
      ].filter(Boolean).join('\n');
    };

    // ── GENERATE ARTICLE IMAGES ────────────────────────────────────────
    // Image generation decision and identity-reference decision are SEPARATE:
    //   - Should this article have an image? → only when image_prompt is non-null
    //   - Who is in it? → the article's authoritative participants (articleDepictedIds),
    //     resolved to live character records with their avatars and reference photos
    // The headliner always has an image. Sections only when image_prompt is non-null.
    // Each character record is fetched once per edition and reused across articles.
    async function generateArticleImage(article) {
      if (!article?.image_prompt) return;

      const sceneDesc = article.image_prompt;
      // How this event is read — added to the image request whether or not the article
      // names anyone, so a generic crowd is still the right kind of crowd.
      const cultureGuide = cultureSceneGuide(article);
      // ── A PHOTOGRAPH HAS TO BE PHYSICALLY POSSIBLE ────────────────────
      // The staging rules belong to the photograph itself, whether or not anyone in it is an
      // established character: who faces what, where the microphone and instruments are, where
      // the audience stands, and one consistent camera position. Nothing legible is printed in
      // the frame, so no photograph can carry a wrong date, sign or venue name.
      const photographRules = [
        '',
        'PHOTOGRAPHIC INTEGRITY:',
        '- The frame contains no legible writing of any kind: no signage, posters, banners, tickets, screens, captions, watermarks or printed dates anywhere in the image.',
        '- Staging is physically coherent for the moment depicted. A performer on a stage faces the audience; a microphone stands or is held in front of the person using it; instruments are held and positioned the way they are actually played; the audience is in front of the stage, facing it.',
        '- One real camera position only — front of house, side stage, backstage, or over the crowd — and every person and object in the frame is oriented consistently with that single viewpoint.',
        '- The venue is the place named in the scene and looks like an ordinary venue of that kind.',
      ].join('\n');
      // The depicted people are the article's authoritative participants — resolved
      // by ID from the source records, including characters owned by other accounts.
      const depictedIds = articleDepictedIds(article);
      const charEntries = [];
      for (const id of depictedIds) {
        const entry = await resolveCharacterEntry(id);
        if (entry) charEntries.push(entry);
      }

      console.log(`[WeeklyImageGen] article="${article.title?.substring(0, 50)}" depicted_ids=${depictedIds.length} resolved=${charEntries.length} culture=${cultureGuide ? 'ballroom' : 'none'}`);
      for (const e of charEntries) {
        console.log(`[WeeklyImageGen]   char="${e.name}" id=${e.id} ref_urls=${e.refUrls.length} has_lock=${!!e.appearanceLockText}`);
        e.refUrls.forEach((u, i) => console.log(`[WeeklyImageGen]     ref[${i}]: ${u}`));
      }
      if (depictedIds.length > 0 && charEntries.length === 0) {
        console.warn(`[WeeklyImageGen]   ${depictedIds.length} identified participant(s) could not be resolved to character records: ${depictedIds.join(', ')}`);
      }

      // ── PERFORMANCE CLOTHING ────────────────────────────────────────────────
      // A photograph of a performance shows the clothing that performance was given. When the
      // paper reports a Story Event that already established it, that exact clothing is used —
      // no second selection for the same performance. When the paper's own coverage depicts a
      // performance with nothing established, the performer's own On Stage Appearance outfit
      // is selected now, from their own closet. Nothing here decides the clothing of an
      // interview, a spectator or an ordinary social photograph.
      let wardrobeBlock = '';
      try {
        const sourceKeys = [...(article.story_event_ids || []), article.source_key].filter(Boolean);
        const sourceMaterials = allMaterial.filter((m) => m?.type === 'story_event' && sourceKeys.includes(m.id));
        const establishedOutfits = {};
        for (const m of sourceMaterials) Object.assign(establishedOutfits, m.performance_outfits || {});
        const performers = new Set();
        for (const m of sourceMaterials) (m.performance_character_ids || []).forEach((id) => performers.add(id));
        if (article.image_depicts_performance === true) depictedIds.forEach((id) => performers.add(id));

        const lines = [];
        for (const id of performers) {
          const name = charEntries.find((e) => e.id === id)?.name || null;
          let text = establishedOutfits[id] || null;
          if (!text) {
            const res = await base44.asServiceRole.functions.invoke('resolveCharacterOutfitContext', {
              characterId: id,
              ownerEmail: user?.email || null,
              categoryOverride: 'on_stage',
            }).catch(() => null);
            text = res?.data?.text || null;
          }
          if (text) lines.push(`${name || 'the performer'} wears their own established performance outfit: ${text}`);
        }
        if (lines.length > 0) {
          wardrobeBlock = `\n\nPERFORMANCE CLOTHING (ESTABLISHED — DO NOT CHANGE): ${lines.join('. ')}. This is the clothing of the performance itself and it stays the same in every photograph of it.`;
        }
      } catch (_) { /* the photograph is never blocked by this */ }

      let prompt;
      let existingImageUrls;

      if (charEntries.length > 0) {
        // ── IDENTITY-AWARE PATH: build a prompt that instructs the model ──
        // to use the reference images as face identity photos, exactly like
        // generateImageAsync does. The model must know WHICH images are WHO.
        const allRefUrls = [];
        const subjectBlocks = [];
        // Reference images are budgeted so their numbering stays true: every
        // subject's images are attached, and the indexes in the prompt match them.
        const perSubjectRefAllowance = Math.min(3, Math.max(1, Math.floor(6 / charEntries.length)));
        let imgIdx = 1;
        for (const entry of charEntries) {
          const charName = entry.name || 'the character';
          const refs = entry.refUrls.slice(0, perSubjectRefAllowance);
          const start = imgIdx;
          const end = imgIdx + refs.length - 1;
          const refRange = refs.length === 0 ? null : (refs.length === 1 ? `Image ${start}` : `Images ${start}–${end}`);
          if (refs.length > 0) {
            allRefUrls.push(...refs);
            imgIdx = end + 1;
          }
          const lines = [];
          // The unique ID — never the name — decides whose face, appearance and clothing these are.
          lines.push(`SUBJECT: "${charName}" — Character ID: ${entry.id}`);
          if (refRange) {
            lines.push(`${refRange} are FACE/IDENTITY reference photographs for "${charName}".`);
            lines.push('Extract ONLY: face bone structure, skin tone, eye shape, nose, mouth, hair color/length/style, facial hair, body type.');
            lines.push('⛔ DISCARD: pose, background, clothing, lighting from these photos — face and body identity ONLY.');
            lines.push('⛔ FACE RESEMBLANCE IS MANDATORY: the person in this image MUST be recognizably the same person as shown in the reference photos.');
            lines.push('⛔ DO NOT generate a "similar" person, lookalike, or generic substitute.');
          } else {
            lines.push('No reference photograph could be attached for this subject. Render them from the appearance record below and nothing else — ⛔ never a generic, default-looking, or stand-in person.');
          }
          if (entry.appearanceLockText) {
            lines.push(`APPEARANCE LOCK (ABSOLUTE): ${entry.appearanceLockText}`);
            lines.push('⛔ DO NOT default to Caucasian/white/European. Render EXACTLY the ethnicity and features specified.');
          }
          subjectBlocks.push(lines.join('\n'));
        }

        const depictedNames = charEntries.map((e) => e.name).filter(Boolean);
        const depictedLine = depictedNames.length
          ? `\nThe people in this photograph are ${depictedNames.join(' and ')} — the attached reference subjects, and they are the people taking part in the event itself: the family, guests or performers at the centre of the action. ⛔ Every figure at the centre of the action must be one of them, rendered as the same recognisable person as their reference photograph; do not put an unnamed participant in their place, do not add another performer alongside them, and do not replace, blend or average any of them. Any crowd, audience or spectators are background only and must stay clearly distinct from them.`
          : '';

        const subjectBlockText = subjectBlocks.length === 1
          ? subjectBlocks[0]
          : subjectBlocks.map((b, i) => `─── SUBJECT ${i + 1} ───\n${b}`).join('\n\n');

        const multiRule = subjectBlocks.length > 1
          ? `\n\nThis image contains ${subjectBlocks.length} distinct established characters. Each subject retains their own distinct face, hair, skin tone, and body type. ⛔ NEVER swap, blend, or cross-assign appearance between subjects.`
          : '';

        prompt = `═══════════════════════════════════════════════════════════
⚠️ FICTIONAL CHARACTER NOTICE
═══════════════════════════════════════════════════════════
ALL subjects are 100% FICTIONAL CHARACTERS for a storytelling app. Not real people.
✅ Treat as characters in a novel. Render from reference photos and appearance descriptions only.

═══════════════════════════════════════════════════════════
⛔ IDENTITY DEFAULT PROHIBITION — NON-NEGOTIABLE
═══════════════════════════════════════════════════════════
⛔ DO NOT default to Caucasian, white, fair-skinned, or any assumed ethnicity.
✅ Use ONLY: reference images, appearance lock, ethnicities field.
✅ If ethnicities are specified, render EXACTLY those. No whitewashing.

═══════════════════════════════════════════════════════════
REFERENCE IMAGE INSTRUCTIONS — FACE IDENTITY
═══════════════════════════════════════════════════════════
${subjectBlockText}${multiRule}

═══════════════════════════════════════════════════════════
SCENE — NEWSPAPER PHOTOGRAPH
═══════════════════════════════════════════════════════════
${sceneDesc}${depictedLine}${cultureGuide}

Photorealistic newspaper photograph, photojournalism style. Natural lighting, candid moment, high quality documentary photography. Ultra-detailed. Real human proportions. Not an illustration.

⛔ The visible person(s) MUST match the reference photo identity. GENERATION INVALID if the face could be mistaken for a different person.${photographRules}${wardrobeBlock}`;
        existingImageUrls = allRefUrls.slice(0, 6);
      } else {
        // ── GENERAL EVENT IMAGE: no character identity references ──
        prompt = `Realistic newspaper photograph, photojournalism style: ${sceneDesc}. Natural lighting, candid moment, high quality documentary photography. Ultra-detailed. Real human proportions. Not an illustration.${cultureGuide}${photographRules}${wardrobeBlock}`;
        existingImageUrls = undefined;
      }

      // A verification run records the photograph decision it would have made and spends
      // nothing: which people were depicted, whose reference imagery would be attached.
      if (dryRun) {
        imageDiagnostics.push({
          title: article.title || null,
          origin: isOriginalReporting(article) ? 'original' : 'actual',
          depicts_characters: article.image_depicts_characters === true,
          depicted_ids: depictedIds,
          resolved_ids: charEntries.map((e) => e.id),
          reference_images_attached: existingImageUrls?.length || 0,
          prompt_chars: prompt.length,
        });
        article.image_url = null;
        return;
      }

      try {
        const imgResult = await base44.asServiceRole.integrations.Core.GenerateImage({
          prompt,
          ...(existingImageUrls && existingImageUrls.length > 0 ? { existing_image_urls: existingImageUrls } : {}),
        });
        article.image_url = imgResult?.url || null;
        // EVERY PHOTOGRAPH IS CREDITED. The newsroom's own photographer takes the credit the
        // paper's photographs carry; a writer is never credited for one. Resolved from the
        // workplace, so a future hire is picked up with no change here.
        if (article.image_url && !article.photo_credit) {
          const photographer = (fallbackContext?.newsroom || []).find((s) => s.credit_as === 'photographer');
          if (photographer?.name) article.photo_credit = photographer.name;
        }
      } catch (imgErr) {
        console.warn('[generateWeeklyPublication] Image generation failed:', imgErr.message);
        article.image_url = null;
      }
    }

    // Headline image (required for every genuine headline story)
    if (editionData.headliner) {
      await generateArticleImage(editionData.headliner);
    }

    // Section images — ONLY when the LLM provided a non-null image_prompt
    for (const section of editionData.sections || []) {
      if (section.image_prompt) {
        await generateArticleImage(section);
      }
    }

    // ── THE PAPER KEEPS THE PHOTOGRAPH IT ALREADY PRINTED ────────────────
    // A correction replaces the lead photograph, never the picture itself. When the edition
    // already carried a photograph and a new lead photograph has been generated, the existing
    // one stays in the same coverage as its supporting photograph.
    // A placeholder file is not a photograph and is never carried forward as one.
    const isRealPhoto = (url) => typeof url === 'string' && url.startsWith('https://') && !/placeholder/i.test(url);
    const previousPhoto = isRealPhoto(targetEdition?.headliner?.image_url)
      ? targetEdition.headliner.image_url
      : (isRealPhoto(targetEdition?.headliner?.secondary_image_url) ? targetEdition.headliner.secondary_image_url : null);
    if (previousPhoto && editionData?.headliner?.image_url
      && previousPhoto !== editionData.headliner.image_url) {
      editionData.headliner.secondary_image_url = previousPhoto;
    }

    // ── VERIFICATION RUN: REPORT, WRITE NOTHING ───────────────────────────
    if (dryRun) {
      const finishedArticles = [editionData.headliner, ...(editionData.sections || [])].filter(Boolean);
      const originalCount = finishedArticles.filter(isOriginalReporting).length;
      return Response.json({
        success: true,
        dry_run: true,
        branch: finishedArticles.length === 0
          ? 'empty'
          : originalCount === finishedArticles.length
            ? 'complete_autonomous'
            : originalCount === 0
              ? 'sufficient'
              : 'supplement',
        established_articles: finishedArticles.length - originalCount,
        original_articles: originalCount,
        prompt_chars: llmPrompt.length,
        has_conflicting_instructions: /DO NOT FABRICATE[\s\S]*SUPPLEMENT/i.test(llmPrompt),
        around_town_count: (editionData.around_town || []).length,
        image_diagnostics: imageDiagnostics,
        article_summary: [editionData.headliner, ...(editionData.sections || [])].filter(Boolean).map((a) =>
          [
            useFallback ? 'AUTONOMOUS_EDITION' : isOriginalReporting(a) ? 'ORIGINAL' : 'ACTUAL',
            String(a.title || '').slice(0, 44),
            `chars=${String(a.body || '').length}`,
            `ids=${(a.story_event_ids || []).join(',') || '-'}`,
            `participants=${articleParticipantIds(a).length}`,
            `depicted=${articleDepictedIds(a).length}`,
          ].join(' | ')
        ),
      });
    }

    // ── UPDATE PUBLIC PROFILE — last_publication_appearance_at ───────────
    const allCharIds = new Set([
      ...(editionData.headliner?.character_ids || []),
      ...editionData.sections.flatMap(s => s.character_ids || []),
    ]);
    for (const charId of allCharIds) {
      const profile = allProfiles.find(p => p.character_id === charId);
      if (profile) {
        await base44.asServiceRole.entities.PublicProfile.update(profile.id, {
          last_publication_appearance_at: nowIso,
        }).catch(() => {});
      }
    }

    // ── SAVE EDITION ──────────────────────────────────────────────────────
    const editionPayload = {
      edition_number: editionNumber,
      edition_date: editionDate,
      week_start: weekStartStr,
      week_end: weekEndStr,
      publication_type: mode,
      headliner: editionData.headliner || null,
      sections: editionData.sections || [],
      around_town: editionData.around_town || [],
      status: 'published',
      has_sufficient_material: true,
      created_at: nowIso,
      published_at: nowIso,
      ...(mode === 'manual_refresh' ? { refreshed_at: nowIso } : {}),
    };

    let edition;
    if (targetEdition) {
      // THE SAME EDITION, REBUILT. Its number, reporting period, publication date, type and
      // original creation stay exactly as they were — only its content is replaced. No
      // second record is created, so the archive can never hold two Edition #20s.
      await base44.asServiceRole.entities.WeeklyPublication.update(targetEdition.id, {
        headliner: editionPayload.headliner,
        sections: editionPayload.sections,
        around_town: editionPayload.around_town,
        status: 'published',
        has_sufficient_material: true,
        published_at: nowIso,
        refreshed_at: nowIso,
      });
      edition = {
        ...targetEdition,
        headliner: editionPayload.headliner,
        sections: editionPayload.sections,
        around_town: editionPayload.around_town,
        published_at: nowIso,
        refreshed_at: nowIso,
      };
    } else if (mode === 'manual_refresh') {
      // Update existing manual_refresh for this week, or create new
      const existingRefresh = await base44.asServiceRole.entities.WeeklyPublication.filter(
        { week_start: weekStartStr, publication_type: 'manual_refresh' }, null, 1
      );
      if (existingRefresh[0]) {
        await base44.asServiceRole.entities.WeeklyPublication.update(existingRefresh[0].id, {
          ...editionPayload,
          refreshed_at: nowIso,
          published_at: nowIso,
        });
        edition = { ...existingRefresh[0], ...editionPayload, id: existingRefresh[0].id };
      } else {
        edition = await base44.asServiceRole.entities.WeeklyPublication.create(editionPayload);
      }
    } else {
      edition = await base44.asServiceRole.entities.WeeklyPublication.create(editionPayload);
    }

    return Response.json({
      success: true,
      edition,
      created: !targetEdition,
      regenerated: !!targetEdition,
      has_material: true,
    });
  } catch (error) {
    console.error('generateWeeklyPublication error:', error);
    return Response.json({ error: error.message }, { status: 500 });
  }
});