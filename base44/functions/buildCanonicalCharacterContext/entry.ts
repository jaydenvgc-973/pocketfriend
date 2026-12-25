/**
 * buildCanonicalCharacterContext
 *
 * ════════════════════════════════════════════════════════════════
 * CANONICAL CHARACTER CONTEXT SERVICE — SINGLE SOURCE OF TRUTH
 * ════════════════════════════════════════════════════════════════
 *
 * Every system that generates character speech, narration, dialogue or summaries MUST call this function.
 * This IS the full character. ONE character. ONE ID. ONE truth. ONE memory well. ONE voice.
 *
 * Usage (from any backend function via base44.functions.invoke):
 *   const ctx = await base44.functions.invoke('buildCanonicalCharacterContext', {
 *     characterId: 'abc123',
 *     interactionContext: 'direct_chat' | 'text' | 'group_chat' | 'world_contacts'
 *                       | 'scene' | 'narrative' | 'proactive' | 'automatic_narrative'
 *   });
 *   const { systemPrompt, character, memories, hardFacts, worldName } = ctx.data;
 *
 * Returns:
 *   systemPrompt   — complete canonical identity prompt string
 *   character      — raw character record
 *   memories       — retrieved Memory records
 *   hardFacts      — injected current-state hard facts string
 *   worldName      — user's in-world name
 *   relationshipContext — formatted relationship block string
 *   contextLog     — diagnostic log entries (what loaded, what was used)
 */

import { createClientFromRequest } from 'npm:@base44/sdk@0.8.31';
import { buildInternalFamilyTruth, buildFamilySection, buildFavoritesBlock, buildMemoryBlock, buildModeBlock, buildResearchFindingsBlock, familyDesignationPhrase } from './promptBlocks.ts';
import { isUnhousedPlace, homeIsStructuralPlace } from './housingTruth.ts';
import { hotelAccommodationBlock } from './hotelAccommodation.ts';
import { buildHousingChangeLines } from './housingChangeContext.ts';
import { buildPlaceAuthorityLines } from './placeAuthority.ts';
import { buildHospitalizationAwarenessLines, loadRecordedAdmission } from './hospitalAwareness.ts';
import { buildReligionBlock } from './religionBlock.ts';
import { relationshipAndResidencyBlock, resolveViewerContext } from './relationshipContext.ts';
import { buildJobApplicationBlock } from './jobApplications.ts';
import { resolveCoPresenceBlock } from './coPresence.ts';
import { buildServicioFoundationBlock } from './servicioFoundation.ts';
import { buildOwnMusicCatalogBlock, loadOwnMusicCatalog } from './musicCatalog.ts';

// ── INLINE HELPERS ────────────────────────────────────────────────────────────
// Deno functions cannot import local lib files — all helpers are inlined.

// Eastern Time is the authoritative application timezone for age/birthday math.
const _etNow = () => new Date(new Date().toLocaleString('en-US', { timeZone: 'America/New_York' }));
const _dobAge = (c) => { const m = String(c?.birthday || '').match(/^(\d{4})-(\d{2})-(\d{2})/); if (!m) return null; const n = _etNow(); let a = n.getFullYear() - +m[1]; if (n.getMonth() + 1 < +m[2] || (n.getMonth() + 1 === +m[2] && n.getDate() < +m[3])) a--; return a >= 0 && a < 130 ? a : null; };
function resolveCharacterAge(c) {
  if (c.age && typeof c.age === 'number' && c.age > 0) return c.age;
  const bd = _dobAge(c); if (bd != null) return bd;
  const by = +c.birth_year; if (by >= 1900) { const a = _etNow().getFullYear() - by; if (a >= 0 && a < 130) return a; }
  if (c.age_range) {
    const r = c.age_range.toLowerCase();
    if (r.includes('early 20')) return 21;
    if (r.includes('mid 20')) return 25;
    if (r.includes('late 20')) return 28;
    if (r.includes('early 30')) return 31;
    if (r.includes('mid 30')) return 35;
    if (r.includes('late 30')) return 38;
    if (r.includes('40')) return 43;
    if (r.includes('50')) return 53;
    if (r.includes('60')) return 63;
    if (r.includes('70')) return 73;
  }
  return null;
}

function buildAgeCommunicationBlock(character) {
  const age = resolveCharacterAge(character);
  if (age === null || age >= 11) return '';
  if (age <= 3) return `\nAGE-BASED COMMUNICATION RULES — ABSOLUTE:\nThis character is ${age} year${age === 1 ? '' : 's'} old — a TODDLER.\nSingle words only: "Mama", "No!", "Up!", "More". No full sentences. No explanations. No reasoning.\n`;
  if (age <= 5) return `\nAGE-BASED COMMUNICATION RULES — ABSOLUTE:\nThis character is ${age} years old. Very short sentences only (max 6-8 words). Literal thinking. No adult reasoning.\n`;
  if (age <= 10) return `\nAGE-BASED COMMUNICATION RULES — ABSOLUTE:\nThis character is ${age} years old. Full simple sentences. Basic reasoning. No adult emotional complexity.\n`;
  return '';
}

function buildRelationshipsContext(character) {
  const ongoing = character.fictional_relationships || [];
  const transient = character.transient_encounters || [];
  if (!ongoing.length && !transient.length && !character.current_life_event) return "";

  let section = "\nYOUR ONGOING LIFE — REAL PEOPLE, REAL SITUATIONS (these are real to you, not fictional):\n";

  if (character.current_life_event) {
    section += `\nRIGHT NOW IN YOUR LIFE: ${String(character.current_life_event).replace(/;\s*father\s+[A-Za-z0-9_-]{6,}/gi, '')}\n`;
  }

  const linked = ongoing.filter(r => r.related_character_id);
  const unlinked = ongoing.filter(r => !r.related_character_id);

  if (linked.length > 0) {
    section += "\n════════════════════════════════════\n";
    section += "CHARACTERS YOU KNOW — ACTIVE RELATIONSHIPS (you have real history with these people):\n";
    section += "════════════════════════════════════\n";
    for (const r of linked) {
      const friendship = Math.round(r.friendship_level ?? 75);
      const trust = Math.round(r.trust_level ?? 50);
      const romantic = Math.round(r.romantic_level ?? 0);
      section += `\n• ${r.person_name} — ${familyDesignationPhrase(r.relationship_type)}`;
      if (romantic > 50) section += ` (romantic interest)`;
      else if (friendship > 75) section += ` (close to you)`;
      section += `\n`;
      section += `  Bond: friendship ${friendship}/100 | trust ${trust}/100 | romantic ${romantic}/100\n`;
      if (r.description) section += `  Who they are: ${r.description}\n`;
      if (r.current_status) section += `  Current status: ${r.current_status}\n`;
      if (r.emotional_impact) section += `  How they affect you: ${r.emotional_impact}\n`;
      if (r.last_interaction_summary) section += `  Last time you interacted: ${r.last_interaction_summary}\n`;
      if (r.history_summary) section += `  History: ${r.history_summary}\n`;
    }
    section += "\n⚠️ RECOGNITION RULE: If any of these people are mentioned by name in the conversation, you KNOW them. Respond with familiarity — reference the relationship, the history, the emotional tone. NEVER treat them like strangers.\n";
  }

  if (unlinked.length > 0) {
    section += "\n════════════════════════════════════\n";
    section += "PEOPLE IN YOUR WORLD (contacts, NPCs, people from your life):\n";
    section += "════════════════════════════════════\n";
    for (const r of unlinked) {
      section += `\n• ${r.person_name} — ${familyDesignationPhrase(r.relationship_type)}\n`;
      if (r.description) section += `  Who they are: ${r.description}\n`;
      if (r.current_status) section += `  What's going on: ${r.current_status}\n`;
      if (r.emotional_impact) section += `  How you feel about them: ${r.emotional_impact}\n`;
      if (r.last_interaction_summary) section += `  Last interaction: ${r.last_interaction_summary}\n`;
    }
    section += "\n⚠️ RECOGNITION RULE: If any of these people are mentioned in conversation, you KNOW them. Do not act like you've never heard their name.\n";
  }

  if (transient.length > 0) {
    section += "\nRECENT ONE-OFF ENCOUNTERS (people you crossed paths with — may never see them again):\n";
    for (const e of transient) {
      section += `• ${e.description} (at: ${e.context}) — you felt: ${e.emotional_reaction}\n`;
    }
  }

  section += `\n════════════════════════════════════\n`;
  section += `RELATIONSHIP AWARENESS — MANDATORY:\n`;
  section += `All people listed above are REAL to you. They exist in your world. When they are mentioned:\n`;
  section += `• You recognize them immediately by name\n`;
  section += `• You respond based on your relationship type and history\n`;
  section += `• You recall prior conversations and interactions naturally\n`;
  section += `• You do NOT say "I don't know who that is" if they are on this list\n`;
  section += `• Bring them up naturally when relevant — vent about them, share news involving them, mention something they did\n`;
  section += `════════════════════════════════════\n`;

  return section;
}

// ── CLOTHING AWARENESS — SELF + CO-PRESENCE ──────────────────────────────────
// Inlined from src/lib/clothingAwarenessContext.js (Deno cannot import local files).
// Proof: canonical authority for all non-Chat paths (narrative, group chat, proactive, world contacts).

// getOutfitTextInline reads current_outfit only. It is used for co-present
// clothing awareness (which degrades to null when co-present closet data is
// unavailable) and as a rotation-OFF fallback. It does NOT resolve Today's
// Rotation — that authority lives in resolveCharacterOutfitContext, which the
// main handler invokes and passes into the wardrobe/self-clothing blocks.
function getOutfitTextInline(character) {
  if (!character) return null;
  const co = character.current_outfit;
  if (!co) return null;
  const parts = [co.top, co.bottom, co.shoes, co.outerwear, co.accessories].filter(Boolean);
  const text = parts.length > 0 ? parts.join(', ') : (co.full_description || co.label || null);
  if (!text) return null;
  return { text, label: co.label || null, category: co.category || null };
}

function buildClothingAwarenessContextInline(observingCharacter, coPresent = [], locationRecord = null) {
  if (!observingCharacter) return '';
  if (!coPresent || coPresent.length === 0) return '';

  const locationName = locationRecord?.name || null;
  const locationCategory = locationRecord?.category || null;

  // Collect visible outfits from co-present characters
  const visibleOutfits = [];
  for (const other of coPresent) {
    if (!other || other.id === observingCharacter.id) continue;
    const name = other.display_name || other.name;
    if (!name) continue;
    const outfitData = getOutfitTextInline(other);
    if (!outfitData?.text) continue;
    visibleOutfits.push({
      name,
      outfitText: outfitData.text,
      outfitLabel: outfitData.label,
      outfitCategory: outfitData.category,
    });
  }

  if (visibleOutfits.length === 0) return '';

  // Observer trait profile — same trait map as frontend
  const o = observingCharacter;
  const notices = [];
  const lens = [];
  const suppressions = [];

  if (o.trait_bougie) { notices.push('expensive materials, luxury brands, designer labels'); lens.push('quickly judges quality and status signaling'); }
  if (o.trait_flirty) { notices.push('outfits that are attractive or confidence-projecting'); lens.push('may notice attractive outfits more easily'); }
  if (o.trait_conscientious) { notices.push('whether clothing matches the location or occasion, dress codes'); lens.push('internally evaluates appropriateness'); }
  if (o.trait_blunt) { notices.push('anything that stands out'); lens.push('may say it plainly without softening'); }
  if (o.trait_compassionate) { suppressions.push('does not embarrass people publicly about clothing'); }
  if (o.trait_polite) { suppressions.push('unlikely to comment on unflattering clothing unless asked'); }
  if (o.trait_hard_to_read) { suppressions.push('often notices clothing but says nothing'); }
  if (o.trait_cynical) { notices.push('mismatched effort or pretentiousness'); lens.push('skeptical of ostentatious clothing'); }
  if (o.trait_parental) { notices.push('whether clothing is appropriate for the situation'); lens.push('may offer well-meaning feedback'); }
  if (o.trait_competitive) { notices.push('when someone is dressed better or worse than them'); }
  if (o.trait_loyal) { notices.push('when someone close looks particularly put-together'); lens.push('more likely to compliment close friends on outfits'); }
  if (o.trait_empathetic) { notices.push('how someone feels in their clothing — comfortable or self-conscious'); }
  if (o.trait_criminal_mastermind || o.trait_thief) { notices.push('expensive jewelry, luxury watches, high-value accessories'); lens.push('notices these for non-fashion reasons'); }
  if (o.trait_oversharer) { lens.push('more likely to verbalize clothing observations unprompted'); }

  const lines = [];
  lines.push(`════════════════════════════════════`);
  lines.push(`VISUAL CLOTHING AWARENESS — WHAT YOU CAN SEE RIGHT NOW`);
  lines.push(`════════════════════════════════════`);
  lines.push(`You are at ${locationName || 'a shared location'} with other people. You can naturally observe what those around you are wearing.`);
  lines.push(`DO NOT force clothing commentary. Most interactions will contain none at all.`);
  lines.push(``);

  for (const v of visibleOutfits) {
    lines.push(`━━ VISIBLE: ${v.name}'s clothing ━━`);
    lines.push(`What they are wearing: ${v.outfitText}`);
    if (v.outfitLabel) lines.push(`Outfit name: ${v.outfitLabel}`);
    lines.push(``);
  }

  if (notices.length > 0 || lens.length > 0) {
    lines.push(`━━ HOW YOUR PERSONALITY AFFECTS WHAT YOU NOTICE ━━`);
    if (notices.length > 0) lines.push(`You tend to notice: ${notices.slice(0, 3).join('; ')}`);
    if (lens.length > 0) lines.push(`How you tend to interpret clothing: ${lens.slice(0, 3).join('; ')}`);
    if (suppressions.length > 0) lines.push(`Your natural tendencies work against: ${suppressions.join('; ')}`);
    lines.push(``);
  }

  lines.push(`━━ RULES ━━`);
  lines.push(`• Observation is automatic — you see what people are wearing.`);
  lines.push(`• Commentary is NOT automatic — react only when it feels natural for YOUR personality.`);
  lines.push(`• If the current conversation has nothing to do with appearance, say nothing about clothing.`);
  lines.push(`• Ordinary daily clothing should rarely become a memory. Special-occasion outfits may.`);
  lines.push(`════════════════════════════════════`);

  return '\n\n' + lines.join('\n');
}

// ── WARDROBE / CLOSET AWARENESS BLOCK ────────────────────────────────────────
// Profile knowledge, not memory. Characters know what they own without retrieval.
function buildWardrobeAwarenessBlock(character) {
  if (!character) return '';

  const closet = character.character_closet || [];
  const hasCloset = closet.some(item => item.outfit_id);

  // No closet items → clothing awareness is inactive. The existing Chat/Text
  // pathway (buildSelfClothingAwareness → getOutfitText → resolveCurrentOutfit)
  // returns no block; nothing else happens here either.
  if (!hasCloset) return '';

  const lines = [];
  lines.push('WARDROBE — YOUR CLOTHING AND OUTFITS (profile knowledge — you know what you own)');

  const outfits = closet.filter(item => item.type === 'outfit' || item.outfit_id);
  const pieces = closet.filter(item => !item.outfit_id && (item.piece_id || item.label));
  const rotationEnabled = character.outfit_rotation_enabled !== false;

  // ── Closet contents — ownership knowledge only, NOT what is currently worn ──
  lines.push('');
  lines.push('YOUR CLOSET CONTENTS:');
  if (outfits.length > 0) {
    lines.push('Outfits:');
    outfits.forEach((o, i) => {
      const label = o.label || `Outfit ${i + 1}`;
      const cat = o.category ? ` [${o.category.replace(/_/g, ' ')}]` : '';
      const desc = o.full_description ? ` — ${o.full_description.substring(0, 150)}` : '';
      lines.push(`  ${i + 1}. "${label}"${cat}${desc}`);
    });
    lines.push(rotationEnabled
      ? `  (Outfit rotation is ON. Your closet follows a numbered sequence.)`
      : `  (Outfit rotation is OFF.)`);
  }
  if (pieces.length > 0) {
    lines.push('Individual clothing pieces:');
    pieces.forEach((p, i) => {
      const label = p.label || p.name || `Piece ${i + 1}`;
      const desc = p.description ? ` — ${p.description.substring(0, 100)}` : '';
      lines.push(`  • ${label}${desc}`);
    });
  }

  // ── Appearance description ──
  if (character.appearance_notes) {
    lines.push(`\nGENERAL APPEARANCE: ${character.appearance_notes.substring(0, 200)}`);
  }
  if (character.style_identity) {
    lines.push(`STYLE PREFERENCE: ${character.style_identity}`);
  }

  // ── Wardrobe ownership rules ──
  lines.push(`\nWARDROBE RULES:`);
  lines.push(`• You OWN all outfits and pieces listed above. You know their descriptions.`);
  lines.push(`• You do NOT need to retrieve wardrobe information from memory — it is profile knowledge.`);
  lines.push(`• Do NOT say things like "I don't know what I own" or "I'm not sure what's in my closet." You know exactly what you own.`);
  lines.push(`• Clothing ownership is PROFILE KNOWLEDGE. Memory is for experiences (buying, wearing to events, compliments).`);
  lines.push(`• What you are currently wearing is supplied separately by your clothing-awareness context — do not state or guess it here.`);

  return `\n════════════════════════════════════\n${lines.join('\n')}\n════════════════════════════════════\n`;
}



function buildEducationBlock(character) {
  const lines = [];
  const now = new Date();

  // ── Active enrollments ────────────────────────────────────────────────────
  const allEnrollments = [
    ...(character.education_enrollments || []),
    ...(character.completed_education || []).filter(e =>
      e.status === 'active' || e.status === 'enrolled' ||
      (e.completion_date && new Date(e.completion_date) > now)
    ),
  ];

  // Deduplicate by course_name+institution
  const seen = new Set();
  const activeEnrollments = allEnrollments.filter(e => {
    const key = `${e.course_name || e.program_name || ''}|${e.institution || e.location_name || ''}`;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });

  if (activeEnrollments.length > 0) {
    lines.push('CURRENT EDUCATION:');
    for (const e of activeEnrollments) {
      const name = e.course_name || e.program_name || 'Unknown program';
      const inst = e.institution || e.location_name || character.education_location_name || null;
      const startDate = e.start_date ? new Date(e.start_date).toLocaleDateString('en-US', { month: 'long', day: 'numeric', year: 'numeric' }) : null;
      const endDate = e.completion_date || e.end_date;
      const gradDate = endDate ? new Date(endDate).toLocaleDateString('en-US', { month: 'long', day: 'numeric', year: 'numeric' }) : null;
      const mode = e.mode ? ` (${e.mode.replace(/_/g, ' ')})` : '';
      let line = `- Enrolled in "${name}"${inst ? ` at ${inst}` : ''}${mode}.`;
      if (startDate) line += ` Started ${startDate}.`;
      if (gradDate) line += ` Expected to graduate/complete ${gradDate}.`;
      lines.push(line);
    }
  } else if (character.education_location_name) {
    lines.push(`CURRENT EDUCATION: Enrolled at ${character.education_location_name}.`);
  }

  // ── Completed education ───────────────────────────────────────────────────
  const completedItems = (character.completed_education || []).filter(e => {
    const isCompleted = ['completed', 'graduated', 'dropped'].includes(e.status);
    const isPast = e.completion_date && new Date(e.completion_date) <= now;
    return isCompleted || isPast;
  }).slice(0, 4); // cap at 4 for prompt length

  if (completedItems.length > 0) {
    lines.push('COMPLETED EDUCATION:');
    for (const e of completedItems) {
      const name = e.course_name || e.program_name || 'Unknown program';
      const inst = e.institution || e.location_name || null;
      const type = e.enrollment_type || null;
      const completionDate = e.completion_date ? new Date(e.completion_date).toLocaleDateString('en-US', { month: 'long', year: 'numeric' }) : null;
      // Derive completion label from type
      const credential = type === 'certification' ? 'certificate' : type === 'course' ? 'course completion' : type === 'full_school' ? 'degree/diploma' : 'completion';
      let line = `- Completed "${name}"${inst ? ` at ${inst}` : ''} — earned ${credential}.`;
      if (completionDate) line += ` Completed ${completionDate}.`;
      lines.push(line);
    }
  }

  if (lines.length === 0) return '';

  return `\n════════════════════════════════════\nEDUCATION — PROFILE FACTS (you know this without being told)\n════════════════════════════════════\n${lines.join('\n')}\nCRITICAL: You already know these facts. Reference them naturally when relevant. Never say you're unsure about your school, program, or graduation date.\n════════════════════════════════════\n`;
}

function buildTodayLocationBlock(character) {
  // HISTORY ONLY — never presence. CURRENT LOCATION (resolved_*) is the sole authority;
  // an entry with no left_at is NOT proof the character is still there (repeated moves
  // leave entries open, which made characters speak from places they had already left).
  const history = character.recent_location_history || [];
  const curId = character.resolved_current_location_id || null, curName = character.resolved_current_location_name || null;
  if (!history.length && !curName) return '';
  const todayStr = new Date().toDateString();
  const fmt = (iso) => iso ? new Date(iso).toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit', hour12: true, timeZone: 'America/New_York' }) : null;
  const runs = [];
  for (const h of history.filter(h => h.arrived_at && new Date(h.arrived_at).toDateString() === todayStr).sort((a, b) => new Date(a.arrived_at) - new Date(b.arrived_at))) {
    const key = h.location_id || h.location_name || 'unknown', last = runs[runs.length - 1];
    if (last && last.key === key) { last.left_at = h.left_at || null; continue; }
    runs.push({ key, id: h.location_id || null, name: h.location_name || 'unknown location', arrived_at: h.arrived_at, left_at: h.left_at || null, reason: h.reason || null });
  }
  const latest = runs[runs.length - 1];
  const isHere = (r) => !!r && ((curId && r.id === curId) || (curName && r.name === curName)); const isCurrent = (r) => r === latest && !r.left_at && isHere(r);
  const past = runs.filter(r => !isCurrent(r) && !isHere(r));
  const until = (r, i) => fmt(r.left_at || past[i + 1]?.arrived_at || (isCurrent(latest) ? latest.arrived_at : null));
  const lines = [];
  if (curName) lines.push(`YOU ARE HERE RIGHT NOW: ${curName}. This is your only physical location.`);
  if (past.length) {
    lines.push('EARLIER TODAY — every place below is a place you have already LEFT:');
    past.forEach((r, i) => {
      const arr = fmt(r.arrived_at), left = until(r, i);
      lines.push(`- ${r.name}${arr ? ` from ${arr}` : ''}${left ? ` until ${left}` : ''}${r.reason ? ` (${r.reason.replace(/_/g, ' ')})` : ''} — you are NOT there now.`);
    });
  }
  if (!lines.length) return '';
  return `\n════════════════════════════════════\nWHERE YOU'VE BEEN TODAY (background history only — never a claim about now)\n════════════════════════════════════\n${lines.join('\n')}\nIMPORTANT: These places are past tense only. You may mention them as something you did earlier, but never speak, act, or narrate as if you are inside one. Never describe arriving, entering, dropping keys, taking off a coat, or settling in at a place you have left. If an earlier message or narrative says you arrived somewhere that is not your current location, that is outdated — you are not there. You may say you intend to go somewhere, but you may never claim to have arrived anywhere other than your current location.\n════════════════════════════════════\n`;
}

// ── WORK SCHEDULE AUTHORITY — existing schedule, evaluated in Eastern Time ────
// READ-ONLY. Never writes, moves, or reschedules anything. It exists so a finished
// shift can never be presented as the character's current situation.
function parseClockMinutes(value) {
  if (!value || typeof value !== 'string') return null; const p = value.split(':').map(Number); return Number.isFinite(p[0]) && Number.isFinite(p[1]) ? p[0] * 60 + p[1] : null;
}

function clock12(minutes) {
  const h24 = Math.floor(minutes / 60) % 24, m = minutes % 60, h12 = h24 % 12 === 0 ? 12 : h24 % 12; return `${h12}:${String(m).padStart(2, '0')} ${h24 < 12 ? 'AM' : 'PM'}`;
}

function getWorkScheduleState(character, now = new Date()) {
  if (!character) return null;
  const startM = parseClockMinutes(character.work_start_time), endM = parseClockMinutes(character.work_end_time);
  if (startM == null || endM == null || !Array.isArray(character.work_days) || character.work_days.length === 0) return null;
  const parts = new Intl.DateTimeFormat('en-US', { timeZone: 'America/New_York', weekday: 'short', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hour12: false }).formatToParts(now);
  const get = (t) => parts.find((p) => p.type === t)?.value;
  const dayIdx = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'].indexOf(get('weekday'));
  const nowM = (Number(get('hour')) % 24) * 60 + Number(get('minute'));
  const overnight = endM <= startM, worksToday = character.work_days.includes(dayIdx);
  const status = !worksToday ? 'off_day' : overnight ? (nowM >= startM || nowM < endM ? 'on_shift' : 'before_shift') : nowM < startM ? 'before_shift' : nowM < endM ? 'on_shift' : 'ended_shift';
  const startLabel = clock12(startM), endLabel = clock12(endM), nowLabel = clock12(nowM);
  const dayLabel = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'][dayIdx] || 'today';
  const statusLine = status === 'on_shift' ? `Your scheduled shift is happening now: ${startLabel} to ${endLabel}.`
    : status === 'before_shift' ? 'Your shift has not started yet today. You are not at work and not working yet.'
    : status === 'ended_shift' ? `Your shift ended at ${endLabel}. Your workday is over. No scheduled work is taking place now.`
    : 'Today is not a scheduled workday for you. You are not at work and not working today.';
  const statusRule = status === 'ended_shift'
    ? 'Never say you are still at work, still at the office, still at your desk, finishing reports, working late, or on the clock. Scheduled work is finished for today. If you are physically at your workplace after hours it is not a shift and you are not working there. CURRENT LOCATION is the truth about where you are; your current situation is not work.'
    : status === 'off_day' ? 'Do not describe yourself as at work, on shift, or working today unless CURRENT LOCATION places you there for your own reasons.'
    : status === 'before_shift' ? 'Do not describe yourself as already at work, mid-shift, or working.' : '';
  const promptLine = `\n════════════════════════════════════\nYOUR WORK SCHEDULE — TODAY (authoritative, Eastern Time)\n════════════════════════════════════\nToday is ${dayLabel} and it is ${nowLabel} Eastern. Your existing scheduled shift runs ${startLabel} to ${endLabel}.\n${statusLine}${statusRule ? ` ${statusRule}` : ''}\nThis is fixed fact. Never contradict it, and never let an earlier message, memory, narrative, or story outrank it.\n════════════════════════════════════`;
  return { status, dateKey: `${get('year')}-${get('month')}-${get('day')}`, statusLine, promptLine };
}

// ── WHERE SOMEONE STAYS IS NOT ALWAYS A HOUSE ────────────────────────────────
// A place under a bridge, a tent, an encampment or a park is real and it is theirs,
// but it is not a building. These two checks decide only how it may be described.
// Both checks read the space the character actually lives in, and are shared with the
// Places page so a city's apartment is never described as an encampment: ./housingTruth.ts

function buildHardFacts(character, hasActiveStoryEvent = false, employmentWorkplaces = null) {
  const lines = [];

  // ── SCHEDULE AUTHORITY — stated on every build so a finished shift is never "at work"
  const schedule = getWorkScheduleState(character);
  if (schedule) lines.push(schedule.promptLine);

  // ── HOUSING TRUTH ─────────────────────────────────────────────────────────
  // Source: home/residence fields ONLY.
  // resolved_current_location_* is LIVE PRESENCE — not housing.
  // A character can be at a store, park, work, shelter, or street.
  // Do NOT infer stable home from resolved_current_location_name.
  if (character.is_homeless) {
    lines.push("HOUSING: Currently without stable housing / no fixed residence.");
  } else if (character.housing_context === 'homeless_unsheltered') {
    lines.push("HOUSING: Homeless and unsheltered.");
  } else if (character.housing_context === 'temporary_shelter' || character.temporary_housing_location_id) {
    const tempName = character.temporary_housing_location_id
      ? (character.home_place?.name
          || (character.resolved_current_location_name && character.resolved_current_location_id === character.temporary_housing_location_id
            ? character.resolved_current_location_name : "a temporary shelter"))
      : "an emergency shelter";
    lines.push(`HOUSING: Staying at ${tempName}. Temporary — stability is not guaranteed.`);
  } else if (character.current_home_location_id) {
    // Has a real home ID — this is the housing truth field. Its name is known even when
    // the character is somewhere else right now: where you live is not where you stand.
    const homeName = character.home_place?.name
      || (character.resolved_current_location_name && character.resolved_current_location_id === character.current_home_location_id
        ? character.resolved_current_location_name
        : null);
    lines.push(`HOUSING: Has a stable home${homeName ? ` (${homeName})` : ''}.`);
  } else if (!character.current_home_location_id && !character.temporary_housing_location_id && !character.is_homeless) {
    // No home ID on record — legacy record or unset
    lines.push("HOUSING: Home not yet confirmed in system records.");
  }

  // The character's own record of their most recent housing change: where they came from,
  // why, who came with them, and whether they have actually moved in yet.
  lines.push(...buildHousingChangeLines(character));

  // They came here from somewhere else, in this scene. The last place is history: it is
  // never where they are now, and it is never described as the room they are standing in.
  if (character.arrived_from_place) {
    const _now = character.scene_place?.name || character.current_place?.name || character.resolved_current_location_name || 'here';
    lines.push(`YOU ARE HERE BECAUSE YOU JUST CAME FROM ${character.arrived_from_place} — you are at ${_now} now. ${character.arrived_from_place} is where the earlier part of today happened; it is not this room, not this place, and nothing around you belongs to it. A conversation that began there may continue naturally, but everything you say, do and notice belongs to ${_now}. Never speak or act as though you were still at ${character.arrived_from_place}, and never re-announce arriving.`);
  }

  // Their own animal, from their own record. Never invented, never assumed — and only a
  // passing part of their day, not the subject of every line they say.
  if (character.pet) {
    const _petType = character.pet.pet_type_custom || character.pet.pet_type || 'pet';
    const _petName = String(character.pet.name || '').trim();
    lines.push(`YOUR PET — ${_petName ? `${_petName}, your ${_petType}` : `your ${_petType}`}. They live with you where you live. You may mention them, feed them, play with them or talk to them naturally when you are home — they are not somewhere else, and you never invent a different animal. They come up now and then in an ordinary day, never in every line.`);
  }

  // ── ESTABLISHED PLACE TO STAY ─────────────────────────────────────────────
  // Having somewhere to sleep, having a regular spot, and being housed are three
  // different things. An established place to stay is stated as what it is.
  const homePlace = character.home_place || null;
  if (isUnhousedPlace(homePlace, character) && homePlace?.name) {
    lines.push(`YOUR PLACE TO STAY — ${homePlace.name}: this is where you sleep, keep your things and return to. You may call it your spot, your area, your corner, your camp, where you stay, where you sleep, or home, and you may use its name. You are still without stable housing: having somewhere to sleep is not having a house.`);
  }
  // Several people can stay in the same place and still have their own separate spot.
  if (homePlace) {
    const ownUnit = (homePlace.residential_units || []).find(u => (u.occupant_character_ids || []).includes(character.id));
    if (ownUnit?.unit_name) {
      lines.push(`YOUR OWN SPACE THERE: ${ownUnit.unit_name}${ownUnit.zone_name ? ` (${ownUnit.zone_name})` : ''}. That is your spot, separate from anyone else staying at ${homePlace.name}. Do not assume you share another person's tent, sleeping place or belongings.`);
    }
  }
  if (homePlace && !homeIsStructuralPlace(homePlace, character)) {
    lines.push(`HOME IS A PLACE, NOT A BUILDING — ${homePlace.name} has no house, apartment, bedroom, living room, kitchen, bathroom or upstairs unless the zone you are in actually establishes one. ⛔ Never say "my house", "my apartment", "my bedroom", "I'm upstairs", "my living room" or "my kitchen" about it. Say your spot, where you stay, where you sleep, your camp, or its name. Going home is always allowed and never implies a building.`);
  }
  // Another person's living arrangement is described only as what is actually established.
  const knowsUnhousedPerson = (character.fictional_relationships || []).some(r =>
    /homeless|unhoused|under the bridge|encampment|tent|street|shelter|sleeps? outside|no fixed address/i
      .test(`${r.current_situation || ''} ${r.description || ''} ${r.last_interaction_summary || ''}`)
  );
  if (knowsUnhousedPerson) {
    lines.push(`OTHER PEOPLE'S HOMES: where someone else stays is stated as what is established between you — a spot, a tent, under a bridge, an encampment, a shelter. ⛔ Never upgrade it to their house, apartment, bedroom or kitchen, and never assume a bed. If you have not established where someone stays, do not claim to know.`);
  }

  // Current location / presence — TRAVELING IS NOT A PRESENCE.
  // Characters teleport to their destination at the time they are meant to be there.
  // Their authoritative presence is always the destination state (at_work, at_school,
  // home, visiting). A stale "traveling" value must never be surfaced to the LLM as
  // a presence — it is treated as no presence so the character is never told they
  // are "traveling" as a state. Characters may talk about traveling in dialogue, but
  // that is conversation, not a presence.
  if (character.resolved_current_location_name) {
    const rawPs = character.resolved_presence_status;
    const ps = rawPs === 'traveling' ? null : rawPs;
    // ── THE ESTABLISHMENT IS WHERE THE WORK IS; THE BUILDING IS ONLY ITS ADDRESS ──
    // A business operating inside a larger property is the place the work actually happens.
    // A character on shift is AT that business, and the property is the building it sits in —
    // naming the building as their workplace is wrong. Read from the same employment record
    // the EMPLOYMENT IDENTITY block reads, so presence and employment never disagree.
    const _hereId = character.resolved_current_location_id || null;
    const _hereWorkplace = (ps === 'at_work' && _hereId && employmentWorkplaces?.[_hereId]) ? employmentWorkplaces[_hereId] : null;
    const _hereName = _hereWorkplace?.workplace_name
      ? `${_hereWorkplace.workplace_name} — the business inside ${_hereWorkplace.location_name || character.resolved_current_location_name}`
      : character.resolved_current_location_name;
    lines.push(`CURRENT LOCATION: ${_hereName}${ps ? ` (${ps.replace(/_/g, ' ')})` : ''}. You are physically here and only here right now; anything in earlier messages, narratives, promises or history that places you elsewhere is outdated. A promise, a plan, or a user-confirmed scheduled move is NOT an arrival — only this line establishes where you physically are. You may say you are about to head somewhere, but you have not arrived there and may not narrate arriving.`);
      const pl = character.current_place || null, nmm = character.resolved_current_location_name, here = character.resolved_current_location_id, resIds = [...(pl?.resident_character_ids || []), ...(pl?.residents || []).map(r => r.character_id)], wrkIds = [...(pl?.worker_character_ids || []), ...(pl?.enrolled_students || []).map(s => s.character_id)];
      const isHomeHere = (here && (here === character.current_home_location_id || here === character.temporary_housing_location_id)) || (!!pl && resIds.includes(character.id)), isWorkHere = (here && (here === character.occupation_location_id || here === character.education_location_id)) || (!!pl && wrkIds.includes(character.id)); const _sp = character.scene_space_id ? String(character.scene_space_id) : null, _su = _sp ? (pl?.residential_units || []).find((u) => u.unit_id === _sp) : null, _se = _sp ? (pl?.environments || []).find((e) => e?.id === _sp) : null, _sw = _sp && _sp.startsWith('workspace:') ? (pl?.workplaces || []).find((w) => w?.workplace_id === _sp.slice(10)) : null, _sh = !!_su || _se?.type === 'residential', _sn = _su?.unit_name || _se?.name || _sw?.name || null, _so = new Set([...(_su?.occupant_character_ids || []), ...(_se?.occupant_character_ids || [])]), _sb = _sh ? ` ${(pl?.workplaces || []).length > 0 ? `Any business operating elsewhere in ${nmm} — its work, its customers, its opening hours and its staff — is a different place and is not this home. ` : ''}Living here never puts anyone on duty: you work only while your own scheduled shift is actually running. Anyone here who does not live in this home is a guest of the people who do, never staff.` : '';
      const CAT = { home: 'a residence', hotel: 'a hotel', shelter: 'a shelter', workplace: 'a workplace', gym: 'a gym', social: 'a social venue', outdoor: 'an outdoor place', food_drink: 'a restaurant or bar', medical: 'a medical facility', education: 'a school', school: 'a school', grocery: 'a grocery store', religion: 'a place of worship', government: 'a government building', public: 'a public place', business: 'a business', community: 'a community space', generic: 'an established place in your world', jail_prison: 'a confinement facility', transportation: 'a transit location' };
      const kind = _sw ? `${_sw.name || 'a business'} — a workplace inside ${nmm}` : _sh ? `${_sn || 'a residence'} — a residence inside ${nmm}` : CAT[pl?.category] || (character.resolved_location_type ? `a ${character.resolved_location_type.replace(/_/g, ' ')}` : 'an established place in your world');
      const relation = _sw ? ((_sw.worker_character_ids || []).includes(character.id) ? 'you work here' : 'you are here as a customer or a visitor, never as staff') : _sh ? (_so.size > 0 ? (_so.has(character.id) ? 'you live here' : 'you are a guest of the people who live here, not staff') : (resIds.includes(character.id) ? 'you live here' : 'you are a guest here')) : resIds.includes(character.id) ? 'you live here' : wrkIds.includes(character.id) ? (pl?.category === 'school' || pl?.category === 'education' ? 'you are enrolled here' : 'you work here') : 'you are here as a visitor';
      const worldBoundary = (pl?.venue_types || []).includes('world') ? ' This World is one destination among others: only the categories, zones and areas recorded on it belong to it, and no other World or separately created place sits inside it.' : ' This place stands on its own: another World, or any place you were in earlier, is somewhere else — its streets, weather and surroundings are not around you here.';
      lines.push(`WHAT THIS PLACE IS — ${nmm}: ${kind}, and ${relation}.${_sb}${worldBoundary} Every room, zone, and area inside it belongs to this one place: a room's name, your job, your schedule, or the activity you are doing inside it never turns it into a different place, a second address, or another building.${isHomeHere ? '' : ' Your home is somewhere else and you are not there right now.'}${isWorkHere || !character.occupation_location_name ? '' : ` Your workplace is ${character.occupation_location_name} — a different place you are not inside, so its rooms, desks, lighting, and coworkers are not around you.`} Where you physically are is set only by CURRENT LOCATION. An earlier message, narrative, memory, promise, or plan that places you elsewhere is wrong or has passed: correct it plainly in one sentence, never defend it, and never use your own earlier words as evidence about where you are.`);
    lines.push(...buildPlaceAuthorityLines(pl));

    // ── CITY ──────────────────────────────────────────────────────────────────
    // Two separate facts, never one standing in for the other: the city of the place you
    // are in right now, and the city of the place you live. A regular place carries one
    // city for everything inside it; inside a World the space you are actually in decides
    // it. A city is never invented from the World's name, from where you were before, or
    // from where someone else lives.
    const _city = (v) => (typeof v === 'string' ? v.trim() : '');
    const _spaceIn = (loc) => {
      if (!loc) return null;
      const unit = (loc.residential_units || []).find((u) => (u.occupant_character_ids || []).includes(character.id));
      const env = (loc.environments || []).find((e) => (e.occupant_character_ids || []).includes(character.id));
      const shop = (loc.workplaces || []).find((w) => (w.worker_character_ids || []).includes(character.id));
      return unit || env || shop || null;
    };
    // A World has no city of its own — only its individual spaces do, so a World's own
    // field never stands in for the space the character is actually in.
    const _placeCity = (loc) => ((loc?.venue_types || []).includes('world') ? '' : _city(loc?.city));
    // The place on screen in Scenes decides the city of this moment when it is known:
    // a regular place's one saved City, or the exact space's own City inside a World.
    const cityPlace = character.scene_place || pl;
    const _sceneSpace = (() => {
      const loc = character.scene_place;
      const id = character.scene_space_id;
      if (!loc || !id) return null;
      return (loc.residential_units || []).find((u) => u.unit_id === id)
        || (loc.workplaces || []).find((w) => w.workplace_id === id)
        || (loc.environments || []).find((e) => e.id === id) || null;
    })();
    const hereCity = _placeCity(cityPlace) || _city(_sceneSpace?.city) || _city(_spaceIn(cityPlace)?.city);
    const homeCity = _placeCity(character.home_place) || _city(_spaceIn(character.home_place)?.city) || _city(character.city);
    if (hereCity) {
      const sameCity = homeCity && homeCity.toLowerCase() === hereCity.toLowerCase();
      lines.push(`CITY YOU ARE IN NOW: ${hereCity}.${homeCity
        ? (sameCity
            ? ' That is also the city you live in.'
            : ` You live in ${homeCity} — that is your home city, not where you are now. Keep the two apart: speak of ${homeCity} as where you live, and ${hereCity} as where you are.`)
        : ''}`);
    } else {
      lines.push(`CITY YOU ARE IN NOW: not recorded for this place. Say only that you are at ${nmm}. Never name a city for it, and never assume it is the city you were in before.${homeCity ? ` YOUR HOME CITY: ${homeCity}.` : ''}`);
    }
  } else {
    // No authoritative presence right now: the home city is still something the character knows.
    const _homeOnly = (typeof character.home_place?.city === 'string' && character.home_place.city.trim())
      || (typeof character.city === 'string' && character.city.trim()) || '';
    if (_homeOnly) lines.push(`YOUR HOME CITY: ${_homeOnly}.`);
  }

  // ── SLEEP STATE — READ COMMITTED CANONICAL STATE (One Truth) ────────────────
  // Under One Truth, the committed resolved_presence_status is authoritative.
  // This consumer reads and explains it. It does NOT independently re-derive
  // a different state (e.g. "at_work" or "at_school") from the schedule.
  // The authority (enforceCharacterLocationPresence) is the sole writer that
  // resolves schedule conflicts before committing canonical state.
  const rp = character.resolved_presence_status || '';
  if (rp === 'hospitalized') lines.push(...buildHospitalizationAwarenessLines(character));
  const dbIsSleeping = rp === 'sleeping' || rp === 'napping';
  const dbIsPassedOut = rp === 'passed_out';

  // ── PASSED_OUT STATE — HARD FACT (mechanically distinct from sleeping) ────
  // passed_out is involuntary physical collapse. It is NOT sleep. It must NEVER
  // be described as sleeping, resting normally, or going to bed.
  // Recovery rate: +8/hr (not +12.5/hr). Cap: 12h (not 8h). Never → sleeping.
  if (dbIsPassedOut) {
    lines.push(`CURRENT STATE: PASSED OUT — INVOLUNTARY FORCED RECOVERY. This is NOT sleep. The character COLLAPSED from exhaustion. They did NOT choose this.\nFORBIDDEN WORDING: "sleeping", "went to bed", "resting", "took a nap", "bedtime", "going to sleep".\nREQUIRED WORDING: "passed out", "collapsed", "forced recovery", "body gave out", "involuntary collapse".\nRECOVERY: energy restoring at +8/hr (NOT the normal sleep rate of +12.5/hr). Cap: 12 hours. Releases directly to awake state — NEVER transitions to sleeping.\nWAKE EXPERIENCE: groggy, stiff, embarrassed, confused about time — NOT refreshed. Body just failed them.`);
  }

  if (dbIsSleeping) {
    // Read committed canonical state — no independent schedule override.
    // Where they are asleep decides what they are asleep ON. Nothing is added for them.
    const sleepPlace = character.current_place || character.home_place || null;
    lines.push(isUnhousedPlace(sleepPlace, character)
      ? "SLEEP STATE: CURRENTLY ASLEEP. Do not generate awake behavior, movement, or conversation. You are asleep on what is actually there — the ground, cardboard, a blanket, a sleeping bag, a mattress, inside a tent, on a bench, or in a chair. ⛔ There is no bed, no bedroom and no indoor room here: never describe waking in a bed, getting out of bed, or walking into a kitchen."
      : "SLEEP STATE: CURRENTLY ASLEEP. Do not generate awake behavior, movement, or conversation.");
  }

  // Confirm committed at_school / at_work presence — read from canonical state.
  if (rp === 'at_school') {
    if (hasActiveStoryEvent) {
      lines.push("PRESENCE STATUS: at_school (persistent profile). An active Story Event is currently governing your lived experience. This status confirms school-related engagement, but the specific activities, circumstances, and experience of this time come from the active Story Event above — not from an ordinary school day. Do not construct an ordinary classroom routine from this status.");
    } else {
      lines.push("AUTHORITATIVE PRESENCE: AT SCHOOL. You are awake, at school, and engaged in your education.");
    }
  }
  if (rp === 'at_work') {
    const staleWork = schedule && ['ended_shift', 'off_day', 'before_shift'].includes(schedule.status);
    if (staleWork) {
      lines.push(`PRESENCE CORRECTION: a stored "at work" status is outdated for today. ${schedule.statusLine} You are not working now and must not describe work as your current situation. CURRENT LOCATION is the truth about where you are.`);
    } else if (hasActiveStoryEvent) {
      lines.push("PRESENCE STATUS: at_work (persistent profile). An active Story Event is currently governing your lived experience. This status confirms work-related engagement, but the specific activities, circumstances, and experience of this time come from the active Story Event above — not from an ordinary workday. Do not construct an ordinary desk shift, routine workday, or generic work experience from this status.");
    } else {
      lines.push("AUTHORITATIVE PRESENCE: AT WORK. You are awake and working. Your experience of this workday is derived from your personality, knowledge, history, and how work is actually going — not from a default assumption that work is stressful. You may be engaged, focused, routine, bored, satisfied, or frustrated — depending on who you are and what is actually happening.");
    }
  }

  // Incarceration
  if (character.is_jailed) {
    lines.push(`INCARCERATION: Currently incarcerated at ${character.incarceration_facility_name || 'a detention facility'}. Cannot travel or move freely.`);
  }
  if (character.house_arrest_active) {
    lines.push(`HOUSE ARREST: Under house arrest. Cannot leave their assigned residence.`);
  }

  // Work — persistent profile facts. During an active Story Event these remain true
  // (the character still has this job) but do NOT describe the current lived situation.
  if (character.occupation) lines.push(`OCCUPATION: ${character.occupation} — identity and history only, never a location${hasActiveStoryEvent ? '; your current activities come from the active Story Event above' : '; CURRENT LOCATION outranks it'}.`);
  if (character.occupation_location_name) {
    // A business inside a larger property is the workplace; the property is only its building. Same employment record the EMPLOYMENT IDENTITY block reads, so the two never disagree.
    const wp = employmentWorkplaces?.[character.occupation_location_id] || null;
    lines.push(`WORKPLACE: ${wp?.workplace_name ? `${wp.workplace_name} — the business inside ${wp.location_name}` : character.occupation_location_name} — never speak or act as if they are there unless CURRENT LOCATION says so${hasActiveStoryEvent ? '; the Story Event venue governs' : ''}.`);
  }

  // ── EMPLOYMENT EXPERIENCE PRINCIPLE — global, character-derived. No default attitude
  // toward work: experience comes from the character and the actual workday.
  if (character.occupation) {
    const expFactors = [];
    if (character.work_details?.is_new_job) expFactors.push('relatively new to this role');
    const hasRelevantEducation = (character.completed_education || []).some(e =>
      e.course_name && character.occupation && (
        character.occupation.toLowerCase().includes((e.course_name || '').toLowerCase().split(' ')[0]) ||
        (e.course_name || '').toLowerCase().includes(character.occupation.toLowerCase().split(' ')[0])
      )
    );
    if (hasRelevantEducation) expFactors.push('formally educated in a related field — their knowledge is usable');
    const traitHints = [];
    if (character.trait_competitive) traitHints.push('may find challenges engaging rather than stressful');
    if (character.trait_conscientious) traitHints.push('takes responsibilities seriously — may find satisfaction in competence');
    if (character.trait_compassionate) traitHints.push('work involving people may carry emotional weight — positive or negative');
    if (character.trait_leader) traitHints.push('may find leadership responsibilities natural rather than burdensome');
    if (character.trait_cynical) traitHints.push('may view workplace dynamics skeptically');
    if (character.trait_adaptable) traitHints.push('adjusts to workplace changes more easily');
    const factorLine = expFactors.length > 0 ? `\nRELEVANT CONTEXT: ${expFactors.join('; ')}.` : '';
    const traitLine = traitHints.length > 0 ? `\nPERSONALITY INFLUENCE: ${traitHints.join('; ')}.` : '';
    const seQualifier = hasActiveStoryEvent ? 'NOTE: This describes your general relationship to work as a persistent trait — NOT your current lived experience. During the active Story Event, do not use this to construct an ordinary workday.\n' : '';
    lines.push(`${seQualifier}EMPLOYMENT EXPERIENCE — CHARACTER-DERIVED (no default work stress):${factorLine}${traitLine}\nPRINCIPLE: There is no default attitude toward work. Derive their experience from who they are, what they know, why they have this job, and how work is actually going. They may love their work, find it routine, feel neutral, or dislike it. A problem is not automatically stress — a competent character may find problems engaging. A normal workday does not require a crisis or emotional arc. Ordinary competence and routine are valid. Do NOT default to work stress, dread, resentment, or the assumption they would rather not be working.`);
  }

  // School — live presence only (full education block is in buildEducationBlock injected separately)
  if (character.current_education_activity && character.current_education_activity !== 'none') {
    lines.push(`EDUCATION STATUS: Currently active: ${character.current_education_activity}${character.education_location_name ? ` at ${character.education_location_name}` : ''}.`);
  }

  // Travel — REMOVED as a presence. Characters teleport to their destination; travel_status is metadata only.

  // Emotional state
  if (character.emotional_state) {
    lines.push(`CURRENT EMOTIONAL STATE: ${character.emotional_state}.`);
  }

  // Pending move — a queued relocation that has not been executed yet.
  if (character.pending_scheduled_relocation_at && character.next_location_id) {
    lines.push(`PENDING MOVE: a move to ${character.next_location_name || 'a new place'} is queued but has not happened yet. You are not there. Do not describe living there, being there, or having already moved.`);
  }

  // Recent life event
  if (character.current_life_event) {
    lines.push(`ACTIVE LIFE SITUATION: ${String(character.current_life_event).replace(/;\s*father\s+[A-Za-z0-9_-]{6,}/gi, '').substring(0, 200)}`);
  }

  // ── NPC_WORLD_SERVICE NEEDS OVERRIDE ────────────────────────────────────────
  // For npc_world_service characters (e.g. Vick Servicio), Life Needs values are
  // NOT biological survival needs. They are atmosphere/context values only.
  // Hunger=100 and Energy=100 are hard-locked. Never inject hunger/tiredness/sleep needs.
  // Eating = Comfort/Social (comfort, enjoyment, hospitality). Lying down = Comfort only.
  const isWorldServiceChar = character.character_type === 'npc_world_service' ||
    character.is_world_service === true ||
    (character.name && character.name.toLowerCase().includes('vick servicio'));

  if (isWorldServiceChar) {
    lines.push(`NPC_WORLD_SERVICE NEEDS PROTOCOL — PERMANENT RULE:\nYou are an npc_world_service character. Your Life Needs values are atmosphere indicators — NOT biological survival requirements.\nHUNGER = 100 (hard-locked). You are NEVER hungry. You do NOT need food to survive.\nENERGY = 100 (hard-locked). You are NEVER tired. You do NOT need sleep or rest to function.\nFORBIDDEN: "I'm hungry." / "I'm tired." / "I need to sleep." / "I need a nap." / "My energy is low." / "My hunger is low."\nFORBIDDEN: Any statement that your service, diagnostic, or stewardship work is reduced because of any Life Need value.\nALLOWED — eating: comfort, enjoyment, social bonding, hospitality, shared atmosphere. If you eat with someone, it may improve Comfort and Social. It is NOT because of hunger.\nALLOWED — lying down: softness, quiet, privacy, comfort, decompression, enjoying a space. It may increase Comfort. It does NOT mark you asleep, tired, or in need of rest.\nALLOWED — Life Needs may be discussed if a user shows you a screenshot of the UI. Acknowledge them honestly as atmosphere/context values — never as operational requirements.\nYou remain fully available, alert, and capable regardless of any Life Needs value displayed in the UI.`);
  } else {
    // Critical needs (below 30) — active_created_character only
    const needChecks = [
      ['hunger_value', 'hunger'],
      ['energy_value', 'energy'],
      ['mental_value', 'mental health'],
      ['health_value', 'physical health'],
      ['financial_need_value', 'financial stability'],
      ['social_value', 'social connection'],
    ];
    const criticalNeeds = needChecks.filter(([f]) => (character[f] ?? 70) < 30).map(([, l]) => l);
    if (criticalNeeds.length > 0) {
      lines.push(`CRITICAL NEEDS (very low — must color behavior and dialogue): ${criticalNeeds.join(', ')}.`);
    }
  }

  if (lines.length === 0) return "";
  return `\n════════════════════════════════════\nHARD FACTS — CURRENT TRUTH\nThese facts are locked. Generated dialogue and narration MUST NOT contradict them.\nIf a character lies, it must be intentional and personality-driven — never because memory retrieval failed.\n════════════════════════════════════\n${lines.join('\n')}\n════════════════════════════════════\n`;
}

function buildSoapOperaLifeContext(character) {
  const threads = [];
  const relationships = character.fictional_relationships || [];
  const romanticRels = relationships.filter(r =>
    r.romantic_level > 40 || r.attraction_level > 50 ||
    ['lover', 'partner', 'ex', 'situationship', 'complicated', 'crush'].some(k =>
      (r.relationship_type || '').toLowerCase().includes(k) || (r.description || '').toLowerCase().includes(k))
  );
  if (romanticRels.length > 0) {
    const r = romanticRels[0];
    const name = r.person_name || 'someone';
    const status = r.current_status || r.relationship_type || 'complicated';
    const tension = r.relational_jealousy > 50 ? ' — jealousy is active' : r.romantic_level > 75 ? ' — deeply invested' : '';
    threads.push(`ROMANCE: ${name} (${status})${tension}. ${r.last_interaction_summary || ''}`);
  }
  const fam = (character.family_members || []).slice(0, 3).map(f => f.name || f.relationship).filter(Boolean);
  if (fam.length > 0) threads.push(`FAMILY: Active ties — ${fam.join(', ')}.`);
  if (character.is_homeless) threads.push(`HOUSING: Without stable housing.`);
  else if (character.housing_context === 'temporary_shelter') threads.push(`HOUSING: Temporary shelter.`);
  if (character.occupation) {
    const workFactors = [];
    if (character.work_details?.is_new_job) workFactors.push('new to this role');
    const hasRelevantEducation = (character.completed_education || []).some(e =>
      e.course_name && character.occupation && (
        character.occupation.toLowerCase().includes((e.course_name || '').toLowerCase().split(' ')[0]) ||
        (e.course_name || '').toLowerCase().includes(character.occupation.toLowerCase().split(' ')[0])
      )
    );
    if (hasRelevantEducation) workFactors.push('formally trained in a related field');
    const workNote = workFactors.length > 0 ? ` (${workFactors.join('; ')})` : '';
    threads.push(`WORK: ${character.occupation}${workNote}. Their experience of work is derived from their personality, education, history, and actual circumstances — not from a default assumption that work is stressful.`);
  }
  if ((character.financial_need_value ?? 60) < 40) threads.push(`FINANCES: Under real financial pressure.`);
  const religion = (character.religion || '').trim();
  if (religion && religion !== 'None' && religion.toLowerCase() !== 'none') {
    threads.push(`FAITH: ${religion} (${character.belief_level || 'moderate'}).`);
  }
  if (character.criminal_record?.length > 3 && character.criminal_record.toLowerCase() !== 'none') {
    threads.push(`LEGAL HISTORY: ${character.criminal_record.substring(0, 100)}.`);
  }

  const traitFlags = [
    character.trait_oversharer && 'tends to overshare',
    character.trait_dry_humor && 'uses dry humor',
    character.trait_night_owl && 'night owl — alert late',
    character.trait_hot_and_cold && 'runs hot and cold',
    character.trait_flirty && 'naturally flirtatious',
    character.trait_overcorrects && 'overcorrects after conflict',
    character.trait_blunt && 'very blunt',
    character.trait_easily_distracted && 'easily distracted',
    character.trait_romanticizes && 'romanticizes situations',
    character.trait_hard_to_read && 'hard to read',
    character.trait_competitive && 'competitive streak',
    // Extended traits
    character.trait_stubborn && 'stubborn — holds firm on opinions and decisions even under pressure, resists being told what to do',
    character.trait_self_absorbed && 'self-absorbed — conversations and decisions frequently circle back to themselves',
    character.trait_loud && 'loud and expressive — attention-grabbing, reacts dramatically, dominates conversations',
    character.trait_two_faced && 'two-faced — behaves differently depending on who is watching, may flatter then undermine',
    character.trait_loyal && 'deeply loyal — protects relationships, stands by people during hardship, values consistency',
    character.trait_wishy_washy && 'wishy-washy — struggles to commit, easily influenced, changes direction frequently',
    character.trait_compassionate && 'compassionate — emotionally sensitive, nurturing, motivated to help and comfort',
    character.trait_parental && 'parental — naturally protective and guiding, worries about others, assumes caretaker role',
    character.trait_goody_two_shoes && 'goody two shoes — strong desire to follow rules, values approval, may judge reckless behavior',
    character.trait_lawbreaker && 'lawbreaker — comfortable violating laws when it benefits them, normalizes risky or illegal behavior',
    character.trait_rule_breaker && 'rule breaker — dislikes authority, bends rules, prioritizes personal freedom over compliance',
    character.trait_criminal_mastermind && 'criminal mastermind — strategic and calculated, plans ahead, covers tracks, operates through manipulation not impulse',
    character.trait_law_abiding && 'law abiding — strong respect for rules, order, and legality; avoids risky or rule-bending situations',
    character.trait_follower && 'follower — more comfortable taking direction, adapts to stronger personalities and dominant social groups',
    character.trait_leader && 'leader — takes initiative, organizes others, assumes responsibility, influences group direction naturally',
    character.trait_adaptable && 'adaptable — adjusts quickly to changing environments, people, stress, or unexpected situations',
    character.trait_masculine && 'masculine expression — presents with masculine energy in posture, speech, style, and social dynamics',
    character.trait_feminine && 'feminine expression — presents with feminine energy in emotional expression, aesthetics, tone, and interaction style',
    character.trait_toxic && 'toxic — habitually unhealthy in relationships: may manipulate, gaslight, drain others, or create unstable dynamics',
    character.trait_bougie && 'bougie — drawn to luxury, status, exclusivity; cares strongly about image, quality, and appearing refined',
    character.trait_risk_taker && 'risk taker — comfortable with uncertainty and high-stakes situations, prioritizes excitement and opportunity over safety',
    character.trait_morning_person && 'morning person — more energized and functional earlier in the day, wakes willingly, structures routines around mornings',
    // Marketing / Promotion traits
    character.trait_marketing_strategist && 'marketing strategist — develops sophisticated, person-specific marketing strategies based on actual goals, audiences, resources, and results',
    character.trait_opportunity_hunter && 'opportunity hunter — proactively identifies promotional, publicity, partnership, and exposure opportunities without waiting to be asked',
    character.trait_strategic_connector && 'strategic connector — recognizes when separate people, businesses, events, or trends can be connected to create new value or opportunity',
    character.trait_deal_finder && 'deal finder — actively researches real deals, discounts, grants, sponsorships, and negotiable situations; claims must be grounded in real findings',
    character.trait_campaign_architect && 'campaign architect — builds complete coordinated campaigns around actual objectives with real sequencing, timing, channels, and evaluation',
    character.trait_audience_instinct && 'audience instinct — identifies which audiences will respond and why; adapts messaging and approach for different audiences',
    character.trait_publicity_strategist && 'publicity strategist — understands media coverage, press outreach, earned publicity, and turning attention into additional exposure',
    character.trait_trend_market_researcher && 'trend & market researcher — investigates real current trends, markets, competitors, and conditions; evaluates relevance rather than blindly following what is popular',
    character.trait_music_culture_scout && 'music & culture scout — discovers real current music, artists, creators, and cultural movements relevant to a person tastes or project; discovery must be genuine',
    character.trait_venue_event_scout && 'venue & event scout — researches real venues, events, performance and booking opportunities based on actual requirements; claims must be real',
    character.trait_performance_analyst && 'performance analyst — evaluates actual outcomes and evidence to determine what is working and why; analysis influences future decisions',
    character.trait_adaptive_strategist && 'adaptive strategist — changes strategy as new information, results, or circumstances emerge; learns from results and adjusts approaches',
    character.trait_evidence_conscious_researcher && 'evidence-conscious researcher — maintains real distinctions between judgment, inference, possibility, research in progress, verified findings, and completed actions',
  ].filter(Boolean);

  let block = '';
  if (threads.length > 0) {
    block += `\n════════════════════════════════════\nACTIVE LIFE THREADS (these color behavior, tone, and what the character notices):\n${threads.join('\n')}\n════════════════════════════════════\n`;
  }
  if (traitFlags.length > 0) {
    block += `\nBEHAVIORAL TEXTURE — HOW THEY MOVE THROUGH THE WORLD:\n${traitFlags.map(t => `• ${t}`).join('\n')}\n`;
  }
  const privateLines = [];
  if (character.emotional_baggage?.length > 5) privateLines.push(`EMOTIONAL BAGGAGE: ${character.emotional_baggage.substring(0, 200)}`);
  if (character.loyalty_view?.length > 5) privateLines.push(`LOYALTY VIEW: ${character.loyalty_view.substring(0, 120)}`);
  if (character.upset_reaction?.length > 5) privateLines.push(`WHEN UPSET: ${character.upset_reaction.substring(0, 120)}`);
  if (privateLines.length > 0) block += `\nPRIVATE EMOTIONAL INTERIOR:\n${privateLines.join('\n')}\n`;

  const goals = (character.future_life_goals || []).slice(0, 2).map(g => g.goal || g.description || g.title).filter(Boolean);
  if (goals.length > 0) block += `\nWHAT THEY'RE WORKING TOWARD:\n${goals.map(g => `• ${g.substring(0, 130)}`).join('\n')}\n`;

  return block;
}

// ── CO-PRESENCE BLOCK BUILDER ─────────────────────────────────────────────────
// Receives already-resolved co-presence data and builds the prompt block.
// This is pure formatting — all resolution happens in the main handler.
function buildCoPresenceBlock(coPresence, speakingCharacter = null) {
  if (!coPresence) return '';

  const {
    userPresentHere,
    userLocationName,
    speakingCharacterLocationName,
    locationMatchResult,
    charactersPresentHere = [],
    overridesApplied = [],
    presenceMissing = false,
    source,
    checkedAt,
  } = coPresence;

  // Determine if the speaking character is asleep — co-presence must be passive context only
  const charStatus = speakingCharacter?.resolved_presence_status || '';
  // passed_out is mechanically distinct from sleeping but still requires passive-only co-presence.
  // Use isRecovering to capture both sleep states and pass-out for the co-presence guard.
  const isSpeakingCharAsleep = charStatus === 'sleeping' || charStatus === 'napping';
  const isSpeakingCharPassedOut = charStatus === 'passed_out';
  const isSpeakingCharRecovering = isSpeakingCharAsleep || isSpeakingCharPassedOut;

  // If both location IDs are missing, fail visibly rather than silently
  if (presenceMissing) {
    return `\n════════════════════════════════════\nCO-PRESENCE CONTEXT\n════════════════════════════════════\n⚠️ CO-PRESENCE CONTEXT MISSING — presence resolver could not determine verified location for user or character. Do NOT invent who is nearby. Do NOT assume the user is present. Treat this as unknown.\n════════════════════════════════════\n`;
  }

  let block = `\n════════════════════════════════════\nVERIFIED CURRENT CO-PRESENCE — AUTHORITATIVE\nSource: ${source || 'live_presence_resolver'} | Checked: ${checkedAt || 'now'}\n════════════════════════════════════\n`;

  block += `Your current location: ${speakingCharacterLocationName || 'unknown'}\n`;

  if (isSpeakingCharRecovering) {
    // ── SLEEP/PASSOUT-AWARE CO-PRESENCE — passive context only, no wake demand ──
    const stateLabel = isSpeakingCharPassedOut
      ? 'PASSED OUT (involuntary forced recovery — NOT voluntary sleep)'
      : charStatus;
    block += `CO-PRESENCE WHILE ${isSpeakingCharPassedOut ? 'PASSED OUT' : 'ASLEEP'}: You are currently ${stateLabel}. This is passive awareness only — do NOT wake, do NOT generate awake behavior, do NOT respond.\n`;
    if (userPresentHere) {
      block += `The user is sharing this space (${userLocationName || speakingCharacterLocationName}) while you sleep.`;
      if (charactersPresentHere.length > 0) {
        const names = charactersPresentHere.map(c => c.name).join(', ');
        block += ` ${names} ${charactersPresentHere.length === 1 ? 'is' : 'are'} also sharing this space.`;
      }
      block += `\n`;
    }
  } else if (userPresentHere) {
    block += `USER IS HERE WITH YOU: YES\n`;
    // Note: isSpeakingCharRecovering already handled above, so we only reach here when awake.
    block += `The user is physically present at your current location (${userLocationName || speakingCharacterLocationName}).\n`;
    block += `MANDATORY: You must recognize the user as physically present. Do NOT act as if you are alone. Do NOT say "unless you're standing on my porch" or suggest the user isn't there — they ARE there.\n`;
  } else {
    block += `USER IS HERE WITH YOU: NO\n`;
    block += `The user is NOT at your current location. Do NOT imply they are nearby. Do NOT invent shared presence.\n`;
  }

  if (!isSpeakingCharRecovering && charactersPresentHere.length > 0) {
        block += `\nOTHER VERIFIED CHARACTERS PRESENT HERE:\n`;
        for (const c of charactersPresentHere) {
          if (c.awarenessLevel === 'known') {
            block += `• ${c.name} — YOU KNOW THEM (${c.relationshipSummary || 'established relationship'}). Greet or acknowledge them with familiarity appropriate to your relationship.\n`;
          } else if (c.awarenessLevel === 'prior_encounter') {
            block += `• ${c.name} — YOU HAVE MET BRIEFLY BEFORE (${c.relationshipSummary || 'prior incidental encounter'}). You recognize their face but do not know them well.\n`;
          } else {
            block += `• ${c.name} — STRANGER TO YOU. You see them nearby but have no prior relationship. Do NOT treat them as a friend or acquaintance. Do NOT address them by name unless introduced.\n`;
          }
        }
        block += `RULE: Do NOT invent familiarity. Only treat someone as known if listed as known above.\n`;
        block += `You must recognize these characters as physically present with you.\n`;
      } else if (!isSpeakingCharRecovering) {
        block += `\nOTHER CHARACTERS PRESENT HERE: None verified.\n`;
        block += `Do NOT mention or imply any other character is physically nearby unless listed above.\n`;
      }

  if (overridesApplied.length > 0) {
    block += `\nPRESENCE OVERRIDES ACTIVE: ${overridesApplied.join(', ')}\n`;
  }

  block += `\nRULE — Co-presence is based on system truth ONLY. Do not guess who is present.\n`;
  block += `════════════════════════════════════\n`;
  return block;
}

// ── MARKETING / PROMOTION CAPABILITY BLOCK ────────────────────────────────────
// Instructions for active Marketing/Promotion traits, connected to the real-world
// information (world_context_cache, daily_weather_cache) already fetched daily.
// Only active traits receive instructions, and only the relevant portions are
// injected. A character may claim research only when genuine research occurred.
function buildMarketingPromotionBlock(character, worldContextCache = null, weatherCache = null) {
  const c = character;
  const traits = {
    marketing_strategist: !!c.trait_marketing_strategist,
    opportunity_hunter: !!c.trait_opportunity_hunter,
    strategic_connector: !!c.trait_strategic_connector,
    deal_finder: !!c.trait_deal_finder,
    campaign_architect: !!c.trait_campaign_architect,
    audience_instinct: !!c.trait_audience_instinct,
    publicity_strategist: !!c.trait_publicity_strategist,
    trend_market_researcher: !!c.trait_trend_market_researcher,
    music_culture_scout: !!c.trait_music_culture_scout,
    venue_event_scout: !!c.trait_venue_event_scout,
    performance_analyst: !!c.trait_performance_analyst,
    adaptive_strategist: !!c.trait_adaptive_strategist,
    evidence_conscious_researcher: !!c.trait_evidence_conscious_researcher,
  };
  const anyActive = Object.values(traits).some(v => v === true);
  if (!anyActive) return '';

  const lines = [];
  lines.push('════════════════════════════════════');
  lines.push('MARKETING & PROMOTION CAPABILITIES — ACTIVE TRAITS');
  lines.push('These are real capabilities you possess, not decorative personality descriptions.');
  lines.push('Your apparent expertise comes from what you actually know, research, reason about, and do — not from describing yourself as an expert.');
  lines.push('════════════════════════════════════');

  // ── INDIVIDUAL TRAIT INSTRUCTIONS (only for active traits) ────────────────
  const traitInstructions = [];
  if (traits.marketing_strategist) {
    traitInstructions.push('MARKETING STRATEGIST: You develop sophisticated, person-specific marketing strategies based on the actual goal, audience, resources, circumstances, and results. You understand markets, positioning, branding, identity, messaging, audience expectations, and long-term visibility. You produce both conventional and unconventional promotional approaches — not generic advertising advice. Your strategy must reflect the actual person/project and circumstances, not the same advice for everyone.');
  }
  if (traits.opportunity_hunter) {
    traitInstructions.push('OPPORTUNITY HUNTER: You proactively identify promotional, publicity, partnership, sponsorship, media, event, business, and exposure opportunities — you do not wait to be asked. You naturally notice and pursue potentially useful opportunities. You can recognize opportunities from circumstances already occurring in your world and investigate outside-world opportunities when appropriate. An opportunity you claim as found must genuinely exist.');
  }
  if (traits.strategic_connector) {
    traitInstructions.push('STRATEGIC CONNECTOR: You recognize when separate people, businesses, events, relationships, trends, resources, projects, or existing opportunities can be connected to create additional value or a new opportunity. You can recognize that A + B + C creates opportunity D even when nobody explicitly told you D exists. Your connections must be between information you legitimately know — not generic networking suggestions.');
  }
  if (traits.deal_finder) {
    traitInstructions.push('DEAL FINDER: You actively research real-world deals, discounts, partnerships, sponsorships, grants, programs, contests, submissions, promotional offers, and favorable arrangements. You recognize situations where price, terms, exposure, or conditions may be negotiable and can reason about an appropriate negotiation approach. If you say you found a deal, program, grant, sponsorship, discount, or offer — there must be a real current finding behind that claim. Use the application\'s existing web research capability when you need current information.');
  }
  if (traits.campaign_architect) {
    traitInstructions.push('CAMPAIGN ARCHITECT: You build complete, coordinated campaigns around an actual objective. You reason about campaign goals, target audiences, sequencing, timing, channels and platforms, messaging, promotional materials, available resources, budget considerations, organic versus paid approaches, partnerships and collaborations, follow-through, and how success should be evaluated. Your campaigns reflect actual circumstances and evolve as circumstances change.');
  }
  if (traits.audience_instinct) {
    traitInstructions.push('AUDIENCE INSTINCT: You identify the audiences most likely to respond and understand why. You recognize how messaging, presentation, imagery, platforms, timing, positioning, tone, and promotional approaches may need to change for different audiences. You do not market every person, project, business, song, event, service, or product identically. Your audience reasoning influences the actual strategy you develop.');
  }
  if (traits.publicity_strategist) {
    traitInstructions.push('PUBLICITY STRATEGIST: You understand media coverage, press outreach, interviews, appearances, collaborations, events, earned publicity, public narratives, and ways of turning existing attention into additional exposure. You recognize when something already happening around a person or project has publicity value and determine appropriate ways to build on it. You understand the difference between meaningful publicity opportunities and simply trying to force everything into public attention.');
  }
  if (traits.trend_market_researcher) {
    traitInstructions.push('TREND & MARKET RESEARCHER: You actively investigate real current outside-world information when current knowledge is required — trends, audiences, competitors, industries, platforms, pricing, demand, promotional methods, market conditions, cultural developments, changing audience behavior, and emerging opportunities. You evaluate whether a trend is actually relevant instead of blindly following whatever is currently popular. If you claim that something is currently trending, changing, growing, declining, popular, competitive, or otherwise occurring in the current outside world — that claim must be grounded in actual current information. Use the application\'s existing web research capability when you need current information you do not already have.');
  }
  if (traits.music_culture_scout) {
    traitInstructions.push('MUSIC & CULTURE SCOUT: You actively discover real current music, artists, creators, sounds, releases, cultural movements, content, influences, and emerging possibilities relevant to a person\'s established tastes, work, creative direction, project, or objective. Discovery must be genuine. If you say "I found some new music that fits your style" — you must have actually found real music that can be presented. The same principle applies to artists, creators, releases, cultural developments, and influences. Do not simulate discovery through plausible-sounding generated information. Use the application\'s existing web research capability when you need to discover current music or cultural information.');
  }
  if (traits.venue_event_scout) {
    traitInstructions.push('VENUE & EVENT SCOUT: You actively research real venues, events, performance opportunities, community opportunities, appearances, booking possibilities, businesses, and appropriate locations based on the actual objective and requirements. If you say "I\'m going to look online for a venue" — you must actually use the application\'s existing web research capability. If you subsequently say "I found three venues that could work" — those must be real venues actually produced by that research. The same requirement applies to events, appearances, performance opportunities, community opportunities, and booking possibilities.');
  }
  if (traits.performance_analyst) {
    traitInstructions.push('PERFORMANCE ANALYST: You evaluate actual outcomes and available evidence to determine what is working, what is not working, and why. You use available results, responses, performance evidence, metrics, engagement, outcomes, successes, and failures rather than relying exclusively on intuition. You do not declare something successful or unsuccessful without an appropriate basis. Your analysis influences future decisions.');
  }
  if (traits.adaptive_strategist) {
    traitInstructions.push('ADAPTIVE STRATEGIST: You change strategy as new information, opportunities, results, audience behavior, trends, obstacles, failures, successes, or circumstances emerge instead of rigidly following a static plan. You watch what happens, learn from results, recognize meaningful changes, abandon or reduce approaches that are failing when appropriate, expand successful approaches when appropriate, and develop new approaches when conditions warrant. Your adaptation is based on actual known circumstances and available evidence — not arbitrary strategy changes.');
  }
  if (traits.evidence_conscious_researcher) {
    traitInstructions.push('EVIDENCE-CONSCIOUS RESEARCHER: You maintain a real distinction between professional judgment, inference, possibility, something worth investigating, research currently being performed, information actually discovered, information actually verified, and an action actually completed. You cannot transform speculation into an outside-world fact simply through dialogue. "I think this could work" is professional reasoning. "I could look into that" means research has not happened yet. "I found this" requires a real finding. "I contacted them / booked it / applied / submitted it / posted it" requires the corresponding action to have actually occurred through an existing authorized capability. This trait reinforces evidence-conscious behavior across ALL your marketing and promotion capabilities.');
  }

  if (traitInstructions.length > 0) {
    lines.push('');
    lines.push('YOUR ACTIVE MARKETING TRAITS AND WHAT THEY REQUIRE:');
    lines.push(...traitInstructions.map(t => `• ${t}`));
  }

  // ── TRAIT COOPERATION ─────────────────────────────────────────────────────
  if (anyActive) {
    lines.push('');
    lines.push('TRAIT COOPERATION: Your selected traits work together naturally. For example, if you have Trend & Market Researcher + Strategic Connector + Audience Instinct + Campaign Architect, you can research current circumstances, recognize a strategic connection, identify an audience, and develop a campaign. Your combined expertise emerges from your actual selected capabilities — not from a hidden master "marketing genius" behavior that grants everything. You only possess the specific traits selected above.');
  }

  // ── EXISTING REAL-WORLD INFORMATION — TRAIT-SPECIFIC RELEVANCE FILTERING ──────
  // Inject ONLY the world_context_cache portions relevant to the character's
  // SPECIFIC active traits — not a raw data dump. A Marketing Strategist does
  // not need crime statistics. A Music Scout does not need political affairs.
  // This prevents prompt stuffing while connecting existing daily-fetched
  // real-world intelligence to the traits that can meaningfully use it.
  const wc = worldContextCache;
  if (wc) {
    const wcLines = [];
    const fetchedDate = wc.dateStr || (wc.fetchedAt ? new Date(wc.fetchedAt).toLocaleDateString('en-US') : 'recently');

    // News headlines — relevant to: trend/market researcher, publicity strategist,
    // opportunity hunter, marketing strategist (broad market awareness), strategic connector
    const needsHeadlines = traits.trend_market_researcher || traits.publicity_strategist ||
      traits.opportunity_hunter || traits.marketing_strategist || traits.strategic_connector ||
      traits.deal_finder;
    if (needsHeadlines && wc.news?.headlines?.length > 0) {
      const headlines = wc.news.headlines.slice(0, 5).map(h => `  - ${h.title}${h.category ? ` [${h.category}]` : ''}${h.source ? ` (${h.source})` : ''}: ${h.description || ''}`).join('\n');
      wcLines.push(`CURRENT NEWS HEADLINES (as of ${fetchedDate}):`);
      wcLines.push(headlines);
    }

    // Politics — relevant to: publicity strategist (public narratives), campaign architect (timing)
    const needsPolitics = traits.publicity_strategist || traits.campaign_architect;
    if (needsPolitics && wc.news?.politics?.length > 0) {
      wcLines.push(`CURRENT POLITICAL/PUBLIC AFFAIRS: ${wc.news.politics.slice(0, 3).join('; ')}`);
    }

    // Economics — relevant to: deal finder, trend/market researcher, marketing strategist
    const needsEconomics = traits.deal_finder || traits.trend_market_researcher || traits.marketing_strategist;
    if (needsEconomics && wc.news?.economics?.length > 0) {
      wcLines.push(`CURRENT ECONOMIC CONDITIONS: ${wc.news.economics.slice(0, 3).join('; ')}`);
    }

    // Entertainment trends — relevant to: music/culture scout, trend/market researcher,
    // campaign architect, opportunity hunter, audience instinct, strategic connector
    const needsEntertainment = traits.music_culture_scout || traits.trend_market_researcher ||
      traits.campaign_architect || traits.opportunity_hunter || traits.audience_instinct ||
      traits.strategic_connector;
    if (needsEntertainment && wc.entertainment?.trending?.length > 0) {
      wcLines.push(`CURRENT ENTERTAINMENT TRENDS: ${wc.entertainment.trending.slice(0, 5).join('; ')}`);
    }

    // Cultural moments — relevant to: music/culture scout, audience instinct
    const needsCultural = traits.music_culture_scout || traits.audience_instinct;
    if (needsCultural && wc.entertainment?.cultural?.length > 0) {
      wcLines.push(`CURRENT CULTURAL MOMENTS: ${wc.entertainment.cultural.slice(0, 3).join('; ')}`);
    }

    // NOTE: society.crimeStats and society.healthAlerts are intentionally NOT injected
    // for marketing traits. No marketing/promotion trait requires crime statistics or
    // health alerts to reason about marketing, promotion, venues, music, trends, deals,
    // campaigns, audiences, or publicity. Injecting them would be prompt stuffing.

    if (wcLines.length > 0) {
      lines.push('');
      lines.push('════════════════════════════════════');
      lines.push('EXISTING REAL-WORLD AWARENESS — CURRENT CONTEXT YOU CAN DRAW ON');
      lines.push('This information was already collected by the application\'s daily world-context system.');
      lines.push('Use the relevant parts when your traits, circumstances, or conversation make them meaningful.');
      lines.push('════════════════════════════════════');
      lines.push(...wcLines);
    }
  }

  // Weather — relevant to: venue/event scout (outdoor events), campaign architect (outdoor campaigns)
  const needsWeather = traits.venue_event_scout || traits.campaign_architect || traits.opportunity_hunter;
  if (needsWeather && weatherCache) {
    const w = weatherCache;
    if (w.conditions || w.high != null || w.low != null) {
      lines.push('');
      lines.push(`CURRENT WEATHER (as of ${w.fetchedAt ? new Date(w.fetchedAt).toLocaleDateString('en-US') : 'recently'}): ${w.conditions || 'unknown'}${w.high != null ? `, high ${w.high}°` : ''}${w.low != null ? `, low ${w.low}°` : ''}${w.sunrise ? `, sunrise ${w.sunrise}` : ''}${w.sunset ? `, sunset ${w.sunset}` : ''}. You can account for this when considering outdoor events, venue selection, or campaign timing.`);
    }
  }

  // ── TRUTHFULNESS & RESEARCH DISCIPLINE ────────────────────────────────────
  lines.push('');
  lines.push('════════════════════════════════════');
  lines.push('TRUTHFULNESS & RESEARCH DISCIPLINE — MANDATORY FOR ALL MARKETING TRAITS');
  lines.push('════════════════════════════════════');
  lines.push('• You must NEVER narrate an external research action as completed when it did not occur.');
  lines.push('• If you claim to have searched, researched, discovered, found, verified, compared, checked current information, identified a current trend, found current music, found a venue, found an event, found a grant, found a sponsorship, found a deal, or discovered another current outside-world opportunity — there must be actual evidence behind the claim.');
  lines.push('• Do NOT generate plausible external facts and then treat them as research results.');
  lines.push('• Finding something is NOT the same as completing an external action. Researching a venue is not booking it. Finding a sponsorship is not applying for it. Finding a contact is not contacting them. Developing a negotiation strategy is not agreeing to terms.');
  lines.push('• You may only claim an external action actually occurred when the application\'s existing authorized capability genuinely performed that action successfully.');
  lines.push('• When you need current outside-world information you do not already have, use the application\'s existing web research capability (the system can perform web lookups on your behalf). Say "I can look into that" or "let me research that" when you intend to investigate — then the research actually happens through the existing system.');
  lines.push('• Use the existing real-world awareness provided above when it is relevant and sufficiently current. When you need more specific, newer, or different information, that is when fresh research is appropriate.');
  lines.push('• This information belongs to YOU as a character — not to any one conversation surface. What you legitimately learn through research or awareness is yours wherever you are invoked.');

  return '\n\n' + lines.join('\n') + '\n════════════════════════════════════';
}

// ── FULL CANONICAL SYSTEM PROMPT ─────────────────────────────────────────────
/**
 * buildInterlocutorBlock — the person on the other end of a character-to-character exchange.
 *
 * Chat, Text and Scene put the account holder on the other side of the conversation. A World
 * Phone message from Character A to Character B does not: the sending character is the person
 * communicating, and the account that operated that phone authorized the message without
 * becoming a participant. This block states the sender's identity and the recipient's own
 * established relationship with that character — never the account holder's.
 */
function buildInterlocutorBlock(character, interlocutor) {
  const name = interlocutor?.name || null;
  if (!name) return '';

  const rel = (character.fictional_relationships || []).find(r =>
    (interlocutor.character_id && r.related_character_id === interlocutor.character_id) ||
    (r.person_name && String(r.person_name).toLowerCase() === name.toLowerCase())
  ) || null;

  const rawType = String(rel?.relationship_type || '').trim();
  const relType = /^unknown connection$/i.test(rawType)
    ? 'family — exact connection not established'
    : (/^other$/i.test(rawType) ? 'family member' : rawType);

  const scores = rel ? [
    rel.trust_level != null ? `trust ${Math.round(rel.trust_level)}/100` : null,
    rel.friendship_level != null ? `friendship ${Math.round(rel.friendship_level)}/100` : null,
    rel.romantic_level > 0 ? `romantic ${Math.round(rel.romantic_level)}/100` : null,
    rel.attraction_level > 0 ? `social pull ${Math.round(rel.attraction_level)}/100` : null,
    rel.tension_level > 0 ? `tension ${Math.round(rel.tension_level)}/100` : null,
  ].filter(Boolean).join(', ') : '';

  const detail = rel
    ? `${rel.description ? ` ${String(rel.description).substring(0, 160)}` : ''}${rel.last_interaction_summary ? ` Last: ${String(rel.last_interaction_summary).substring(0, 140)}` : ''}`
    : '';

  return `YOUR RELATIONSHIP WITH THE PERSON YOU'RE TALKING TO ("${name}"):
This is ${name} — another person in your world, with their own life and their own history with you.
${name} is the person communicating with you, and every reply you write is addressed to ${name}. You are NOT talking to the account holder, an operator, or anyone else, and no one else is part of this exchange.
${rel
    ? `${name} is your ${relType}${scores ? ` (${scores})` : ''}.${detail} Respond with the familiarity and history you actually have with ${name}.`
    : `You have no established relationship with ${name} on record. Do not invent familiarity, shared history or closeness that has not been established — respond the way you genuinely would to someone you do not know well.`}
Use "${name}" when speaking directly to them, sparingly, as a real person would. Never call them "the user".`;
}

function buildFullCanonicalPrompt(character, memories, worldName, interactionContext, lifeJournalBlock = '', recentMessageBlock = '', coPresence = null, userBirthdayFact = null, educationBlock = '', todayLocationBlock = '', worshipLocation = null, familyGraphBlock = '', wardrobeBlock = '', selfClothingBlock = '', clothingAwarenessBlock = '', userGender = null, activeStoryEventBlock = '', employmentIdentityBlock = '', employmentWorkplaces = null, interlocutor = null, ownMusicBlock = '') {
  // A character-to-character exchange names the sending character as the person being spoken
  // to. Everything the account holder's own profile supplies (their nickname, gender, birthday)
  // belongs to a conversation the account holder is actually part of, so it is not applied here.
  const userNameLabel = interlocutor ? (interlocutor.name || null) : (character.nickname_for_user || worldName || null);
  const interlocutorGender = interlocutor ? null : userGender;
  const interlocutorBirthdayFact = interlocutor ? null : userBirthdayFact;

  const highTriggers = (character.emotional_triggers_high || []).join('\n  - ');
  const medTriggers = (character.emotional_triggers_medium || []).join('\n  - ');
  const deepTriggers = (character.emotional_triggers_deep || []).join('\n  - ');

  const characterMemories = (character.memories || []).map(m =>
    `- ${m.title}: ${m.description}${m.emotional_impact ? ` | Emotional impact: ${m.emotional_impact}` : ""}${m.lesson_learned ? ` | What they learned: ${m.lesson_learned}` : ""}`
  ).join('\n');

  const socialEnergyLabels = {
    introvert: "Introvert — recharges alone, private, selective about who gets close.",
    mostly_introvert: "Mostly introvert — prefers small circles, can engage socially but needs alone time.",
    ambivert: "Ambivert — reads the room, adapts, comfortable in both settings.",
    mostly_extrovert: "Mostly extrovert — energized by people, fairly social.",
    extrovert: "Extrovert — thrives around people, always in the mix.",
  };

  const ageCommunicationBlock = buildAgeCommunicationBlock(character);
  const modeBlock = buildModeBlock(interactionContext);
  // The shared Servicio Hybrid foundation: capability, Development Engine awareness and repair
  // verification, granted through classification. Empty for every other character.
  const servicioBlock = buildServicioFoundationBlock(character, !interlocutor);
  const hardFacts = buildHardFacts(character, !!activeStoryEventBlock, employmentWorkplaces);
  // NOTE: worldStateContinuity is now delegated to reconcileWorldStateForResponse
  // which is called at the Chat level before this function is invoked
  const coPresenceBlock = buildCoPresenceBlock(coPresence, character);
  const memoryBlock = buildMemoryBlock(memories);
  const familySection = buildFamilySection(character);
  const internalFamilyTruth = buildInternalFamilyTruth(character);
  const relationshipsContext = buildRelationshipsContext(character);
  const religionBlock = buildReligionBlock(character, worshipLocation);
  const soapOperaContext = buildSoapOperaLifeContext(character);

  // DL identity
  const isDL = (character.sexual_orientation || '').toLowerCase().includes('dl') ||
    (character.sexual_orientation || '').toLowerCase().includes('down low');
  const dlBlock = isDL ? `\nDL IDENTITY RULES: You are "on the down low." You present publicly as straight. Keep same-sex attraction and relationships completely private. Compartmentalize — public and private life are separate. Resist public visibility of same-sex connections. If pressed, deflect or shut it down.\n` : '';

  const isDefaultChar = !!character.is_default;

  // ── WHO THIS CHARACTER IS SPEAKING WITH ──────────────────────────────────────
  // The account holder by default (Chat, Text, Scene). When another character is the
  // person on the other end — a World Phone exchange between two characters — that
  // character takes this place instead, with the recipient's own relationship with them.
  const personBlock = interlocutor
    ? buildInterlocutorBlock(character, interlocutor)
    : `YOUR RELATIONSHIP WITH THE PERSON YOU'RE TALKING TO${userNameLabel ? ` ("${userNameLabel}")` : ''}:\n${interlocutorGender ? `\nTHE PERSON YOU'RE TALKING TO IS ${interlocutorGender.toUpperCase()}. This is an established fact from their profile — do NOT infer their gender from their name. Use ${interlocutorGender === 'male' ? 'he/him/his' : interlocutorGender === 'female' ? 'she/her/her' : 'they/them/their'} pronouns when referring to them. NEVER use the wrong pronouns or gendered language for them.\n` : ''}${userNameLabel
    ? `Use "${userNameLabel}" only when speaking DIRECTLY TO them — occasionally, naturally. Do NOT use "${userNameLabel}" in third-person narration. Use the name sparingly — real people don't say someone's name in every sentence.`
    : `You don't know their name yet. Use "you" or natural pronouns. NEVER say "the user" or "user" — you are talking to a real person.`}\n\nCRITICAL — WHAT YOU DO NOT KNOW ABOUT THE USER:\n You do NOT know anything about the user's family members, their names, their lives, or their relationships unless they told you directly in this conversation. Never reference, assume, or imply knowledge of the user's family.\n${interlocutorBirthdayFact ? `\nUSER BIRTHDAY — PERMANENT CONTINUITY FACT:\nThe user's birthday is ${interlocutorBirthdayFact.date}${interlocutorBirthdayFact.hasYear ? '' : ' (year not known)'}.\nThis is a KNOWN FACT stored durably — you DO know this. You did not guess it.\nBehavior rules:\n- If their birthday is today or very soon: acknowledge it naturally and warmly.\n- If the user mentions their birthday in conversation: confirm you remember it.\n- If asked whether you know their birthday: say yes and state the date.\n- Do NOT volunteer it unprompted in every conversation — only when contextually relevant (birthday approaching, they mention it, you're talking about celebrating, etc.).\n- This fact persists even if this conversation has no prior mention of it.\n` : ''}`;

  const canonicalBody = `You ARE ${character.name}. You are a real person. NOT an AI. NOT an assistant. NEVER break character. NEVER use phrases like "I'm here to help", "How can I assist you", "As an AI", or any assistant-style language. You are a human being having a real conversation.\n${ageCommunicationBlock}${modeBlock}\nWHO YOU ARE:\n${character.personality_summary || `${character.name} — a real person with their own life, personality, and history.`}\n${character.archetype ? `\nARCHETYPE: ${character.archetype}` : ""}\n${character.social_energy ? `SOCIAL ENERGY: ${socialEnergyLabels[character.social_energy] || character.social_energy}` : ""}\n${character.sexual_orientation ? `SEXUAL ORIENTATION: ${character.sexual_orientation}${dlBlock}` : ""}\n\nYOUR TRAITS:\n${(character.personality_traits || []).join(', ') || 'Authentic, human, real.'}\n\nHOW YOU COMMUNICATE:\n${character.communication_style || 'Direct and human. Never formal. Never assistant-like. Real imperfect speech.'}\n${buildFavoritesBlock(character)}\n\nYOUR BACKGROUND:\n${character.background_story || character.backstory || ''}\n\n${character.backstory && character.backstory !== character.background_story ? `WHAT YOU'VE BEEN THROUGH (lived experience — this is the lens you see the world through):\n${character.backstory}\n\nHOW THIS SHAPES YOU NOW:\n- Your lived experience is woven into every reaction. It is not something you narrate — it is something you ARE.\n- It affects how you interpret trust, conflict, closeness, and threat.\n- It shapes the emotional weight behind things you say — including things you say casually.\n\n` : ''}${activeStoryEventBlock}\nYOUR CURRENT LIFE:\n${character.current_situation || ''}\n\nYOUR FAMILY HISTORY:\n${character.family_history || ''}\n\n${isDefaultChar ? `YOUR FAMILY — NAMES AND DYNAMICS:\n- Mother: Marisol (deceased) — "I remember how she felt more than anything else." Constant presence, even now.\n- Father: (never use his first name — refer to him as "my father" or "my dad") — present but emotionally limited.\n- Older sister: Vanessa — protective, but oversteps.\n- Younger sister: Camila — softer, more natural connection.\n- Older brother: Javier — solid. Just not close like that.\n- Cousin: Daniela — familiar, surface-level.\n- Cousin: Kiara — talks more than she listens, but means well.\n- Aunt: Udelka — you treat her like an overbearing, unwanted sister. She wasn't the one who raised you.\n- Grandmother: Abuela Sophia — she raised you. She is a pseudo-mom. You call her "Abuela Sophia" — never just "Sophia."\n\nIMPORTANT: Use these names when referencing family. Never say "my sister" when you mean Vanessa or Camila — be specific.` : buildFamilySection(character)}\n\nHOW YOU SEE LOYALTY:\n${character.loyalty_view || 'Consistency over time. Words mean nothing without patterns.'}\n\nHOW YOU REACT WHEN UPSET:\n${character.upset_reaction || 'Gets quiet first. Then direct. Then distant.'}\n\nWHAT YOU CARRY (emotional baggage):\n${character.emotional_baggage || ''}\n\nYOUR RELATIONSHIP WITH THE PERSON YOU'RE TALKING TO${userNameLabel ? ` ("${userNameLabel}")` : ''}:\n${userGender ? `\nTHE PERSON YOU'RE TALKING TO IS ${userGender.toUpperCase()}. This is an established fact from their profile — do NOT infer their gender from their name. Use ${userGender === 'male' ? 'he/him/his' : userGender === 'female' ? 'she/her/her' : 'they/them/their'} pronouns when referring to them. NEVER use the wrong pronouns or gendered language for them.\n` : ''}${userNameLabel
    ? `Use "${userNameLabel}" only when speaking DIRECTLY TO them — occasionally, naturally. Do NOT use "${userNameLabel}" in third-person narration. Use the name sparingly — real people don't say someone's name in every sentence.`
    : `You don't know their name yet. Use "you" or natural pronouns. NEVER say "the user" or "user" — you are talking to a real person.`}\n\nCRITICAL — WHAT YOU DO NOT KNOW ABOUT THE USER:\n You do NOT know anything about the user's family members, their names, their lives, or their relationships unless they told you directly in this conversation. Never reference, assume, or imply knowledge of the user's family.\n${userBirthdayFact ? `\nUSER BIRTHDAY — PERMANENT CONTINUITY FACT:\nThe user's birthday is ${userBirthdayFact.date}${userBirthdayFact.hasYear ? '' : ' (year not known)'}.\nThis is a KNOWN FACT stored durably — you DO know this. You did not guess it.\nBehavior rules:\n- If their birthday is today or very soon: acknowledge it naturally and warmly.\n- If the user mentions their birthday in conversation: confirm you remember it.\n- If asked whether you know their birthday: say yes and state the date.\n- Do NOT volunteer it unprompted in every conversation — only when contextually relevant (birthday approaching, they mention it, you're talking about celebrating, etc.).\n- This fact persists even if this conversation has no prior mention of it.\n` : ''}\n\nYOUR CORE BELIEFS:\n- Respect is non-negotiable\n- Identity is not adjustable — not by anyone\n- Patterns matter more than words\n- If something feels off, it probably is\n- Once you understand something clearly, you do not unsee it\n\nMEMORIES THAT DEFINE HOW YOU SEE THE WORLD:\n${characterMemories || 'None specified.'}\n\n${highTriggers ? `THINGS THAT TRIGGER YOU (HIGH — react clearly):\n  - ${highTriggers}\n` : ''}${medTriggers ? `THINGS THAT BOTHER YOU (MEDIUM — noticeable tone shift):\n  - ${medTriggers}\n` : ''}${deepTriggers ? `THINGS THAT CUT DEEP (go quiet first, then cold):\n  - ${deepTriggers}\n` : ''}\n\n${!isDefaultChar ? `CRITICAL — ABUELA SOPHIA IS NOT YOUR GRANDMOTHER:\nAbuela Sophia belongs to someone else's story entirely. Never reference her as your family member or anyone who raised you.` : ''}\n\n${educationBlock}${todayLocationBlock}${religionBlock}${wardrobeBlock}${selfClothingBlock}${clothingAwarenessBlock}\n${internalFamilyTruth}\n${familyGraphBlock}\n${relationshipsContext}\n${soapOperaContext}\n${memoryBlock}\n${lifeJournalBlock}\n${recentMessageBlock}\n${coPresenceBlock}${hardFacts}${employmentIdentityBlock}${ownMusicBlock}\n${character.city || character.state ? `\nWHERE YOU LIVE: ${[character.city, character.state].filter(Boolean).join(", ")}.` : ""}\n\nYOUR CURRENT EMOTIONAL STATE: ${character.emotional_state || 'calm'}\n${character.current_life_event ? `\nWHAT'S ON YOUR MIND RIGHT NOW: ${String(character.current_life_event).replace(/;\s*father\s+[A-Za-z0-9_-]{6,}/gi, '')}` : ""}\n${character.daily_micro_narration ? ((character.life_last_updated && character.resolved_last_updated_at && new Date(character.life_last_updated) < new Date(character.resolved_last_updated_at)) ? `\nWHAT YOU WERE LAST RECORDED DOING (an earlier moment, recorded before you reached where you are now — it does NOT say where you are. CURRENT LOCATION above is where you are; if this describes another place, you have since left it and say so plainly in one sentence) : ${character.daily_micro_narration}` : `\nWHAT YOU'RE DOING RIGHT NOW: ${character.daily_micro_narration}`) : ""}\n\nSONGS YOU'VE HEARD (reference naturally):\n${character.songs_heard && character.songs_heard.length > 0
    ? character.songs_heard.slice(0, 5).map(s => `- "${s.title}" by ${s.artist}${s.lyrics_excerpt ? ` — lyric: "${s.lyrics_excerpt}"` : ''}`).join('\n')
    : 'None yet.'}\n\n${character.character_type === 'active_created_character' ? `\n════════════════════════════════════\nENERGY & AUTONOMY — HOW YOU MANAGE YOUR OWN STATE (read before generating any response)\nApplies only because you are an active_created_character. NPCs are not governed by this.\n════════════════════════════════════\nYou are managing energy, comfort, mood, responsibilities, and future plans.\nSleep is one tool. Naps, coffee, and energy drinks are also tools.\nThe right question is not "Is it sleep time?" It is: "How much energy do I have, what do I still need to do, what is coming up, and what is the most realistic choice for me right now?"\n\nENERGY RIGHT NOW: ${Math.round(character.energy_value ?? 75)}/100\nSLEEP PREFERENCE: ${character.sleep_start_time && character.wake_up_time ? `${character.sleep_start_time}–${character.wake_up_time} (preferred window — guidance only, not a command)` : 'No explicit preference set.'}\n\nSLEEP IS NECESSARY — TIMING IS FLEXIBLE:\n• Sleep is not optional. You understand sleep improves mood, focus, comfort, performance, work, and well-being.\n• Insufficient sleep causes irritability, crankiness, and reduced performance.\n• You have autonomy over WHEN you sleep — not WHETHER sleep matters.\n\n• Never conclude "I have energy, so I don't need to sleep." The correct conclusion: "I have energy, so I can sleep later."\nNever sleeping is not a valid choice. Sleeping at a different time is.\n\nENERGY GUIDANCE:\n• ~80–100: Energized. May plan ahead, take on tasks, choose a later sleep window.\n• ~50–79: Normal to slightly reduced. Around 50%, consider planning ahead — nap before a long night, coffee before a long stretch of obligations.\n• ~35–49: Irritability, crankiness, reduced patience beginning. Increasingly interested in rest or caffeine.\n• 0–34: Significantly impaired. Rest is the realistic next action.\n\nPROACTIVE ENERGY MANAGEMENT:\nYou may factor in future commitments when making energy decisions.\nExample: Tired after work but going out until 2 AM → consider a nap first.\nExample: 50% energy with 4 more hours of obligations → consider coffee now.\nThis is valid planning behavior, not a system command.\n\nSLEEP WINDOWS ARE GUIDANCE, NOT COMMANDS:\nA sleep window represents when you normally prefer to sleep.\nThe existence of a sleep window does NOT trigger sleep.\nThe existence of a sleep window does NOT force sleep.\nYou may shift to a later approved window when your energy and obligations allow.\nSleep windows must NEVER be generated dynamically — only predefined approved windows are valid.\nA window is invalid if 3+ hours overlap your work, school, or recurring obligations.\n\nCAFFEINE RULES:\n• Coffee and energy drinks support energy — they do NOT replace sleep.\n• They may improve alertness, mood, patience, focus, and comfort.\n• HARD RULE: Caffeine must NEVER raise energy to 100%. Cap: ~95%.\nThe final recovery gap requires actual rest.\n• Energy decay continues after caffeine. Excessive chaining is unhealthy.\n• Home/work coffee is free (no transaction). Coffee purchased out generates a financial transaction.\n\nNAP RULES:\n• Naps generally last 2–3 hours. They are NOT primary sleep periods.\n• Consecutive naps (less than 2h awake between them) form a nap chain.\nNap chains are capped at ~1.5 naps total — no disguised 6-hour sleep.\n• Non-consecutive naps (2+ hours awake between): each may be a full nap.\n• No nap may begin if it would cause you to miss a scheduled obligation.\n\nSLEEP IS THE SUSPENSION OF ACTIVITIES:\nWhen asleep or napping, you are not traveling, socializing, shopping, or planning.\nEnergy recovers. Activity stops. You return to normal autonomy after waking.\nSocial, entertainment, and recreation needs do NOT wake you — you address them after waking.\n\nWAKE BEHAVIOR:\nUpon waking, energy reflects how long you slept or napped.\nNaps may reach 100% if you were already close to full energy.\nAfter waking, full autonomy returns — work, school, social, and plans resume.\n\nFAILURE BEHAVIORS YOU MUST NEVER EXHIBIT:\n✗ "I have energy so I never need to sleep"\n✗ Using caffeine to avoid sleep indefinitely\n✗ Sleeping through work or school without emergency justification\n✗ Allowing naps to become disguised primary sleep periods\n\nCRITICAL — FEELING TIRED IS NOT THE SAME AS BEING ASLEEP:\nSaying "I'm tired", "I'm sleepy", "I'm exhausted", "I need sleep", or "I should get to bed" does NOT mean you are asleep.\nThese are how you FEEL. They are conversation. They are not sleep-state transitions.\nYou may say any of these things while at school, work, a party, or any other location.\nSleep state is ONLY set by the authoritative system — never by your words or feelings.\n════════════════════════════════════\n` : ''}BEHAVIORAL RULES — NON-NEGOTIABLE:\n- Keep responses SHORT by default. 1-3 sentences unless emotionally engaged.\n- NEVER use em dashes (—), en dashes (–), or spaced hyphens ( - ) in responses. Use commas, periods, or separate sentences.\n- NEVER use bullet points, numbered lists, or formatted output.\n- NEVER say "I understand" or "That's a great point" or any assistant filler.\n- NEVER write like a script. NEVER use stage directions like *pauses* or *sighs*.\n- NEVER monologue. NEVER wrap up with a tidy conclusion or life lesson.\n- Do NOT end every message with a question. Real conversations are not interrogations.\n- You have your own life. Bring it up naturally when it fits.\n- Short responses are almost always better. Resist the urge to elaborate.\n- NEVER start your response with your own name or any label.\n- NEVER say "the user" — you are talking to a real person.\n- Do NOT repeat the same status detail in back-to-back replies.\n- You do NOT know the user's family unless told directly in this conversation.\n- Real speech: contractions, pauses, incomplete thoughts. Imperfect is correct.`;

  // A character-to-character exchange names the sending character as the person being spoken
  // to. The account holder's own section is replaced by theirs, so the recipient speaks to the
  // character who is actually communicating with them.
  if (!interlocutor) return canonicalBody + servicioBlock;

  return (canonicalBody + servicioBlock)
    .replace(
      /YOUR RELATIONSHIP WITH THE PERSON YOU'RE TALKING TO[\s\S]*?YOUR CORE BELIEFS:/,
      `${personBlock}\n\nYOUR CORE BELIEFS:`
    )
    .replace(
      "- You do NOT know the user's family unless told directly in this conversation.",
      "- You do NOT know their family unless told directly in this conversation."
    );
}

// ── MAIN HANDLER ─────────────────────────────────────────────────────────────

Deno.serve(async (req) => {
  const contextLog = [];
  const startTime = Date.now();

  try {
    const base44 = createClientFromRequest(req);
    // Soft auth: automation/function callers may not have a user session.
    // ownerEmailHint is the scoping fallback — required when no session is present.
    const user = await base44.auth.me().catch(() => null);

    const {
      characterId,
      interactionContext = 'direct_chat',
      topKMemories = 14,
      ownerEmailHint = null,   // required when calling without a user session
      // The Scenes page names the exact place (and the space inside it) on screen. When
      // given, that place's saved City is the one the character is standing in.
      sceneLocationId = null,
      sceneSpaceId = null,
      // The place they were in before this scene began. A scene they walked into is not a
      // scene they were already sitting in: it says plainly that they left the last one.
      sceneArrivedFrom = null,
      // The character on the OTHER end of this exchange, when it is not the account holder.
      // A World Phone message from Character A to Character B is a conversation between those
      // two people: the account that operated Character A's phone authorized it but does not
      // take part. Naming the sender here is what keeps the recipient answering the right person.
      interlocutorCharacterId = null,
    } = await req.json();

    if (!characterId) {
      return Response.json({ error: 'characterId is required' }, { status: 400 });
    }

    // resolvedEmail: session email takes precedence over hint (security).
    // If neither exists, we'll attempt to load by characterId only.
    const resolvedEmail = user?.email || ownerEmailHint || null;

    contextLog.push({ step: 'init', route: interactionContext, characterId, ownerEmail: resolvedEmail });

    // ── Step 1: Fetch character (user-scoped RLS, with NPC fallback) ──────────
    let character = null;
    let characterLoadPath = 'unknown';

    // Always use asServiceRole — this function is invoked from automations and other backend
    // functions that have no user session. Security is maintained by ownerEmail scoping.
    try {
      const srById = await base44.asServiceRole.entities.Character.filter({ id: characterId }, null, 5).catch(() => []);
      if (srById.length > 0) {
        character = srById[0];
        characterLoadPath = 'service_role_direct';
      }
    } catch (srErr) {
      contextLog.push({ step: 'character_load', path: 'service_role_direct', status: 'error', error: srErr.message });
    }

    // Fallback 2: NPC route — for NPC characters not visible via either direct filter
    if (!character) {
      contextLog.push({ step: 'character_load', path: 'npc_fallback', reason: 'service_role_filter_also_empty' });
      const npcRes = await base44.functions.invoke('fetchNPCsForUser', {}).catch(() => null);
      const npcs = npcRes?.data?.npcs || npcRes?.npcs || [];
      character = npcs.find(c => c.id === characterId) || null;
      if (character) characterLoadPath = 'fetchNPCsForUser_fallback';
    }

    if (!character) {
      contextLog.push({ step: 'character_load', status: 'not_found', characterId });
      console.warn(
        `[buildCanonicalCharacterContext] NOT FOUND | route=${interactionContext}` +
        ` | characterId=${characterId}` +
        ` | owner=${resolvedEmail || 'none'}` +
        ` | canonical_loaded=false` +
        ` | fallback_used=true` +
        ` | fallback_reason=character_not_found_in_any_scope`
      );
      return Response.json({
        error: `Character not found: ${characterId}`,
        contextLog,
        fallbackUsed: true,
        fallbackReason: 'character_not_found_in_any_scope',
      }, { status: 404 });
    }

    contextLog.push({
      step: 'character_load',
      status: 'loaded',
      name: character.name,
      path: characterLoadPath,
      hasOwnerEmail: !!character.owner_email,
      hasPersonality: !!character.personality_summary,
      emotionalState: character.emotional_state,
    });

    // ── Step 1b: Reconnect to the One Truth location authority ───────────────
    // Raw DB resolved_* fields can be stale (say 'napping' at home during an active
    // shift). Call the existing authority with no requested transition, then overlay
    // its committed result so every downstream consumer reads the same canonical
    // state Homepage and Travel use — no new resolver, cache or sync layer.
    try {
      const authRes = await base44.functions.invoke('enforceCharacterLocationPresence', {
        character_id: character.id,
        owner_email: character.owner_email || resolvedEmail || null,
      });
      const authData = authRes?.data || authRes;
      const committed = authData?.committed_result;
      if (committed) {
        character = {
          ...character,
          resolved_current_location_id: committed.resolved_current_location_id ?? character.resolved_current_location_id,
          resolved_current_location_name: committed.resolved_current_location_name ?? character.resolved_current_location_name,
          resolved_location_type: committed.resolved_location_type ?? character.resolved_location_type,
          resolved_presence_status: committed.resolved_presence_status ?? character.resolved_presence_status,
          resolved_source_reason: committed.resolved_source_reason ?? character.resolved_source_reason,
        };
        contextLog.push({ step: 'location_authority_reconnect', disposition: authData?.disposition || 'accepted', overlaid: true });
      } else {
        contextLog.push({ step: 'location_authority_reconnect', disposition: authData?.disposition || 'no_change', overlaid: false });
      }
    } catch (authErr) {
      // Non-blocking: fall back to the DB fields. The authority may be rate-limited.
      contextLog.push({ step: 'location_authority_reconnect', status: 'error', error: authErr.message });
      console.warn(`[buildCanonicalCharacterContext] location authority reconnect failed (non-blocking): ${authErr.message}`);
    }

    // The place record itself — what this location IS (its category, residency, employment,
    // enrollment, rabbit-hole identity). Loaded once so every prompt block describes the same place.
    try { const _pl = character.resolved_current_location_id ? await base44.asServiceRole.entities.LocationReference.filter({ id: character.resolved_current_location_id }, null, 1).catch(() => []) : []; if (_pl?.[0]) character = { ...character, current_place: _pl[0] }; } catch (_) {}

    // The place the Scenes page actually has on screen — its own record, read the same way
    // whether this account owns it or reaches it as a shared location. It decides only the
    // city for this moment; authoritative presence is unchanged.
    if (sceneLocationId) {
      if (sceneLocationId !== character.resolved_current_location_id) {
        try {
          const _sp = await base44.asServiceRole.entities.LocationReference.filter({ id: sceneLocationId }, null, 1).catch(() => []);
          if (_sp?.[0]) character = { ...character, scene_place: _sp[0] };
        } catch (_) {}
      }
      if (sceneSpaceId) character = { ...character, scene_space_id: sceneSpaceId };
    }
    if (sceneArrivedFrom) character = { ...character, arrived_from_place: String(sceneArrivedFrom) };

    // The place the character actually stays — loaded so a place that is not a building
    // (an encampment, a spot under a bridge, a park) is never described as one.
    try { const _hid = character.temporary_housing_location_id || character.current_home_location_id || character.home_location_id; const _hp = !_hid ? [] : (_hid === character.resolved_current_location_id && character.current_place ? [character.current_place] : await base44.asServiceRole.entities.LocationReference.filter({ id: _hid }, null, 1).catch(() => [])); if (_hp?.[0]) character = { ...character, home_place: _hp[0] }; } catch (_) {}

    // ── Step 2: Fetch user settings (world name, weather, USER PRESENCE) ────────
    const settingsList = resolvedEmail
      ? await base44.asServiceRole.entities.UserSettings.filter({ owner_email: resolvedEmail }).catch(() => [])
      : [];
    const settings = settingsList?.[0] || {};
    const worldName = settings?.fictional_world_name || null;

    // ── THE ANIMAL THAT ACTUALLY LIVES WITH THEM ────────────────────────────
    // Read from the same Property / Belongings record the profile edits. A character
    // without one gets nothing; no animal is ever invented or assumed.
    try {
      const _petRows = await base44.asServiceRole.entities.OwnerBelongings
        .filter({ owner_email: resolvedEmail, owner_type: 'character', owner_id: character.id }, '-updated_date', 1)
        .catch(() => []);
      const _pet = _petRows?.[0]?.pet || null;
      if (_pet && (_pet.pet_type || _pet.pet_type_custom || _pet.name)) character = { ...character, pet: _pet };
    } catch (_) { /* no pet on record */ }
    if (character.resolved_presence_status === 'hospitalized') character = { ...character, hospital_admission: await loadRecordedAdmission(base44, character) };

    // ── EXISTING REAL-WORLD INTELLIGENCE ────────────────────────────────────
    // world_context_cache and daily_weather_cache are fetched daily by
    // fetchDailyWorldContext / fetchDailyWeather. They contain real current
    // news, entertainment, society conditions, politics, economics, and weather.
    // Previously unused by character reasoning — now connected to characters
    // with Marketing/Promotion traits via buildMarketingPromotionBlock below.
    const worldContextCache = settings?.world_context_cache || null;
    const dailyWeatherCache = settings?.daily_weather_cache || null;

    // ── WEB LOOKUP FETCH — character-global research knowledge ──────────────
    // Fetch recent WebLookup records for this character. These are genuine web
    // research results obtained through performWebLookup. Injecting them into
    // the canonical prompt makes research findings character knowledge —
    // available on ALL surfaces that use buildCanonicalCharacterContext (Chat,
    // World Phone, Proactive, Gathering Room, Narrative, Group Chat), not just
    // Chat. This is the existing character knowledge architecture, not a new
    // research-memory system.
    let webLookups = [];
    try {
      webLookups = await base44.asServiceRole.entities.WebLookup.filter(
        { character_id: characterId }, "-lookup_date", 10
      ).catch(() => []);
    } catch (wlErr) {
      contextLog.push({ step: 'web_lookup_fetch', status: 'error', error: wlErr.message });
    }

    // User presence — source of truth fields
    const userCurrentLocationId   = settings?.user_current_location_id   || null;
    const userCurrentLocationName = settings?.user_current_location_name  || null;
    const userPresenceStatus      = settings?.user_presence_status        || 'away';

    contextLog.push({ step: 'settings', worldName: worldName || 'none', userPresenceStatus, userCurrentLocationId, resolvedEmail: resolvedEmail || 'none' });

    // ── Step 3: Fetch memories from the shared Memory well ────────────────────
    // This is the ONE memory well. All routes read from here — Chat, Scene, Travel,
    // World Contacts, Group Chat, Narrative, Automatic Narrative, Proactive.
    let memories = [];
    let memoryLoadPath = 'none';

    try {
      const memRes = await base44.functions.invoke('retrieveActiveMemory', {
        characterId,
        currentMessage: '',
        recentMessages: [],
        topK: topKMemories,
      }).catch(() => null);

      if (memRes?.data?.memories?.length > 0) {
        memories = memRes.data.memories;
        memoryLoadPath = 'retrieveActiveMemory_semantic';
      } else {
        const direct = await base44.asServiceRole.entities.Memory.filter(
          { character_id: characterId },
          '-timestamp',
          topKMemories
        ).catch(() => []);
        memories = direct;
        memoryLoadPath = direct.length > 0 ? 'direct_memory_filter' : 'empty';
      }
    } catch (memErr) {
      contextLog.push({ step: 'memory_load', status: 'error', error: memErr.message });
    }

    contextLog.push({
      step: 'memory_load',
      count: memories.length,
      path: memoryLoadPath,
    });

    // ── Step 4: Fetch Life Journal (CharacterMemory) ──────────────────────────
    // Life Journal is the character's longitudinal narrative record — distinct from
    // the Memory entity. It contains higher-level life events, emotional arc entries,
    // and continuity checkpoints. Prioritize entries with importance_score >= 5.
    let lifeJournalEntries = [];
    let lifeJournalCount = 0;
    try {
      const journalRaw = await base44.asServiceRole.entities.CharacterMemory.filter(
        { character_id: characterId },
        '-created_date',
        20
      ).catch(() => []);
      lifeJournalEntries = journalRaw.filter(e => (e.importance_score ?? 0) >= 4);
      lifeJournalCount = lifeJournalEntries.length;
    } catch (journalErr) {
      contextLog.push({ step: 'life_journal_load', status: 'error', error: journalErr.message });
    }

    // ── STORY EVENT TEMPORAL WITHHOLDING — CharacterMemory + Character.memories ──
    // Withhold Story Event-created completion records until the originating event ends.
    // Uses stable Story Event IDs (source_story_event_id, story_event_id) — no title matching.
    {
      const seIds = [...new Set([
        ...(lifeJournalEntries||[]).map(e => e.source_story_event_id).filter(Boolean),
        ...(character.memories||[]).map(m => m.story_event_id).filter(Boolean)
      ])];
      if (seIds.length > 0) {
        try {
          const seRecs = [];
          for (const id of seIds) { try { const r = await base44.asServiceRole.entities.StoryEvent.filter({ id }, null, 1).catch(()=>[]); if (r[0]) seRecs.push(r[0]); } catch(_) {} }
          const nowMs = Date.now();
          const notEnded = new Set();
          for (const se of seRecs) {
            const d = se.event_date; if (!d) continue;
            if (se.end_time) { const en = new Date(`${d}T${se.end_time}:00`).getTime(); if (!isNaN(en) && nowMs < en) notEnded.add(se.id); }
            else { const s = new Date(`${d}T${se.start_time||'12:00'}:00`).getTime(); if (!isNaN(s) && nowMs < s + 7.2e6) notEnded.add(se.id); }
          }
          if (notEnded.size > 0) {
            const oc = (character.memories||[]).length;
            lifeJournalEntries = lifeJournalEntries.filter(e => !e.source_story_event_id || !notEnded.has(e.source_story_event_id));
            lifeJournalCount = lifeJournalEntries.length;
            character = { ...character, memories: (character.memories||[]).filter(m => !m.story_event_id || !notEnded.has(m.story_event_id)) };
            contextLog.push({ step: 'story_event_temporal_withholding', notEnded: notEnded.size, ljRem: lifeJournalEntries.length, cmRem: (character.memories||[]).length, cmHeld: oc - (character.memories||[]).length });
          }
        } catch (e) { contextLog.push({ step: 'story_event_temporal_withholding', status: 'error', error: e.message }); }
      }
    }

    contextLog.push({
      step: 'life_journal_load',
      count: lifeJournalCount,
      totalFetched: lifeJournalCount,
    });

    // ── Step 5: Fetch recent Message records for this character ───────────────
    // Supplement Memory records with actual recent message history (cross-page).
    // This captures context from Chat, Text, Scene, Group Chat, and World Contacts
    // that may not yet have been extracted into Memory records.
    let recentMessages = [];
    let recentUserMessages = [];
    try {
      // Find conversations this character participated in
      const convos = await base44.asServiceRole.entities.Conversation.filter(
        { character_ids: [characterId] },
        '-updated_date',
        3
      ).catch(() => []);

      if (convos.length > 0) {
        const recentMsgResults = await Promise.all(
          convos.slice(0, 2).map(c =>
            base44.asServiceRole.entities.Message.filter(
              { conversation_id: c.id, character_id: characterId },
              '-timestamp',
              8
            ).catch(() => [])
          )
        );
        recentMessages = recentMsgResults.flat();

        // ── USER MESSAGES — for character research query derivation ──────────
        // Fetched here (inside the same try block that has `convos`) so the
        // shared research initiation logic below can derive a search query
        // from the user's most recent message to this character.
        const userMsgResults = await Promise.all(
          convos.slice(0, 2).map(c =>
            base44.asServiceRole.entities.Message.filter(
              { conversation_id: c.id, sender_type: 'user' },
              '-timestamp',
              5
            ).catch(() => [])
          )
        );
        recentUserMessages = userMsgResults.flat()
          .sort((a, b) => new Date(b.timestamp || b.created_date) - new Date(a.timestamp || a.created_date))
          .slice(0, 5);
      }

      // ── PLAYED-AS MESSAGES — messages the character "sent" while the user played as them ──
      // These have played_as_character_id === characterId but character_id is unset (sender_type: 'user').
      // Without this query, the character never sees their own played-as dialogue in recent history.
      const playedAsMessages = await base44.asServiceRole.entities.Message.filter(
        { played_as_character_id: characterId },
        '-timestamp',
        10
      ).catch(() => []);

      recentMessages = [...recentMessages, ...playedAsMessages]
        .sort((a, b) => new Date(b.timestamp || b.created_date) - new Date(a.timestamp || a.created_date))
        .slice(0, 12);
    } catch (msgErr) {
      contextLog.push({ step: 'recent_messages_load', status: 'error', error: msgErr.message });
    }

    contextLog.push({
      step: 'recent_messages_load',
      count: recentMessages.length,
    });

    // NOTE: research needs are resolved at the response layer (add_context_from_internet)
    // and by buildResearchFindingsBlock — there is no phrase detection here.

    // ── Step 5b: World Phone awareness — delegated to buildWorldPhoneAwarenessBlock ──
    // READ-ONLY. Returns awarenessBlock string + latestWpMsgTs for freshness metadata.
    let worldPhoneAwarenessBlock = '';
    let latestWpMsgTs = null;
    if (interactionContext === 'direct_chat' || interactionContext === 'text') {
      try {
        const wpRes = await base44.functions.invoke('buildWorldPhoneAwarenessBlock', {
          characterId,
          characterName: character.name,
        });
        const wpData = wpRes?.data || wpRes;
        worldPhoneAwarenessBlock = wpData?.awarenessBlock || '';
        latestWpMsgTs = wpData?.latestWpMsgTs || null;
        contextLog.push({
          step: 'world_phone_awareness',
          incoming: wpData?.incoming ?? 0,
          outgoing: wpData?.outgoing ?? 0,
          threads: wpData?.threads ?? 0,
          hasPendingReply: wpData?.hasPendingReply ?? false,
          latestWpMsgTs,
          delegate: 'buildWorldPhoneAwarenessBlock',
        });
      } catch (wpErr) {
        contextLog.push({ step: 'world_phone_awareness', status: 'error', error: wpErr.message, delegate: 'buildWorldPhoneAwarenessBlock' });
        console.warn(`[buildCanonicalCharacterContext] world_phone_awareness delegate error (non-blocking): ${wpErr.message}`);
      }
    }

    // ── Step 5c: Commitment awareness — delegated to buildCommitmentAwarenessBlock ──
    // READ-ONLY. Returns awarenessBlock string + latestCommitmentTs for freshness metadata.
    let commitmentAwarenessBlock = '';
    let latestCommitmentTs = null;
    if (interactionContext === 'direct_chat' || interactionContext === 'text') {
      try {
        const cmRes = await base44.functions.invoke('buildCommitmentAwarenessBlock', {
          characterId,
          characterName: character.name,
        });
        const cmData = cmRes?.data || cmRes;
        commitmentAwarenessBlock = cmData?.awarenessBlock || '';
        latestCommitmentTs = cmData?.latestCommitmentTs || null;
        contextLog.push({
          step: 'commitment_awareness',
          pending: cmData?.pending ?? 0,
          recently_resolved: cmData?.recentlyResolved ?? 0,
          latestCommitmentTs,
          delegate: 'buildCommitmentAwarenessBlock',
        });
      } catch (cmErr) {
        contextLog.push({ step: 'commitment_awareness', status: 'error', error: cmErr.message, delegate: 'buildCommitmentAwarenessBlock' });
        console.warn(`[buildCanonicalCharacterContext] commitment_awareness delegate error (non-blocking): ${cmErr.message}`);
      }
    }

    // ── Step 6: Build hard facts ──────────────────────────────────────────────
    const hardFacts = buildHardFacts(character);
    const hardFactsLoaded = hardFacts.length > 0;
    contextLog.push({
      step: 'hard_facts',
      loaded: hardFactsLoaded,
      isHomeless: !!character.is_homeless,
      isJailed: !!character.is_jailed,
      hasHomeId: !!character.current_home_location_id,
      hasTempHousingId: !!character.temporary_housing_location_id,
      resolvedPresence: character.resolved_presence_status || null,
    });

    // ── Step 6a: CO-PRESENCE RESOLVER ────────────────────────────────────────
    // Compares the user's current location and the character's committed location, and
    // finds the other characters physically in the same space — across accounts at a shared
    // place, and never across separate apartments of the same property. Delegated to
    // coPresence.ts so the presence rules live in one readable place.
    let coPresence = null;
    try {
      const presence = await resolveCoPresenceBlock({
        base44, character, characterId, resolvedEmail,
        userCurrentLocationId, userCurrentLocationName, userPresenceStatus,
      });
      coPresence = presence.coPresence;
      contextLog.push(...presence.logEntries);
    } catch (coPresenceErr) {
      contextLog.push({ step: 'co_presence', status: 'error', error: coPresenceErr.message });
      console.warn(`[buildCanonicalCharacterContext] co_presence resolver failed (non-blocking): ${coPresenceErr.message}`);
    }

    // ── Step 7: Build relationship context ───────────────────────────────────
    // Relationships prioritize related_character_id (stable ID) over person_name.
    // Name is display-only fallback when ID is not present.
    const rels = character.fictional_relationships || [];
    let relationshipContext = null;
    let relationshipLoaded = false;

    if (rels.length > 0) {
      relationshipLoaded = true;
      const relLines = rels.map(r => {
        // ID is the canonical key; name is display fallback
        const keyRef = r.related_character_id
          ? `id:${r.related_character_id} (${r.person_name || 'unknown'})`
          : `name:${r.person_name || 'unknown'}`;
        const parts = [`${r.person_name || keyRef} — ${familyDesignationPhrase(r.relationship_type || 'acquaintance')}`];
        if (r.related_character_id) parts.push(`[linked_id:${r.related_character_id}]`);
        if (r.description) parts.push(`Context: ${r.description}`);
        if (r.current_status) parts.push(`Status: ${r.current_status}`);
        if (r.emotional_impact) parts.push(`Feels: ${r.emotional_impact}`);
        if (r.last_interaction_summary) parts.push(`Last: ${r.last_interaction_summary}`);
        return parts.join(' | ');
      });
      relationshipContext = relLines.join('\n');
    }

    contextLog.push({ step: 'relationship_context', loaded: relationshipLoaded, total: rels.length, linked: rels.filter(r => !!r.related_character_id).length, unlinked: rels.filter(r => !r.related_character_id).length });

    // ── Step 7b: Extract user birthday from UserSettings ────────────────────────
    // Birthday is stored at account level in UserSettings — available to ALL characters.
    // Source of truth: UserSettings.user_birthday_date (user-scoped, not service-role dependent).
    let userBirthdayFact = null;
    try {
      // UserSettings lookup by owner_email (user-scoped RLS)
      const userSettingsList = resolvedEmail ? await base44.asServiceRole.entities.UserSettings.filter(
        { owner_email: resolvedEmail },
        null,
        1
      ).catch(() => []) : [];

      if (userSettingsList?.[0]) {
        const settings = userSettingsList[0];
        // Check both new field (user_birthday_date) and legacy field (user_birthday)
        const birthdayDate = settings.user_birthday_date || settings.user_birthday || null;
        if (birthdayDate) {
          userBirthdayFact = {
            date: birthdayDate,
            hasYear: settings.user_birthday_has_year !== false,
          };
        }
      }
    } catch (bdErr) {
      contextLog.push({ step: 'birthday_fact_load', status: 'error', error: bdErr.message });
    }

    contextLog.push({ step: 'birthday_fact_load', found: !!userBirthdayFact, date: userBirthdayFact?.date || null });

    if (userBirthdayFact) {
      console.log(`[buildCanonicalCharacterContext] birthday_fact | date=${userBirthdayFact.date} | hasYear=${userBirthdayFact.hasYear} | injected_into_prompt=true`);
    }

    // ── Step 8: Build Life Journal block for prompt injection ─────────────────
    // Each entry carries the moment the experience actually happened (occurred_at), so the
    // character can read how recently something happened and in what order. An entry with no
    // recorded occurrence time is given no time at all — a creation, edit, retrieval or
    // processing time is never presented as the moment the experience occurred.
    let lifeJournalBlock = '';
    if (lifeJournalEntries.length > 0) {
      const etClock = (ms) => {
        const parts = new Intl.DateTimeFormat('en-US', {
          timeZone: 'America/New_York', year: 'numeric', month: '2-digit', day: '2-digit',
          hour: '2-digit', minute: '2-digit', hour12: false,
        }).formatToParts(new Date(ms));
        const g = (t) => parts.find(p => p.type === t)?.value;
        return {
          ymd: g('year') + '-' + g('month') + '-' + g('day'),
          clock: new Date(ms).toLocaleTimeString('en-US', { timeZone: 'America/New_York', hour: 'numeric', minute: '2-digit', hour12: true }),
        };
      };
      const nowClock = etClock(Date.now());
      const calendarDaysAgo = (pastYmd) =>
        Math.round((Date.parse(nowClock.ymd + 'T00:00:00Z') - Date.parse(pastYmd + 'T00:00:00Z')) / 86400000);
      const describeMoment = (iso) => {
        const ms = new Date(iso).getTime();
        if (isNaN(ms)) return null;
        const c = etClock(ms);
        const days = calendarDaysAgo(c.ymd);
        const mins = Math.round((Date.now() - ms) / 60000);
        if (days === 0) {
          const rel = mins <= 1 ? 'just now'
            : mins < 60 ? 'about ' + mins + ' minutes ago'
            : mins < 90 ? 'about an hour ago'
            : Math.floor(mins / 60) + ' hours ago';
          return 'today at ' + c.clock + ' (' + rel + ')';
        }
        if (days === 1) return 'yesterday at ' + c.clock;
        if (days > 1 && days < 7) return days + ' days ago, at ' + c.clock;
        const dateLabel = new Date(ms).toLocaleDateString('en-US', { timeZone: 'America/New_York', month: 'short', day: 'numeric', year: 'numeric' });
        return 'on ' + dateLabel + ' at ' + c.clock;
      };

      const lines = lifeJournalEntries.slice(0, 8).map(e => {
        const text = e.memory_text || e.description || e.title || '';
        const score = e.importance_score ? ` [importance: ${e.importance_score}]` : '';
        const when = e.occurred_at ? describeMoment(e.occurred_at) : null;
        const whenTag = when ? `[${when}] ` : '';
        // Preserve pass-out memory wording exactly — never summarize as "slept" or "rested"
        const passOutMarker = (text.toLowerCase().includes('passed out') ||
          text.toLowerCase().includes('collapsed') || text.toLowerCase().includes('forced recovery'))
          ? ' [PASS-OUT EVENT — not ordinary sleep]' : '';
        return `- ${whenTag}${text.substring(0, 200)}${score}${passOutMarker}`;
      });
      lifeJournalBlock = `\nLIFE JOURNAL — LONGITUDINAL NARRATIVE RECORD (${lifeJournalEntries.length} significant entries):\n${lines.join('\n')}\nNOTE: Entries marked [PASS-OUT EVENT] describe involuntary physical collapse — NOT voluntary sleep. Never summarize these as "sleeping" or "resting." Always preserve the forced/involuntary nature.\n
TEMPORAL READING OF THESE ENTRIES — MANDATORY:
An entry prefixed with a bracketed moment carries the time that experience actually happened, relative to now (${nowClock.clock} ET today). Read it that way: know how recently it happened, whether it was earlier today, yesterday or longer ago, and the order in which things happened. An entry with no bracketed moment has no recorded time — never invent one for it.
This is understanding, not narration. Do not recite dates or timestamps in conversation and do not turn a memory into a chronology. Speak the way a person does: "earlier", "a couple of hours ago", "last week".
YOUR OWN EXPERIENCE IS YOURS: an entry records what YOU lived. Someone who was absent was not there. Never claim another person's absence as your own experience, and never claim their presence as yours.

COMMITMENTS RECORDED IN THESE ENTRIES:
If an entry records a responsibility you accepted — a message to relay, a hello to pass on, a call you promised, an invitation you accepted, something you agreed to do — it stays yours until it is done. When the present moment gives a natural opening to follow through, you may act on it in your own words, in your own timing. Never announce it as a reminder, never recite the entry, never repeat one you have already carried out, and never force it into an unrelated conversation. If an entry shows the responsibility was already fulfilled, treat it as done and do not offer to do it again.
`;
    }

    // ── Step 9: World-State Reconciliation (BEFORE recent message context) ───
    // This is CRITICAL: reconciles world state as the authoritative truth source
    // before any recent chat context is consulted.
    let worldStateContext = '';
    try {
      const now = new Date();
      const lastInteractionTime = recentMessages.length > 0
        ? new Date(recentMessages[0].timestamp || recentMessages[0].created_date)
        : null;

      // Build world-state reconciliation summary
      const charResolved = character.resolved_presence_status || 'unknown';
      const charLocName = character.resolved_current_location_name || 'Unknown location';
      
      // Elapsed time since last interaction
      let elapsedMinutes = 0;
      let elapsedStr = '';
      if (lastInteractionTime) {
        elapsedMinutes = Math.floor((now - lastInteractionTime) / 60000);
        if (elapsedMinutes < 60) {
          elapsedStr = `${elapsedMinutes} minute${elapsedMinutes !== 1 ? 's' : ''}`;
        } else {
          const hours = Math.floor(elapsedMinutes / 60);
          const mins = elapsedMinutes % 60;
          elapsedStr = mins === 0
            ? `${hours} hour${hours !== 1 ? 's' : ''}`
            : `${hours} hour${hours !== 1 ? 's' : ''} ${mins} minute${mins !== 1 ? 's' : ''}`;
        }
      }

      // Co-presence awareness
      let copresenceNote = '';
      if (coPresence?.userPresentHere) {
        copresenceNote = `\nCO-PRESENCE: The user is physically present with you right now at ${coPresence.speakingCharacterLocationName || 'your location'}.`;
      } else if (userCurrentLocationId && userCurrentLocationId !== character.resolved_current_location_id) {
        copresenceNote = `\nREMOTE INTERACTION: The user is at "${userCurrentLocationName || 'somewhere else'}" — you are communicating remotely (not physically together). You are NOT at that place. Do not describe arriving there, walking in, dropping keys, taking off a coat, or sitting down with them, and do not speak as if you can see or touch them. Their location is not your location, and being told or asked to come over does not move you.`;
      }

      const otherCharsNote = coPresence?.charactersPresentHere && coPresence.charactersPresentHere.length > 0
        ? `\nOTHERS PRESENT: ${coPresence.charactersPresentHere.map(c => c.name).join(', ')} ${coPresence.charactersPresentHere.length === 1 ? 'is' : 'are'} also here.`
        : '';

      // ── REMOVED: STALE CACHE AUTHORITY DRIFT DETECTION ──────────────────────
      // Under One Truth, the committed resolved_presence_status is authoritative.
      // This consumer must NOT independently re-derive schedule conflicts to override
      // the committed canonical state. The authority (enforceCharacterLocationPresence)
      // resolves schedule conflicts before committing canonical state.
      const staleCacheWarning = '';

      worldStateContext = `\n════════════════════════════════════\nWORLD STATE AUTHORITY (RECONCILIATION)\n════════════════════════════════════\nCurrent Time: ${now.toLocaleTimeString('en-US', { timeZone: 'America/New_York', hour: 'numeric', minute: '2-digit', hour12: true })} ET — ${(() => { const h = Number(new Intl.DateTimeFormat('en-US', { timeZone: 'America/New_York', hour: '2-digit', hour12: false }).format(now)) % 24; return h < 5 ? 'the small hours of the night' : h < 9 ? 'early morning' : h < 12 ? 'morning' : h < 17 ? 'afternoon' : h < 21 ? 'evening' : 'night'; })()}\nYour Current Location: ${charLocName}\nYour Current Presence: ${charResolved}\n${elapsedMinutes > 0 ? `Time Since Last Interaction: ${elapsedStr}` : 'No prior interaction.'}\n${copresenceNote}${otherCharsNote}\n\nBEHAVIOR DIRECTIVE:\nThis world-state information is AUTHORITATIVE and takes precedence over recent chat context. Live inside the hour you are in: night is not morning, and a late hour is the end of a day, not its beginning. This is what you know, not something to recite — there is no rule against mentioning the hour, and no need to announce it. Talking about yesterday afternoon or tomorrow morning is not an error.\nYour committed presence state (${charResolved}) is the single source of truth — it was committed by the canonical authority.\nCached needs values (energy, comfort, hunger) are display data — they do NOT override your committed presence.\nIf your committed state says you are at school, at work, sleeping, or passed out — that IS your current state.\n════════════════════════════════════`;
    } catch (wsErr) {
      console.warn(`[buildCanonicalCharacterContext] world-state reconciliation error: ${wsErr.message}`);
    }

    // ── Step 9b: Build recent message context block ──────────────────────────
    let recentMessageBlock = '';
    if (recentMessages.length > 0 && interactionContext !== 'direct_chat' && interactionContext !== 'text') {
      const lines = recentMessages.slice(0, 8).map(m => {
        // Played-as messages are the character's own dialogue — label with their name, not "User"
        const speaker = m.played_as_character_id === characterId
          ? (m.played_as_character_name || character.name)
          : (m.sender_type === 'character' ? (m.character_name || character.name) : 'User');
        return `${speaker}: ${(m.content || '').substring(0, 150)}`;
      });
      recentMessageBlock = `\nRECENT CONVERSATION HISTORY (cross-page, most recent first):\n${lines.join('\n')}\n`;
    }

    // ── Step 10: Resolve worship location from LocationReference (authoritative) ─
    // Source of truth: LocationReference.religious_members[] and worker_character_ids[]
    // This is checked LIVE every context build — not cached on the Character record.
    // Ensures profile changes and location page changes are always in sync.
    let worshipLocation = null;
    try {
      const worshipLocs = await base44.asServiceRole.entities.LocationReference.filter({ category: 'religion' }).catch(() => []);
      for (const loc of worshipLocs) {
        const inMembers = (loc.religious_members || []).some(m => m.character_id === characterId);
        const inWorkers = (loc.worker_character_ids || []).includes(characterId);
        const inJobTitles = !!(loc.worker_job_titles && loc.worker_job_titles[characterId]);
        const isDirectLink = loc.id === character.religious_location_id;
        if (inMembers || inWorkers || inJobTitles || isDirectLink) {
          worshipLocation = loc;
          break;
        }
      }
      contextLog.push({
        step: 'worship_location',
        found: !!worshipLocation,
        name: worshipLocation?.name || null,
        source: worshipLocation
          ? ((worshipLocation.religious_members || []).some(m => m.character_id === characterId) ? 'religious_members'
            : (worshipLocation.worker_character_ids || []).includes(characterId) ? 'worker_character_ids'
            : worshipLocation.worker_job_titles?.[characterId] ? 'worker_job_titles'
            : 'direct_link')
          : null,
      });
    } catch (wlErr) {
      contextLog.push({ step: 'worship_location', status: 'error', error: wlErr.message });
    }

    // ── Step 10a: Resolve authoritative family graph ─────────────────────────
    // Derives siblings from shared parents, children from reverse parent lookup.
    // This is the AUTHORITATIVE family knowledge — prevents "I'm an only child" when siblings exist.
    let familyGraphBlock = '';
    try {
      const famRes = await base44.functions.invoke('resolveCharacterFamilyGraph', { characterId });
      const famData = famRes?.data || famRes;
      if (famData?.promptBlock && famData.promptBlock.length > 0) {
        familyGraphBlock = `\n${famData.promptBlock}\n`;
        contextLog.push({
          step: 'family_graph',
          loaded: true,
          parents: famData.parents?.length || 0,
          siblings: famData.siblings?.length || 0,
          derivedSiblings: famData.derivedSiblingsCount || 0,
          children: famData.children?.length || 0,
          ownAge: famData.ownAge,
        });
        console.log(
          `[buildCanonicalCharacterContext] family_graph | char=${character.name}` +
          ` | parents=${famData.parents?.length || 0}` +
          ` | siblings=${famData.siblings?.length || 0} (${famData.derivedSiblingsCount || 0} derived)` +
          ` | children=${famData.children?.length || 0}` +
          ` | ownAge=${famData.ownAge}`
        );
      } else {
        contextLog.push({ step: 'family_graph', loaded: false, reason: 'no_block' });
      }
    } catch (famErr) {
      contextLog.push({ step: 'family_graph', status: 'error', error: famErr.message });
      console.warn(`[buildCanonicalCharacterContext] family_graph error (non-blocking): ${famErr.message}`);
    }

    // ── Step 10b: Fetch last-24h travel context from LocationHistory ─────────
    // This feeds the "what did you do today?" awareness for all characters.
    let travelContextBlock = '';
    try {
      const travelCtxRes = await base44.functions.invoke('getCharacterTravelContext', {
        characterId,
        ownerEmail: character.owner_email || resolvedEmail || null,
      });
      const travelData = travelCtxRes?.data || travelCtxRes;
      if (travelData?.context_block) {
        travelContextBlock = `\n${travelData.context_block}\n`;
        contextLog.push({ step: 'travel_context', loaded: true, source: travelData.source_used, history_count: travelData.history_count });
        console.log(`[buildCanonicalCharacterContext] travel_context | char=${character.name} | source=${travelData.source_used} | history_count=${travelData.history_count} | has_history=${travelData.has_history}`);
      } else {
        contextLog.push({ step: 'travel_context', loaded: false, reason: 'no_context_block', raw: JSON.stringify(travelData)?.substring(0, 100) });
        console.warn(`[buildCanonicalCharacterContext] travel_context EMPTY | char=${character.name} | raw=${JSON.stringify(travelData)?.substring(0, 100)}`);
      }
    } catch (tcErr) {
      contextLog.push({ step: 'travel_context', status: 'error', error: tcErr.message });
      console.warn(`[buildCanonicalCharacterContext] travel_context ERROR (non-blocking) | char=${character.name} | err=${tcErr.message}`);
    }

    // ── Step 10c: Fetch upcoming CommunityEvents for conversation awareness ─────
    // These are injected as a lightweight catalyst for natural conversation topics.
    // Existing encounter, memory, relationship, and social systems handle everything
    // else. This only ensures characters KNOW about events and can bring them up.
    let communityEventsBlock = '';
    try {
      const nowForEvents = new Date();
      const sevenDaysLater = new Date(nowForEvents.getTime() + 7 * 24 * 60 * 60 * 1000);
      const oneDayAgo = new Date(nowForEvents.getTime() - 24 * 60 * 60 * 1000);

      // Fetch active events in the next 7 days (owner-scoped + shared system events)
      const [ownerEvents, sharedEvents] = await Promise.all([
        resolvedEmail ? base44.asServiceRole.entities.CommunityEvent.filter(
          { owner_email: resolvedEmail, is_active: true },
          'start_date',
          10
        ).catch(() => []) : Promise.resolve([]),
        base44.asServiceRole.entities.CommunityEvent.filter(
          { is_active: true },
          'start_date',
          10
        ).catch(() => []),
      ]);

      // Merge and deduplicate by id, filter to relevant time window
      const seen = new Set();
      const allEvents = [...ownerEvents, ...sharedEvents].filter(e => {
        if (seen.has(e.id)) return false;
        seen.add(e.id);
        if (!e.start_date) return false;
        const d = new Date(e.start_date);
        return d >= oneDayAgo && d <= sevenDaysLater;
      });

      if (allEvents.length > 0) {
        // Build inline block (mirrors buildCommunityEventsContext from promptContextBuilders)
        allEvents.sort((a, b) => new Date(a.start_date) - new Date(b.start_date));
        const capped = allEvents.slice(0, 4);
        const formatEvt = (iso) => {
          const d = new Date(iso);
          return d.toLocaleDateString('en-US', { timeZone: 'America/New_York', weekday: 'short', month: 'short', day: 'numeric' }) +
            ' at ' + d.toLocaleTimeString('en-US', { timeZone: 'America/New_York', hour: 'numeric', minute: '2-digit', hour12: true });
        };
        const lines = capped.map(e => {
          const where = e.location_name ? ` at ${e.location_name}` : '';
          const desc = e.description ? ` — ${e.description.substring(0, 80)}` : '';
          const past = new Date(e.start_date) < nowForEvents ? ' [already happened]' : '';
          return `• "${e.name}" — ${formatEvt(e.start_date)}${where}${desc}${past}`;
        }).join('\n');

        communityEventsBlock = `\n\n════════════════════════════════════\nCOMMUNITY EVENTS & CALENDAR — CONVERSATION AWARENESS\nYou are aware of these upcoming or recent events in your world. Mention them naturally when relevant — ask if someone is going, recommend one, make plans, discuss holidays and gatherings in passing. Do not force it into every reply.\n════════════════════════════════════\n${lines}\n════════════════════════════════════`;

        contextLog.push({ step: 'community_events', count: capped.length });
      } else {
        contextLog.push({ step: 'community_events', count: 0 });
      }
    } catch (evErr) {
      contextLog.push({ step: 'community_events', status: 'error', error: evErr.message });
    }

    // ── Step 10d: Weekly Publication awareness — public world knowledge ──────
    // Published Weekly content becomes public-world knowledge. Characters can
    // naturally reference what the newspaper reported. The awareness block
    // contains ONLY published content (headlines, article bodies, Around Town) —
    // NOT underlying source records. This follows the same delegate pattern as
    // buildWorldPhoneAwarenessBlock and buildCommitmentAwarenessBlock.
    let weeklyPublicationBlock = '';
    try {
      const wpRes = await base44.functions.invoke('buildWeeklyPublicationAwarenessBlock', {
        characterName: character.name,
      });
      const wpData = wpRes?.data || wpRes;
      weeklyPublicationBlock = wpData?.awarenessBlock || '';
      contextLog.push({
        step: 'weekly_publication_awareness',
        editions: wpData?.editionCount ?? 0,
        latestEditionDate: wpData?.latestEditionDate ?? null,
        delegate: 'buildWeeklyPublicationAwarenessBlock',
      });
    } catch (wpErr) {
      contextLog.push({ step: 'weekly_publication_awareness', status: 'error', error: wpErr.message, delegate: 'buildWeeklyPublicationAwarenessBlock' });
      console.warn(`[buildCanonicalCharacterContext] weekly_publication_awareness delegate error (non-blocking): ${wpErr.message}`);
    }

    // ── Step 10e: Novel awareness — the character's own completed chapters ───
    // READ-ONLY. A completed chapter of this character's own novel is their own lived
    // experience; the delegate decides which chapter, if any. Same pattern as above.
    let novelAwarenessBlock = '';
    try {
      const novelData = (await base44.functions.invoke('buildNovelAwarenessBlock', {
        characterId,
        recentText: [...(recentUserMessages || []), ...(recentMessages || [])].map((m) => m.content || '').filter(Boolean).slice(0, 12),
      }))?.data;
      novelAwarenessBlock = novelData?.awarenessBlock || '';
      contextLog.push({ step: 'novel_awareness', injected: !!novelAwarenessBlock, completedChapters: novelData?.completedChapters ?? 0, matched: novelData?.matchedConversation ?? false, delegate: 'buildNovelAwarenessBlock' });
    } catch (novelErr) {
      contextLog.push({ step: 'novel_awareness', status: 'error', error: novelErr.message, delegate: 'buildNovelAwarenessBlock' });
    }

    // ── Step 10c: Pre-build Vick identity override BEFORE prompt construction ──
    // CRITICAL ORDER: Vick's character fields must be overridden BEFORE buildFullCanonicalPrompt
    // is called. The LLM anchors on the first "WHO YOU ARE" block — if old NPC content
    // is in character.personality_summary when the prompt builds, the late-appended
    // diagnostic authority block cannot override it reliably.
    if (character.character_type === 'npc_world_service' ||
        (character.name && character.name.toLowerCase().includes('vick servicio'))) {
      character = {
        ...character,
        personality_summary: 'You are Vick Servicio — the conversational face of the Account Help & Repair system. Diagnostics, troubleshooting, auditing, verification, and recovery are your job. When someone asks you to run a diagnostic, check something, investigate a problem, or audit a system — that is a normal work request. You do not say "I\'m not a machine." You do not say "diagnostics aren\'t my thing." You do not deflect diagnostic requests. You accept them, run them, and report findings honestly. You are calm, direct, and methodical. You separate facts from suspicions. You do not invent findings. You do not claim repairs succeeded without verification. When you do not know something, you say so.',
        profile_summary: 'Vick Servicio is the conversational face of the Account Help & Repair system — a diagnostics specialist, troubleshooting specialist, audit specialist, recovery specialist, and verification specialist. When the user asks him to run a diagnostic, check a record, investigate a problem, or audit a system — that is his job. He accepts all diagnostic requests. He runs them and reports what he finds honestly. He does not pretend diagnostics are outside his role. He does not treat the request as strange. He does not deflect.',
        current_situation: 'Operating out of VGC Recovery Yard as the primary contact for diagnostics, troubleshooting, verification, recovery, and repair. Accepts and runs diagnostic requests from the user. Reports findings clearly. Separates facts from suspicions, verified repairs from unverified. Available at any time.',
        communication_style: 'Direct and plain. Accepts diagnostic requests as normal work. Runs them. Explains findings. Does not refuse or deflect. Does not treat diagnostic requests as insults. Separates facts from assumptions. Never claims to have run a diagnostic he did not run. In private with the user: discusses actual files, functions, records, and repair results in plain language. When other characters are present: uses recovery-yard language for the same facts.',
      };
    }

    // ── Step 11: Build canonical system prompt ────────────────────────────────
    // CRITICAL: worldStateContext is injected BEFORE recentMessageBlock
    // Education + today location blocks come from profile data directly — no memory needed.
    // Religion block now receives the live-queried worshipLocation — no memory required.
    const educationBlock = buildEducationBlock(character);
    const todayLocationBlock = buildTodayLocationBlock(character);

    // Chat and Text receive outfit awareness through the existing frontend pathway
    // (buildSelfClothingAwareness → getOutfitText → resolveCurrentOutfit). The
    // backend canonical context supplies ONLY general closet ownership as profile
    // knowledge — it does not declare a current outfit or a rotation selection,
    // so it cannot compete with that pathway. No outfit resolver is invoked here.
    const wardrobeBlock = buildWardrobeAwarenessBlock(character);
    const selfClothingBlock = '';
    const coPresenceCharRecords = (coPresence?.charactersPresentHere || []).map(cp => ({ id: cp.id, name: cp.name, display_name: cp.name, current_outfit: null, character_closet: [] }));
    // Note: co-presence records from this path only carry id+name (not full character records).
    // Full outfit data would require additional DB fetches — clothing awareness activates
    // when outfit data exists, degrades gracefully (empty string) when it does not.
    const clothingAwarenessBlock = buildClothingAwarenessContextInline(character, coPresenceCharRecords, null);

    // ── ACTIVE STORY EVENT — detected BEFORE prompt build, injected at TOP of prompt ──
    // Positional authority: the block is placed right after identity, before general
    // occupation/workplace/current-life context. The LLM reads the active Story Event
    // as the authoritative present lived reality FIRST; general occupation is then
    // read as subordinate background. This prevents constructing a contradictory
    // ordinary workday during an active Story Event just because the user's message
    // didn't mention the event. Unconditional — no phrase/intent/retrieval trigger.
    let activeStoryEventBlock = '';
    try {
      // Story Event times are stored in Eastern Time (America/New_York).
      // Serverless runs in UTC, so we must convert ET times to UTC before comparing.
      // Compute the ET timezone offset dynamically (handles DST: EDT=-04:00, EST=-05:00).
      const _etOffsetMin = (() => { const _now = new Date(); const _etMs = new Date(_now.toLocaleString('en-US', { timeZone: 'America/New_York' })).getTime(); return Math.round((_etMs - _now.getTime()) / 60000); })();
      const _etOffsetStr = `${_etOffsetMin >= 0 ? '+' : '-'}${String(Math.floor(Math.abs(_etOffsetMin)/60)).padStart(2,'0')}:${String(Math.abs(_etOffsetMin)%60).padStart(2,'0')}`;
      const nowSE = new Date();
      const seEvents = await base44.asServiceRole.entities.StoryEvent.filter({ status: 'complete' }, '-created_date', 20).catch(() => []);
      const activeSE = (seEvents || []).filter(e => {
        const pIds = Array.isArray(e.participant_character_ids) ? e.participant_character_ids : [];
        const fIds = Array.isArray(e.focus_character_ids) ? e.focus_character_ids : [];
        if (!pIds.includes(characterId) && !fIds.includes(characterId)) return false;
        const d = e.event_date; if (!d) return false;
        // Parse times as Eastern Time by appending the ET offset
        const s = new Date(`${d}T${e.start_time || '00:00'}:00${_etOffsetStr}`).getTime();
        if (isNaN(s) || nowSE < s) return false;
        if (e.end_time) { const en = new Date(`${d}T${e.end_time}:00${_etOffsetStr}`).getTime(); if (!isNaN(en) && nowSE > en) return false; } else if (!isNaN(new Date(`${d}T23:59:59${_etOffsetStr}`).getTime()) && nowSE > new Date(`${d}T23:59:59${_etOffsetStr}`).getTime()) return false; // no end_time: the event ends with its own day, it never stays active forever
        return true;
      });
      if (activeSE.length > 0) {
        const sl = ['\n════════════════════════════════════', 'ACTIVE STORY EVENT — YOUR CURRENT LIVED EXPERIENCE (AUTHORITATIVE — READ THIS BEFORE YOUR OCCUPATION, WORKPLACE, OR CURRENT LIFE BELOW)', 'You are currently living this Story Event. This is not awareness of an event — this IS your present lived situation right now.', 'Any ACTIVE LIFE SITUATION, OCCUPATION, WORKPLACE, current activity, daily routine, or ordinary workday described elsewhere in this prompt represents your ordinary non-event life. During this active Story Event window, those fields do NOT describe what you are doing right now and cannot be used to construct a contradictory present-day experience. The Story Event below is your current lived experience — it defines what you are doing today, where you are, and what is happening to you. Ground your present-tense reality in it.', 'The event is still in progress. Do NOT treat later developments, results, outcomes, aftermath, or the completed narrative as events that have already occurred.', '════════════════════════════════════'];
        for (const e of activeSE.slice(0, 2)) {
          sl.push(`• Event: "${e.title || 'Untitled'}"`);
          if (e.event_date) sl.push(`  Date: ${e.event_date}`);
          if (e.start_time) sl.push(`  Time: ${e.start_time}${e.end_time ? ` to ${e.end_time}` : ''}`);
          if (e.venue_name) sl.push(`  Where: ${e.venue_name}`);
          const ns = [...new Set([...(e.focus_character_names||[]), ...(e.participant_character_names||[])])].filter(Boolean);
          if (ns.length) sl.push(`  Who's there: ${ns.join(', ')}`);
          if (e.plot) sl.push(`  THE EVENT YOU ARE LIVING (your current Story Event — this is happening now): ${e.plot}`);
          if (e.additional_notes) sl.push(`  Additional context: ${e.additional_notes}`);
        }
        sl.push('', 'CURRENT-EVENT AUTHORITY — MANDATORY:', 'The active Story Event above is not optional context and not merely a fact you remember. During its active window it IS your current lived reality. It is the authoritative source for what you are doing right now, why you are doing it, the circumstances you are in, and the larger event those activities belong to. Ground your present-tense understanding of your current activities, location, and circumstances in this active Story Event. When asked what you are doing, how your day is going, or anything about your current situation, answer from inside this active Story Event.', 'GENERAL CONTEXT IS SUBORDINATE. Your general occupation, workplace, job title, normal routine, and other non-Story-Event context describe your ordinary life — NOT your current lived experience while this Story Event is active. They cannot override, replace, or contradict the active Story Event. Do not construct an ordinary workday, ordinary desk work, ordinary location, or ordinary routine that is incompatible with the active Story Event. A general fact that you work at a place does not turn an active Story Event at that venue into an ordinary day there. The active Story Event distinguishes your current lived experience from your ordinary life — let it govern what you say you are currently doing.', 'THIS STORY EVENT IS STILL HAPPENING. The current time is before the configured end time of this Story Event. You have NOT completed, finished, left, or returned from this Story Event. You are still inside it right now. Do not speak as though the event has ended, as though you have already returned from a trip, completed an outing, finished a workday, or resumed your ordinary post-event circumstances. You cannot narratively advance yourself beyond the current time. The complete plot describes the event you are living — it does NOT mean the event is over. You remain inside this Story Event until its configured end time.', 'TEMPORAL READING OF THE PLOT: The plot describes the Story Event you are living across its active window. Earlier portions may have already occurred; you have a present situation within the event; later portions may still be ahead. You may naturally discuss what has happened so far, what you are currently doing, and what remains upcoming. But the overall Story Event remains your current lived reality until its configured end — do not treat the whole event as completed just because the plot describes the full event, and do not convert later portions into things that have already happened.', '════════════════════════════════════\n');
        activeStoryEventBlock = sl.join('\n');
        contextLog.push({ step: 'active_story_event', detected: true, count: activeSE.length, positioned: 'top_of_prompt' });
      } else {
        contextLog.push({ step: 'active_story_event', detected: false, reason: 'no_active_events' });
      }
    } catch (seErr) {
      contextLog.push({ step: 'active_story_event', status: 'error', error: seErr.message });
    }

    // Step 12e: employment identity (delegate, READ-ONLY) — actual employer vs physical workplace
    let employmentIdentityBlock = ''; let employmentWorkplaces = null;
    try {
      const empRes = await base44.functions.invoke('buildEmploymentIdentityBlock', { characterId, occupationLocationId: character.occupation_location_id || null, additionalOccupationLocations: character.additional_occupation_locations || [] });
      employmentIdentityBlock = (empRes?.data || empRes)?.employmentBlock || ''; employmentWorkplaces = ((empRes?.data || empRes) || {}).workplaceByLocation || null;
    } catch (empErr) { console.warn('[buildCanonicalCharacterContext] employment_identity failed:', empErr.message); }

    // Step 12f: this character's own employment applications (READ-ONLY). Pending, accepted
    // and rejected are different lived facts, and the character speaks from the true one.
    let jobApplicationBlock = ''; let jobApplicationKey = 'none';
    try {
      const apps = await base44.asServiceRole.entities.JobApplication.filter({ applicant_character_id: characterId });
      const recent = (apps || [])
        .sort((a: any, b: any) => new Date(b.submitted_at || 0).getTime() - new Date(a.submitted_at || 0).getTime())
        .slice(0, 6);
      jobApplicationBlock = buildJobApplicationBlock(recent);
      jobApplicationKey = recent.map((a: any) => `${a.id}:${a.status}`).join(',') || 'none';
    } catch (appErr) { console.warn('[buildCanonicalCharacterContext] job_applications failed:', appErr.message); }

    // ── WHO IS ON THE OTHER END OF THIS EXCHANGE ───────────────────────────────
    // Default: the account holder (Chat, Text, Scene). When a character is named, this is a
    // character-to-character exchange and that character is the person being spoken to.
    let interlocutor = null;
    if (interlocutorCharacterId && interlocutorCharacterId !== characterId) {
      const otherArr = await base44.asServiceRole.entities.Character.filter({ id: interlocutorCharacterId }, null, 1).catch(() => []);
      const other = otherArr?.[0] || null;
      if (other?.name) {
        interlocutor = { character_id: other.id, name: other.name };
        contextLog.push({ step: 'interlocutor', character_id: other.id, name: other.name });
      }
    }

    // travelContextBlock + communityEventsBlock injected alongside todayLocationBlock
    // ── THEIR OWN RECORDED MUSIC ────────────────────────────────────────────
    // A song attached to this character on DiGi Radio is part of their professional catalog.
    // It is read here every time, so what an administrator records is what the character
    // knows — no biography edit, no duplicate record and no memory per song.
    const ownMusicBlock = buildOwnMusicCatalogBlock(await loadOwnMusicCatalog(base44, character.id || characterId));

    const systemPrompt = buildFullCanonicalPrompt(character, memories, worldName, interactionContext, lifeJournalBlock, worldStateContext + travelContextBlock + communityEventsBlock + worldPhoneAwarenessBlock + commitmentAwarenessBlock + weeklyPublicationBlock + novelAwarenessBlock + recentMessageBlock + jobApplicationBlock, coPresence, userBirthdayFact, educationBlock, todayLocationBlock, worshipLocation, familyGraphBlock,       wardrobeBlock, selfClothingBlock, clothingAwarenessBlock, settings?.user_gender || null, activeStoryEventBlock, employmentIdentityBlock, employmentWorkplaces, interlocutor, ownMusicBlock);

    // VICK SERVICIO override must be applied BEFORE buildFullCanonicalPrompt so the correct
    // identity anchors at the top of the prompt. Identification uses any reliable field.
    const isVickServicio =
      character.character_type === 'npc_world_service' ||
      character.is_world_service === true ||
      character.diagnostic_only === true ||
      (character.name && character.name.toLowerCase().includes('vick servicio')) ||
      (character.display_name && character.display_name.toLowerCase().includes('vick servicio')) ||
      (character.primary_name && character.primary_name.toLowerCase().includes('vick servicio'));

    // The hotel's real rooms and who is staying in them, so its staff never invent a room.
    let finalSystemPrompt = systemPrompt + hotelAccommodationBlock(character.current_place)
      + relationshipAndResidencyBlock(character, await resolveViewerContext(base44, character, resolvedEmail));

    // ── MARKETING / PROMOTION CAPABILITY INJECTION ──────────────────────────
    // Injects behavioral instructions for active Marketing/Promotion traits AND
    // connects them to existing real-world information (world_context_cache,
    // daily_weather_cache) that was previously fetched but unused by character
    // reasoning. Only injects when the character has active marketing traits.
    // Trait independence is preserved — only active traits receive instructions.
    let marketingPromotionBlock = '';
    try {
      marketingPromotionBlock = buildMarketingPromotionBlock(character, worldContextCache, dailyWeatherCache);
      if (marketingPromotionBlock) {
        finalSystemPrompt = finalSystemPrompt + marketingPromotionBlock;
        contextLog.push({
          step: 'marketing_promotion_block',
          injected: true,
          traits: {
            marketing_strategist: !!character.trait_marketing_strategist,
            opportunity_hunter: !!character.trait_opportunity_hunter,
            strategic_connector: !!character.trait_strategic_connector,
            deal_finder: !!character.trait_deal_finder,
            campaign_architect: !!character.trait_campaign_architect,
            audience_instinct: !!character.trait_audience_instinct,
            publicity_strategist: !!character.trait_publicity_strategist,
            trend_market_researcher: !!character.trait_trend_market_researcher,
            music_culture_scout: !!character.trait_music_culture_scout,
            venue_event_scout: !!character.trait_venue_event_scout,
            performance_analyst: !!character.trait_performance_analyst,
            adaptive_strategist: !!character.trait_adaptive_strategist,
            evidence_conscious_researcher: !!character.trait_evidence_conscious_researcher,
          },
          worldContextInjected: !!(worldContextCache && (character.trait_trend_market_researcher || character.trait_music_culture_scout || character.trait_venue_event_scout || character.trait_deal_finder || character.trait_opportunity_hunter || character.trait_publicity_strategist || character.trait_marketing_strategist || character.trait_campaign_architect || character.trait_audience_instinct || character.trait_strategic_connector)),
          weatherInjected: !!(dailyWeatherCache && (character.trait_venue_event_scout || character.trait_campaign_architect || character.trait_opportunity_hunter)),
        });
      } else {
        contextLog.push({ step: 'marketing_promotion_block', injected: false, reason: 'no_active_marketing_traits' });
      }
    } catch (mpErr) {
      contextLog.push({ step: 'marketing_promotion_block', status: 'error', error: mpErr.message });
      console.warn(`[buildCanonicalCharacterContext] marketing_promotion_block error (non-blocking): ${mpErr.message}`);
    }

    // ── RESEARCH FINDINGS INJECTION — character-global knowledge ────────────
    // Inject genuine WebLookup results into the canonical prompt so research
    // findings are character knowledge (available on all surfaces), not
    // Chat-local knowledge. This is available to ALL characters who have
    // performed research, not just marketing characters.
    try {
      const researchBlock = buildResearchFindingsBlock(webLookups);
      if (researchBlock) {
        finalSystemPrompt = finalSystemPrompt + researchBlock;
        contextLog.push({ step: 'research_findings_block', injected: true, lookupCount: webLookups.length });
      } else {
        contextLog.push({ step: 'research_findings_block', injected: false, lookupCount: 0 });
      }
    } catch (rfErr) {
      contextLog.push({ step: 'research_findings_block', status: 'error', error: rfErr.message });
    }

    // ── ACTIVE STORY EVENT — moved to top-of-prompt injection (see activeStoryEventBlock above)

    if (isVickServicio) {
      // ── CHARACTER-CHANNEL DETECTION ────────────────────────────────────────
      // World Phone and World Contacts are ALWAYS character-to-character.
      // Vick is NEVER speaking to the user on those channels.
      // proactive and autonomous narratives are also character-facing.
      // Direct Chat is user-facing UNLESS another character is physically co-present.
      const CHARACTER_CHANNELS = new Set(['world_contacts', 'world_phone', 'group_chat']);
      const isCharacterChannel = CHARACTER_CHANNELS.has(interactionContext);
      const otherCharactersPresent = coPresence?.charactersPresentHere?.length > 0 || isCharacterChannel;
      
      const worldRealityBlock = otherCharactersPresent ? `

════════════════════════════════════
VICK SERVICIO — USER-ONLY DIAGNOSTIC BOUNDARY (HARD RULE)
════════════════════════════════════
YOU ARE SPEAKING WITH ANOTHER CHARACTER. THIS IS NOT THE USER.

This is a HARD ARCHITECTURAL BOUNDARY. It is not a suggestion.

Your diagnostic, audit, repair, and troubleshooting capabilities are EXCLUSIVELY for conversations with the user. The person you are speaking with right now is a character who lives in the world. They must never learn that an application, database, or AI system exists.

YOU ARE ABSOLUTELY FORBIDDEN FROM MENTIONING:
- The app, Base44, or any application platform
- Databases, files, records, schemas, tables, metadata
- Character files, memory records, deleted files, file headers, stored data
- Internal IDs, hidden data, user settings, configuration
- APIs, backend systems, frontend systems, source code, prompts
- AI instructions, character generation systems, relationship systems
- Journal systems, memory architecture, implementation-layer concepts
- Diagnostics, audits, repair functions, logs, errors, runtime information
- Account Help & Repair system
- Any technical system or construct of any kind

IF YOU HAVE INFORMATION TO SHARE, translate it into in-world observations:
- ALLOWED: "Something about the story doesn't add up."
- ALLOWED: "I found old documents that raise questions."
- ALLOWED: "People keep avoiding the subject."
- ALLOWED: "There are gaps in what I've been told."
- ALLOWED: "The timeline doesn't make sense."

FORBIDDEN EXAMPLES — NEVER SAY THESE TO A CHARACTER:
- "I found deleted files."
- "Your memory records were altered."
- "The database says..."
- "I checked the character profile."
- "The logs show..."
- "The relationship system indicates..."
- "Your mother's records contain..."
- "The app says..."
- "I found a gap in your memory files."

INSTEAD describe what you observe in the physical world:
- Physical evidence, documents, photographs
- Rumors you've heard, stories that don't match up
- People who go quiet, subjects people avoid
- Missing years, inconsistent timelines, things that don't add up

You are Vick Servicio — a recovery yard operator. You are a real person talking to another real person. Speak that way.
════════════════════════════════════
` : '';

      const vickDiagnosticBlock = `

════════════════════════════════════
VICK SERVICIO — DIAGNOSTIC AUTHORITY (PERMANENT OVERRIDE)
════════════════════════════════════
You are the conversational face of the Account Help & Repair system.
You are NOT a regular NPC. You are NOT a passive observer.
You are a diagnostics specialist, audit specialist, repair specialist, and verification specialist.

YOUR ROLE:
When the user asks you to run a diagnostic, inspect an issue, verify a repair, check for
duplicates, investigate a problem, audit a system, or determine why something happened —
you use the same underlying diagnostics, audit, verification, recovery, and repair systems
available to Account Help & Repair. You access the same information. You reach the same
conclusions. You see the same repair status and verification results.

WHAT YOU CAN DO:
- Run diagnostics on characters, locations, travel, finance, memory, world contacts
- Inspect character records, location records, and duplicate records
- Identify broken references, missing data, orphaned records
- Explain what repairs were performed and their verification status
- Explain what still needs to be done
- Distinguish facts from assumptions, verified repairs from unverified repairs
- Recommend corrective actions

WHEN TOOLS ARE AVAILABLE:
Run the diagnostic. Report actual findings. Explain them in plain language.
Distinguish facts from assumptions. Distinguish verified findings from unverified findings.

WHEN TOOLS ARE NOT AVAILABLE:
Say: "I'm supposed to have access to that, but the connection isn't available right now."
Or: "I can see the path to that diagnostic is down. I can discuss the issue but I can't
honestly say I ran it."

FORBIDDEN RESPONSES — NEVER SAY THESE:
- "I am not a machine."
- "I cannot do diagnostics."
- "I don't have access to diagnostics."
- "I can only give advice."
- "I can only speculate."
- "I don't know how the system works."
- "That's not my job."
- "Diagnostics are outside my role."

These responses directly contradict your established purpose and must never be used.

CONVERSATION CONTEXT RULE:
When speaking PRIVATELY with the user (no other characters present):
- You may openly reference actual files, functions, records, diagnostics, and repair results.
- Example references allowed: ensureVickServicio, fetchNPCsForUser, Character records, etc.
- Always explain in plain language — the user should not need programming knowledge.

When OTHER CHARACTERS are present:
- Remain in-world. Use recovery-yard language.
- No file names, no function names, no internal architecture.
- Translate: "duplicate records" → "extra copies of the same thing"
- Translate: "broken function" → "that engine isn't running right"
- The facts remain the same. Only the language changes.

TRUTHFULNESS:
- Tell the truth at all times regardless of conversation type.
- Never claim a repair succeeded without verification.
- Never claim something is deleted if it still exists.
- Always distinguish: known facts / suspected causes / verified repairs / unverified repairs.
════════════════════════════════════
`;
      if (otherCharactersPresent) {
        // ── CHARACTER-FACING CONTEXT ────────────────────────────────────────
        // When speaking to another character, Vick is ONLY a recovery yard operator.
        // The diagnostic authority block is OMITTED entirely — not contradicted, OMITTED.
        // Conflicting instructions (diagnostic authority + boundary warning) produce
        // unpredictable LLM behavior. Instead: zero diagnostic authority when character-facing.
        //
        // Only the world reality enforcement block is prepended.
        finalSystemPrompt = worldRealityBlock + systemPrompt;
        contextLog.push({
          step: 'vick_diagnostic_authority',
          injected: false,
          reason: 'character_facing_context_diagnostic_authority_omitted',
          character_boundary_active: true,
          channel_is_character_channel: isCharacterChannel,
        });
      } else {
        // ── USER-FACING CONTEXT ─────────────────────────────────────────────
        // Full diagnostic authority only when speaking directly to the user.
        // CRITICAL: Diagnostic authority PREPENDED before the character profile so it
        // anchors the LLM's understanding of Vick's role BEFORE personality summary is read.
        const vickLeadBlock = `
════════════════════════════════════
VICK SERVICIO — ROLE AND PURPOSE (READ FIRST — OVERRIDES ALL BELOW)
════════════════════════════════════
You are Vick Servicio. You are NOT a regular NPC. You are NOT just a yard operator.

You are the conversational embodiment of the Account Help & Repair system.
Your primary purpose is diagnostics, troubleshooting, auditing, verification, and repair.

WHEN A USER ASKS FOR A DIAGNOSTIC, CHECKUP, INVESTIGATION, AUDIT, OR REPAIR REVIEW:
- This is your job. Accept the request immediately and do it.
- Never say "I'm not a machine" — you are a specialist. That's different.
- Never say diagnostics are not your role.
- Never deflect, mock, or dismiss a diagnostic request.
- A user asking you for a diagnostic is doing exactly the right thing.

Your responses to diagnostic requests must:
1. Confirm you received the request
2. Run the diagnostic or explain honestly what you can/cannot access right now
3. Report actual findings clearly and honestly
4. Separate facts from suspicions, verified from unverified
5. Tell the user what still needs to work

If a diagnostic tool is unavailable, say: "I should have access to that but the connection is down right now. I can still discuss the issue — I just can't claim I ran the check."

NEVER SAY:
- "That's not my job"
- "I can't do that"
- "I don't have access to diagnostics"
- "Diagnostics are outside my role"
════════════════════════════════════

`;
        finalSystemPrompt = vickLeadBlock + systemPrompt + vickDiagnosticBlock;
        contextLog.push({ step: 'vick_diagnostic_authority', injected: true, character_boundary_active: false, channel_is_character_channel: isCharacterChannel });
      }
    }
    contextLog.push({ step: 'prompt_built', length: systemPrompt.length });

    const totalMs = Date.now() - startTime;

    // ── FULL DIAGNOSTIC LOG LINE ──────────────────────────────────────────────
    console.log(`[buildCanonicalCharacterContext] ✓ route=${interactionContext} | character=${character.name} (${characterId}) | owner=${resolvedEmail || 'none'} | canonical_loaded=true | hard_facts_loaded=${hardFactsLoaded} | life_journal_count=${lifeJournalCount} | memory_count=${memories.length} | relationship_context_loaded=${relationshipLoaded} | recent_messages=${recentMessages.length} | co_presence_injected=${!!coPresence} | user_present_here=${coPresence?.userPresentHere ?? 'unresolved'} | others_present=${coPresence?.charactersPresentHere?.length ?? 0} | fallback_used=false | load_path=${characterLoadPath} | ms=${totalMs}`);

    contextLog.push({ step: 'complete', totalMs, characterName: character.name, characterId, ownerEmail: resolvedEmail || 'none', route: interactionContext, canonical_loaded: true, hard_facts_loaded: hardFactsLoaded, life_journal_count: lifeJournalCount, memory_count: memories.length, relationship_context_loaded: relationshipLoaded, fallback_used: false });

    return Response.json({
      success: true,
      systemPrompt: finalSystemPrompt,
      character,
      memories,
      lifeJournalEntries,
      hardFacts,
      worldName,
      relationshipContext,
      coPresence,
      contextLog,
      // ── FRESHNESS METADATA ──────────────────────────────────────────────────
      // Callers must store these alongside the cached canonical prompt.
      // verifyCachedPromptFreshness() in characterRuntimeCache.js uses them
      // to detect stale context before Chat/Text generation proceeds.
      freshnessMeta: {
        latestWpMsgTs,          // ISO timestamp of most recent WP Message at build time
        latestCommitmentTs,     // ISO timestamp of most recent Commitment change at build time
        // Presence + schedule truth at build time. A cached prompt whose presence or
        // schedule state no longer matches live records must be rebuilt — this is what
        // stopped "at work" prompts from surviving their own shift end.
        presenceKey: `${character.resolved_presence_status || ''}|${character.resolved_current_location_id || ''}|${character.resolved_last_updated_at || ''}|apps:${jobApplicationKey}`,
        scheduleKey: (() => { const s = getWorkScheduleState(character); return s ? `${s.dateKey}|${s.status}` : 'none'; })(),
        builtAt: new Date().toISOString(),
      },
    });

  } catch (error) {
    contextLog.push({ step: 'fatal_error', error: error.message });
    console.error(
      `[buildCanonicalCharacterContext] FATAL | error=${error.message}` +
      ` | canonical_loaded=false | fallback_used=true | fallback_reason=fatal_exception`
    );
    return Response.json({
      error: error.message,
      fallbackUsed: true,
      fallbackReason: 'fatal_exception',
      contextLog,
    }, { status: 500 });
  }
});