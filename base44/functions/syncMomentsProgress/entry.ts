import { createClientFromRequest } from 'npm:@base44/sdk@0.8.31';

/**
 * syncMomentsProgress — THE ONE PLACE MOMENTS PROGRESS IS DECIDED.
 *
 * It reads what the account actually did (its messages, reactions, conversations, story
 * events, scene interactions, life events and recorded activities), works out every
 * objective's standing for the period that applies to it, and writes that standing down.
 * Because the standing is stored rather than drawn on a page, an objective advances whether
 * or not the Moments page is open, and a new day or week begins its own standing instead of
 * inheriting the last one.
 *
 * It also records one activity when a call site reports one (a photo reacted to, a court case
 * begun, a song finished), and awards the achievements that belong to those activities.
 *
 * It runs because something happened — an activity was recorded, a message was sent, or the
 * Moments page was opened — and for the account that did it. It never sweeps other accounts.
 *
 * Time is the app's own: America/New_York decides which day and which week an activity
 * belongs to. UTC is never used to place anything.
 *
 * Deno functions deploy independently and cannot import from src/lib, so the objective table
 * below mirrors src/lib/momentsObjectives.js and src/lib/challenges.js. A target changed in
 * one place must be changed in the other.
 */

const ET = 'America/New_York';

// One formatter, built once. Building an Intl formatter per call allocates heavily — reading a
// whole history day by day would exhaust the function's memory.
let DAY_FORMAT = null;
const dayKeyOf = (date) => {
  if (!DAY_FORMAT) {
    DAY_FORMAT = new Intl.DateTimeFormat('en-CA', {
      timeZone: ET, year: 'numeric', month: '2-digit', day: '2-digit',
    });
  }
  return DAY_FORMAT.format(date);
};

/** The ISO week (Monday-based) an Eastern date falls in, as YYYY-Www. */
function weekKeyOf(date) {
  const [y, m, d] = dayKeyOf(date).split('-').map(Number);
  const utc = new Date(Date.UTC(y, m - 1, d));
  const dayNum = utc.getUTCDay() || 7;
  utc.setUTCDate(utc.getUTCDate() + 4 - dayNum);
  const yearStart = new Date(Date.UTC(utc.getUTCFullYear(), 0, 1));
  const week = Math.ceil(((utc.getTime() - yearStart.getTime()) / 86400000 + 1) / 7);
  return `${utc.getUTCFullYear()}-W${String(week).padStart(2, '0')}`;
}

const chunk = (arr, size) => {
  const out = [];
  for (let i = 0; i < arr.length; i += size) out.push(arr.slice(i, i + size));
  return out;
};

// ── OBJECTIVES ───────────────────────────────────────────────────────────────
// Progress Goals — standing goals, measured across the account's own history.
const GOALS = {
  heart_reactions: 2,
  active_convos: 2,
  days_active: 3,
  photos_received: 1,
  unique_chars_chatted: 3,
  laugh_reactions: 1,
  long_convo: 1,
  multi_convo_day: 1,
  fast_reply: 1,
  care_reactions: 1,
  personal_share: 1,
  positive_reactions_5: 5,
  character_photos_detailed: 1,
  characters_2_week: 2,
  unique_chars_4: 4,
  back_forth: 1,
  days_active_5: 5,
  // Explore — each connected to the activity it names.
  story_event_completed: 1,
  court_case_started: 1,
  court_attended: 1,
  work_with_character: 1,
  moved_in: 1,
  first_kiss: 1,
  radio_song_completed: 1,
  tv_watched: 2,
  plane_ride: 1,
  bus_ride: 1,
  community_event_attended: 1,
  app_game_played: 1,
};

// Daily Moves — measured within one Eastern day.
const DAILY = {
  send_5_messages: 5,
  reply_quickly: 1,
  react_to_photos: 3,
  trigger_reactions: 2,
  start_new_convo: 1,
  reconnect: 1,
  active_10_min: 1,
};

// Weekly Arcs — measured within one Eastern week.
const WEEKLY = {
  progress_life_arc: 1,
  multi_storyline: 2,
  heart_reactions_week: 5,
  major_life_event: 1,
  consistent_character: 1,
  repair_conflict: 1,
  before_after: 1,
};

// Playstyles — standing patterns, not limited to a period.
const PLAYSTYLES = {
  chaotic_bad_decision: 1,
  drama_escalate: 1,
  tell_conflicting_stories: 1,
  supportive_only: 1,
  multiple_hearts: 3,
  help_through_crisis: 1,
  strategic_influence: 3,
  prevent_negative: 1,
  balance_conversations: 3,
  emoji_reactions_only: 1,
  intentional_ignore: 1,
  watch_without_input: 1,
};

// The objectives that also exist as achievements: earning the goal earns the achievement.
const OBJECTIVE_ACHIEVEMENTS = new Set([
  'story_event_completed', 'court_case_started', 'court_attended', 'work_with_character',
  'moved_in', 'first_kiss', 'radio_song_completed', 'tv_watched', 'plane_ride', 'bus_ride',
  'community_event_attended', 'app_game_played',
]);

const CONFLICT_STATES = ['irritated', 'defensive', 'angry', 'tense'];
const CALM_STATES = ['calm', 'reflective', 'content'];

const CHAOS_PATTERNS = /just\s+(do\s+it|go\s+for\s+it|say\s+it)|you\s+should\s+(just|totally)\s+(do|say|go|tell)|who\s+cares\s+(what|if)|forget\s+(about\s+)?(them|it|what\s+they\s+think)|live\s+(a\s+little|dangerously)|you\s+only\s+live\s+once/i;
const SUPPORTIVE_PATTERNS = /i('m|\s+am)\s+(here\s+for\s+you|proud\s+of\s+you)|you('re|\s+are)\s+(amazing|incredible|doing\s+great|not\s+alone)|i\s+understand|that\s+means\s+(a\s+lot|everything)|you\s+got\s+this|i\s+hear\s+you|take\s+your\s+time|how\s+are\s+you\s+(feeling|doing)/i;

const at = (m) => new Date(m.created_date || m.timestamp || m.updated_date || 0).getTime();
const reactionsOf = (m) => (Array.isArray(m.reactions) ? m.reactions : []);
const charReactions = (m) => reactionsOf(m).filter((r) => r.reactor_type === 'character');
const userReactions = (m) => reactionsOf(m).filter((r) => r.reactor_type === 'user');

/**
 * Everything the objectives are measured from, worked out once per run.
 */
function buildFacts({ messages, conversations, convoCharacter, activities, achievements, storyEvents, sceneInteractions, lifeEvents, eventParticipations }) {
  const userMsgs = messages.filter((m) => m.sender_type === 'user');
  const charMsgs = messages.filter((m) => m.sender_type === 'character');

  const byConvo = {};
  messages.forEach((m) => {
    if (!m.conversation_id) return;
    (byConvo[m.conversation_id] = byConvo[m.conversation_id] || []).push(m);
  });
  Object.values(byConvo).forEach((list) => list.sort((a, b) => at(a) - at(b)));

  const charOf = (m) => m.character_id || convoCharacter[m.conversation_id] || null;

  // Reactions a character actually gave the account, and hearts in particular.
  const heartsOnUser = userMsgs.reduce(
    (n, m) => n + charReactions(m).filter((r) => r.emoji === '❤️').length, 0,
  );
  const laughsOnUser = userMsgs.filter((m) => charReactions(m).some((r) => r.emoji === '😂')).length;
  const careOnUser = userMsgs.filter((m) => charReactions(m).some((r) => ['💙', '🫶', '🥹'].includes(r.emoji))).length;
  const positiveEmojis = ['❤️', '😂', '🥰', '😍', '🫶', '💙', '✨', '👏'];
  const positiveOnUser = userMsgs.reduce(
    (n, m) => n + charReactions(m).filter((r) => positiveEmojis.includes(r.emoji)).length, 0,
  );

  // A conversation counts when the account has actually spoken in it.
  const spokenConvos = new Set(userMsgs.map((m) => m.conversation_id).filter(Boolean));
  const spokenCharacters = new Set([...spokenConvos].map((id) => convoCharacter[id]).filter(Boolean));

  const daySet = new Set(userMsgs.map((m) => dayKeyOf(new Date(at(m)))));

  // Long conversation and back-and-forth are read from each conversation's own record.
  let longConvo = 0;
  let backAndForth = 0;
  let multiConvoDay = 0;
  const convosPerDay = {};
  Object.values(byConvo).forEach((list) => {
    if (list.length >= 10) longConvo = 1;
    let turns = 0;
    let lastSender = null;
    list.forEach((m) => {
      if (m.sender_type !== lastSender) { turns += 1; lastSender = m.sender_type; }
    });
    if (turns >= 5) backAndForth = 1;
    list.forEach((m) => {
      if (m.sender_type !== 'user') return;
      const d = dayKeyOf(new Date(at(m)));
      (convosPerDay[d] = convosPerDay[d] || new Set()).add(m.conversation_id);
    });
  });
  if (Object.values(convosPerDay).some((s) => s.size >= 2)) multiConvoDay = 1;

  const photosReceived = charMsgs.filter((m) => m.image_url).length;
  const photosDetailed = charMsgs.filter((m) => m.image_url && m.generation_context).length;

  // A reply is fast when the account answered a character within two minutes.
  const fastReply = (() => {
    for (const list of Object.values(byConvo)) {
      for (let i = 0; i < list.length - 1; i += 1) {
        if (list[i].sender_type !== 'character') continue;
        const next = list[i + 1];
        if (next.sender_type !== 'user') continue;
        const gap = at(next) - at(list[i]);
        if (gap > 0 && gap <= 120000) return 1;
      }
    }
    return 0;
  })();

  // A character sharing something personal: a long, considered message.
  const personalShare = charMsgs.some((m) => String(m.content || '').length >= 200) ? 1 : 0;

  // Characters engaged with in the last two weeks.
  const twoWeeksAgo = Date.now() - 14 * 86400000;
  const recentCharacters = new Set(
    userMsgs.filter((m) => at(m) > twoWeeksAgo).map((m) => charOf(m)).filter(Boolean),
  );

  // Signals actually recorded by the app, and their own dates.
  const signalList = activities || [];
  const signalCount = (name) => signalList.filter((a) => a.signal === name).length;
  const signalAny = (name) => signalCount(name) > 0;

  const achievementIds = new Set((achievements || []).map((a) => a.achievement_id));

  // The first time each signal was recorded, so an earned objective carries an honest date.
  const signalFirstAt = {};
  signalList.forEach((a) => {
    const t = new Date(a.occurred_at || a.created_date || 0).getTime();
    if (!signalFirstAt[a.signal] || t < signalFirstAt[a.signal]) signalFirstAt[a.signal] = t;
  });

  const storyEventsForUser = (storyEvents || []).filter((e) => e.status === 'complete');
  const kissInteraction = (sceneInteractions || []).find((i) => String(i.activity || '').toLowerCase() === 'kiss');

  // Standings that do not depend on a period.
  const lifetime = {
    heart_reactions: heartsOnUser,
    active_convos: spokenConvos.size,
    days_active: daySet.size,
    photos_received: photosReceived,
    unique_chars_chatted: spokenCharacters.size,
    laugh_reactions: laughsOnUser,
    long_convo: longConvo,
    multi_convo_day: multiConvoDay,
    fast_reply: fastReply,
    care_reactions: careOnUser,
    personal_share: personalShare,
    positive_reactions_5: positiveOnUser,
    character_photos_detailed: photosDetailed ? 1 : 0,
    characters_2_week: recentCharacters.size,
    unique_chars_4: spokenCharacters.size,
    back_forth: backAndForth,
    days_active_5: daySet.size,
    story_event_completed: storyEventsForUser.length,
    court_case_started: signalCount('court_case_started'),
    court_attended: signalCount('court_attended'),
    work_with_character: signalCount('work_with_character'),
    moved_in: signalCount('moved_in'),
    first_kiss: (signalAny('first_kiss') || !!kissInteraction) ? 1 : 0,
    radio_song_completed: signalCount('radio_song_completed'),
    tv_watched: signalCount('tv_video_completed') * 2 + signalCount('tv_program_completed'),
    plane_ride: signalCount('plane_ride'),
    bus_ride: signalCount('bus_ride'),
    // Attendance is the participation record the app already writes for a character who was
    // really at a community event, or the recorded activity itself.
    community_event_attended: (eventParticipations || []).some((p) => p.event_id)
      ? Math.max(1, signalCount('community_event_attended'))
      : signalCount('community_event_attended'),
    app_game_played: signalCount('app_game_played'),
  };

  // Playstyles: each from the behaviour it describes.
  const supportiveDay = (() => {
    const perDay = {};
    userMsgs.forEach((m) => {
      const d = dayKeyOf(new Date(at(m)));
      (perDay[d] = perDay[d] || []).push(String(m.content || ''));
    });
    return Object.values(perDay).some((texts) =>
      texts.length >= 3
      && texts.every((t) => SUPPORTIVE_PATTERNS.test(t))
      && !texts.some((t) => CHAOS_PATTERNS.test(t)));
  })();

  const crisisSupport = (() => {
    for (const list of Object.values(byConvo)) {
      for (let i = 0; i < list.length - 1; i += 1) {
        const m = list[i];
        if (m.sender_type !== 'character') continue;
        if (!['sad', 'grief', 'distressed', 'defensive'].includes(m.emotional_state)) continue;
        if (list.slice(i + 1).some((n) => n.sender_type === 'user')) return true;
      }
    }
    return false;
  })();

  const stateChanges = new Set(
    charMsgs
      .filter((m) => m.emotional_state && spokenConvos.has(m.conversation_id))
      .map((m) => `${m.conversation_id}::${m.emotional_state}`),
  );

  const ignoredThenElsewhere = (() => {
    for (const [convoId, list] of Object.entries(byConvo)) {
      for (const m of list) {
        if (m.sender_type !== 'character') continue;
        const t = at(m);
        const answered = list.some((n) => n.sender_type === 'user' && at(n) > t && at(n) - t <= 24 * 3600000);
        if (answered) continue;
        const movedOn = userMsgs.some((u) => u.conversation_id !== convoId && at(u) > t && at(u) - t <= 24 * 3600000);
        if (movedOn) return true;
      }
    }
    return false;
  })();

  const dramaDay = (() => {
    const perDay = {};
    charMsgs.filter((m) => CONFLICT_STATES.includes(m.emotional_state)).forEach((m) => {
      const d = dayKeyOf(new Date(at(m)));
      (perDay[d] = perDay[d] || new Set()).add(convoCharacter[m.conversation_id] || m.conversation_id);
    });
    return Object.values(perDay).some((chars) => chars.size >= 2);
  })();

  const reactionOnlyDay = (() => {
    const reactionDays = new Set(signalList
      .filter((a) => a.signal === 'photo_reacted' || a.signal === 'reaction_given')
      .map((a) => dayKeyOf(new Date(a.occurred_at))));
    return [...reactionDays].some((d) => !daySet.has(d));
  })();

  const playstyles = {
    chaotic_bad_decision: (achievementIds.has('bad_influence') || userMsgs.some((m) => CHAOS_PATTERNS.test(String(m.content || '')))) ? 1 : 0,
    drama_escalate: (achievementIds.has('messy') || achievementIds.has('in_the_middle') || dramaDay) ? 1 : 0,
    tell_conflicting_stories: achievementIds.has('he_said_she_said') ? 1 : 0,
    supportive_only: supportiveDay ? 1 : 0,
    multiple_hearts: heartsOnUser,
    help_through_crisis: crisisSupport ? 1 : 0,
    strategic_influence: stateChanges.size,
    prevent_negative: achievementIds.has('voice_of_reason') ? 1 : 0,
    balance_conversations: spokenConvos.size,
    emoji_reactions_only: reactionOnlyDay ? 1 : 0,
    intentional_ignore: ignoredThenElsewhere ? 1 : 0,
    watch_without_input: (signalAny('observe_arc_completed')
      || (sceneInteractions || []).some((i) => i.interaction_source === 'observe')) ? 1 : 0,
  };

  return { lifetime, playstyles, userMsgs, charMsgs, byConvo, charOf, signalFirstAt };
}

/** One Eastern day's Daily Moves, from that day's own messages and activities. */
function computeDaily(facts, day, dayActivities) {
  const { userMsgs, charMsgs, byConvo, charOf } = facts;
  const dayUser = userMsgs.filter((m) => dayKeyOf(new Date(at(m))) === day);
  const dayChar = charMsgs.filter((m) => dayKeyOf(new Date(at(m))) === day);

  const charactersToday = new Set(dayUser.map((m) => charOf(m)).filter(Boolean));

  // ONE PHOTO, ONE REACTION. Reacting to a photo is recorded as its own occurrence, and the
  // photo's message also carries the reaction. Both describe the same act, so the photo's
  // identity decides: a photo already counted from its recorded occurrence is never counted
  // again from its message. An occurrence with no photo identity of its own is still counted
  // once on its own, and a reaction that predates the recording still counts from its message.
  const photoSignals = dayActivities.filter((a) => a.signal === 'photo_reacted');
  const reactedPhotoIds = new Set(photoSignals.map((a) => a.subject_id).filter(Boolean));
  const unidentifiedPhotoSignals = photoSignals.filter((a) => !a.subject_id).length;
  const reactionFallback = dayChar.filter(
    (m) => m.image_url && userReactions(m).length > 0 && !reactedPhotoIds.has(m.id),
  ).length;

  const replyQuickly = (() => {
    for (const list of Object.values(byConvo)) {
      for (let i = 0; i < list.length - 1; i += 1) {
        if (list[i].sender_type !== 'character') continue;
        const next = list[i + 1];
        if (next.sender_type !== 'user') continue;
        if (dayKeyOf(new Date(at(next))) !== day) continue;
        const gap = at(next) - at(list[i]);
        if (gap > 0 && gap <= 120000) return 1;
      }
    }
    return 0;
  })();

  const triggerReactions = dayUser.reduce(
    (n, m) => n + charReactions(m).filter((r) => r.reactor_type === 'character').length, 0,
  );

  // Fresh Start: the first message this account ever sent to that person was today.
  const startNewConvo = (() => {
    const todayConvos = new Set(dayUser.map((m) => m.conversation_id).filter(Boolean));
    return [...todayConvos].some((id) => {
      const earlier = (byConvo[id] || []).some(
        (m) => m.sender_type === 'user' && dayKeyOf(new Date(at(m))) !== day,
      );
      return !earlier;
    }) ? 1 : 0;
  })();

  // Reconnect: spoke to someone again after three quiet days.
  const reconnect = (() => {
    for (const list of Object.values(byConvo)) {
      const mine = list.filter((m) => m.sender_type === 'user');
      for (let i = 1; i < mine.length; i += 1) {
        if (dayKeyOf(new Date(at(mine[i]))) !== day) continue;
        if (at(mine[i]) - at(mine[i - 1]) >= 3 * 86400000) return 1;
      }
    }
    return 0;
  })();

  const activeTenMinutes = (() => {
    if (dayUser.length < 2) return 0;
    const times = dayUser.map(at).sort((a, b) => a - b);
    return times[times.length - 1] - times[0] >= 10 * 60000 ? 1 : 0;
  })();

  return {
    send_5_messages: charactersToday.size,
    reply_quickly: replyQuickly,
    react_to_photos: reactedPhotoIds.size + unidentifiedPhotoSignals + reactionFallback,
    trigger_reactions: triggerReactions,
    start_new_convo: startNewConvo,
    reconnect,
    active_10_min: activeTenMinutes,
  };
}

/** One Eastern week's Weekly Arcs, from that week's own record. */
function computeWeekly(facts, week, weekActivities, storyEvents, lifeEvents, achievements) {
  const { userMsgs, charMsgs, byConvo, charOf } = facts;
  const inWeek = (t) => weekKeyOf(new Date(t)) === week;

  const weekUser = userMsgs.filter((m) => inWeek(at(m)));
  const weekChar = charMsgs.filter((m) => inWeek(at(m)));

  const progressArc = (() => {
    for (const list of Object.values(byConvo)) {
      for (let i = 0; i < list.length - 1; i += 1) {
        if (list[i].sender_type !== 'character' || !list[i].is_narrative) continue;
        if (list.slice(i + 1).some((n) => n.sender_type === 'user')) return 1;
      }
    }
    return 0;
  })();

  const storylineConversations = new Set(
    weekChar.filter((m) => m.is_narrative).map((m) => m.conversation_id).filter(Boolean),
  );
  const storylineEvents = new Set(
    (storyEvents || [])
      .filter((e) => e.status === 'complete' && e.event_date && inWeek(new Date(`${e.event_date}T12:00:00Z`).getTime()))
      .map((e) => e.id),
  );
  const multiStoryline = storylineConversations.size + storylineEvents.size;

  const hearts = weekUser.reduce(
    (n, m) => n + charReactions(m).filter((r) => r.emoji === '❤️').length, 0,
  );

  const majorLifeEvent = (
    storylineEvents.size > 0
    || (lifeEvents || []).some((e) => inWeek(new Date(e.timestamp || e.created_date || 0).getTime())
      && ['life_milestone_event', 'milestone', 'transformation'].includes(e.event_type))
  ) ? 1 : 0;

  const consistentCharacter = (() => {
    const perChar = {};
    weekUser.forEach((m) => {
      const cid = charOf(m);
      if (!cid) return;
      (perChar[cid] = perChar[cid] || new Set()).add(dayKeyOf(new Date(at(m))));
    });
    return Object.values(perChar).some((days) => days.size >= 3) ? 1 : 0;
  })();

  const repairConflict = (() => {
    for (const list of Object.values(byConvo)) {
      let hadConflict = false;
      for (const m of list) {
        if (m.sender_type !== 'character' || !inWeek(at(m))) continue;
        if (CONFLICT_STATES.includes(m.emotional_state)) hadConflict = true;
        else if (hadConflict && CALM_STATES.includes(m.emotional_state)) return 1;
      }
    }
    return 0;
  })();

  const beforeAfter = (
    (lifeEvents || []).some((e) => inWeek(new Date(e.timestamp || e.created_date || 0).getTime())
      && ['transformation', 'growth_event'].includes(e.event_type))
    || (achievements || []).some((a) => a.achievement_id === 'progress_witness'
      && inWeek(new Date(a.unlocked_at || a.created_date || 0).getTime()))
  ) ? 1 : 0;

  return {
    progress_life_arc: progressArc,
    multi_storyline: multiStoryline,
    heart_reactions_week: hearts,
    major_life_event: majorLifeEvent,
    consistent_character: consistentCharacter,
    repair_conflict: repairConflict,
    before_after: beforeAfter,
  };
}

/** The end of a daily or weekly period, so the page can say when it begins again. */
function periodReset(periodKey, kind) {
  if (kind === 'daily') {
    const [y, m, d] = periodKey.split('-').map(Number);
    return new Date(Date.UTC(y, m - 1, d + 1, 5)).toISOString();
  }
  if (kind === 'weekly') {
    const [y, w] = periodKey.split('-W').map(Number);
    const jan4 = new Date(Date.UTC(y, 0, 4));
    const monday = new Date(jan4);
    monday.setUTCDate(jan4.getUTCDate() - ((jan4.getUTCDay() || 7) - 1) + (w - 1) * 7);
    monday.setUTCDate(monday.getUTCDate() + 7);
    return monday.toISOString();
  }
  return null;
}

Deno.serve(async (req) => {
  try {
    const base44 = createClientFromRequest(req);
    const body = await req.json().catch(() => ({}));
    const caller = await base44.auth.me().catch((e) => (e.status === 401 ? null : Promise.reject(e)));

    // ── 1. Record one occurrence, when a call site reports one ────────────────
    // Only the signed-in account's own activity is ever recorded, and only once per
    // occurrence: the dedup key is the occurrence's identity.
    let recorded = false;
    if (caller && body.activity?.signal) {
      const key = String(body.activity.dedup_key || `${body.activity.signal}::${body.activity.subject_id || ''}`);
      const already = await base44.asServiceRole.entities.MomentActivity
        .filter({ owner_email: caller.email, dedup_key: key }, null, 1)
        .catch(() => []);
      if (!already?.[0]) {
        await base44.asServiceRole.entities.MomentActivity.create({
          owner_email: caller.email,
          signal: String(body.activity.signal),
          subject_id: body.activity.subject_id ? String(body.activity.subject_id) : undefined,
          dedup_key: key,
          occurred_at: body.activity.occurred_at || new Date().toISOString(),
          meta: body.activity.meta || undefined,
        });
        recorded = true;
      }
    }

    // ── 2. Whose progress is being read ──────────────────────────────────────
    let targets = [];
    if (body.target_email) {
      // Historical reconciliation touches one account only: an administrator's own.
      if (!caller || caller.role !== 'admin' || caller.email !== body.target_email) {
        return Response.json({ error: 'Historical reconciliation is limited to your own administrator account.' }, { status: 403 });
      }
      targets = [body.target_email];
    } else if (caller) {
      targets = [caller.email];
    } else {
      return Response.json({ error: 'Unauthorized' }, { status: 401 });
    }

    const results = [];
    for (const email of targets) {
      results.push(await syncOne(base44, email, { retroactive: body.retroactive === true }));
    }

    if (targets.length === 1) {
      return Response.json({ success: true, recorded, ...results[0] });
    }
    return Response.json({ success: true, recorded, synced: results.length });
  } catch (error) {
    if (error.status === 429) {
      const { headers } = error.originalError?.response ?? error.response ?? error;
      return Response.json({ error: error.message }, { status: 429, headers: { 'Retry-After': headers?.get?.('retry-after') ?? '60' } });
    }
    return Response.json({ error: error.message }, { status: 500 });
  }
});

/**
 * Read one account's real activity and write down every objective's standing.
 */
async function syncOne(base44, email, { retroactive = false } = {}) {
  const sr = base44.asServiceRole;
  const now = new Date();
  const today = dayKeyOf(now);
  const thisWeek = weekKeyOf(now);

  const conversations = await sr.entities.Conversation.filter({ owner_email: email }, '-last_message_date', 300).catch(() => []);
  const convoCharacter = {};
  (conversations || []).forEach((c) => {
    const id = (c.character_ids || []).find(Boolean) || (c.participant_character_ids || []).find(Boolean);
    if (id) convoCharacter[c.id] = id;
  });

  // The account's own messages, newest first, read from its own conversations.
  const convoIds = (conversations || []).map((c) => c.id).filter(Boolean);
  const messages = [];
  for (const group of chunk(convoIds, 25)) {
    if (messages.length >= 2500) break;
    const page = await sr.entities.Message
      .filter({ conversation_id: { $in: group } }, '-created_date', 400)
      .catch(() => []);
    messages.push(...(page || []));
  }
  messages.sort((a, b) => at(b) - at(a));

  const [activities, achievements, storyEvents, sceneInteractions, characters, eventParticipations] = await Promise.all([
    sr.entities.MomentActivity.filter({ owner_email: email }, '-occurred_at', 500).catch(() => []),
    sr.entities.UserAchievement.filter({ owner_email: email }, '-unlocked_at', 300).catch(() => []),
    sr.entities.StoryEvent.filter({ owner_email: email }, '-event_date', 120).catch(() => []),
    sr.entities.SceneInteraction.filter({ owner_email: email }, '-occurred_at', 200).catch(() => []),
    sr.entities.Character.filter({ owner_email: email }, null, 300).catch(() => []),
    sr.entities.EventParticipation.filter({ owner_email: email }, '-created_date', 200).catch(() => []),
  ]);

  const characterIds = (characters || []).map((c) => c.id).filter(Boolean);
  const lifeEvents = [];
  for (const group of chunk(characterIds, 20)) {
    if (lifeEvents.length >= 500) break;
    const page = await sr.entities.LifeEvent
      .filter({ character_id: { $in: group } }, '-timestamp', 300)
      .catch(() => []);
    lifeEvents.push(...(page || []));
  }

  const facts = buildFacts({
    messages,
    conversations: conversations || [],
    convoCharacter,
    activities: activities || [],
    achievements: achievements || [],
    storyEvents: storyEvents || [],
    sceneInteractions: sceneInteractions || [],
    lifeEvents,
    eventParticipations: eventParticipations || [],
  });

  // ── Current standing, objective by objective ───────────────────────────────
  const rows = [];
  const progressView = {};

  const pushRow = (id, type, periodKey, value, target) => {
    const progress = Math.max(0, Number(value) || 0);
    progressView[id] = {
      progress: Math.min(progress, target),
      raw: progress,
      target,
      completed: progress >= target,
      period_key: periodKey,
    };
    if (progress > 0) {
      rows.push({ challenge_id: id, type, period_key: periodKey, progress, target });
    }
  };

  Object.entries(GOALS).forEach(([id, target]) => pushRow(id, 'goal', 'all', facts.lifetime[id] ?? 0, target));
  Object.entries(PLAYSTYLES).forEach(([id, target]) => pushRow(id, 'playstyle', 'all', facts.playstyles[id] ?? 0, target));

  const todayActivities = (activities || []).filter((a) => dayKeyOf(new Date(a.occurred_at || a.created_date)) === today);
  const daily = computeDaily(facts, today, todayActivities);
  Object.entries(DAILY).forEach(([id, target]) => pushRow(id, 'daily', today, daily[id] ?? 0, target));

  const weekActivities = (activities || []).filter((a) => weekKeyOf(new Date(a.occurred_at || a.created_date)) === thisWeek);
  const weekly = computeWeekly(facts, thisWeek, weekActivities, storyEvents || [], lifeEvents, achievements || []);
  Object.entries(WEEKLY).forEach(([id, target]) => pushRow(id, 'weekly', thisWeek, weekly[id] ?? 0, target));

  // ── Historical periods, when reconciling ──────────────────────────────────
  // A daily or weekly objective is judged inside the day or week it belongs to, so history
  // is honest: a day the account did not meet the requirement stays unmet.
  const historical = [];
  if (retroactive) {
    // EVERY period the account actually left a record in is examined, and every period it did
    // is examined in full — there is no fixed number of days or weeks. An objective completed
    // elsewhere in DigiSideLife (a court case, a finished song, a ride, a story event, a scene,
    // an event the character attended) belongs to its own day and week, and the account is never
    // required to have sent a chat message that day for that work to count. The records that
    // existed before activity tracking did are read directly, so an accomplishment is never
    // treated as unearned merely because the newer tracking has no entry for it.
    const days = new Set();
    const weeks = new Set();
    const notePeriod = (value) => {
      const t = new Date(value || 0).getTime();
      if (!Number.isFinite(t) || t <= 0) return;
      days.add(dayKeyOf(new Date(t)));
      weeks.add(weekKeyOf(new Date(t)));
    };
    facts.userMsgs.forEach((m) => notePeriod(at(m)));
    (activities || []).forEach((a) => notePeriod(a.occurred_at || a.created_date));
    (storyEvents || []).forEach((e) => notePeriod(e.event_date ? `${e.event_date}T12:00:00Z` : e.created_date));
    (lifeEvents || []).forEach((e) => notePeriod(e.timestamp || e.created_date));
    (sceneInteractions || []).forEach((i) => notePeriod(i.occurred_at || i.created_date));
    (eventParticipations || []).forEach((p) => notePeriod(p.participation_date || p.created_date));
    (achievements || []).forEach((a) => notePeriod(a.unlocked_at || a.created_date));

    [...days].forEach((day) => {
      if (day === today) return;
      const dayActivities = (activities || []).filter((a) => dayKeyOf(new Date(a.occurred_at || a.created_date)) === day);
      const d = computeDaily(facts, day, dayActivities);
      Object.entries(DAILY).forEach(([id, target]) => {
        if ((d[id] || 0) >= target) historical.push({ challenge_id: id, type: 'daily', period_key: day, progress: d[id], target });
      });
    });
    [...weeks].forEach((week) => {
      if (week === thisWeek) return;
      const weekActivities = (activities || []).filter((a) => weekKeyOf(new Date(a.occurred_at || a.created_date)) === week);
      const w = computeWeekly(facts, week, weekActivities, storyEvents || [], lifeEvents, achievements || []);
      Object.entries(WEEKLY).forEach(([id, target]) => {
        if ((w[id] || 0) >= target) historical.push({ challenge_id: id, type: 'weekly', period_key: week, progress: w[id], target });
      });
    });
  }

  // ── Write the standing down ───────────────────────────────────────────────
  const existing = await sr.entities.UserChallenge.filter({ owner_email: email }).catch(() => []);
  const byKey = new Map((existing || []).map((r) => [`${r.challenge_id}::${r.period_key || 'all'}`, r]));

  // The date a requirement was first met in its period travels with the standing, so the
  // page can show when it was earned rather than implying it was earned just now.
  Object.entries(progressView).forEach(([id, view]) => {
    const row = byKey.get(`${id}::${view.period_key}`);
    if (row?.completed_at) view.completed_at = row.completed_at;
  });

  const toCreate = [];
  const toUpdate = [];
  [...rows, ...historical].forEach((row) => {
    const key = `${row.challenge_id}::${row.period_key}`;
    const current = byKey.get(key);
    const completed = row.progress >= row.target;
    if (!current) {
      toCreate.push({
        owner_email: email,
        challenge_id: row.challenge_id,
        type: row.type,
        period_key: row.period_key,
        progress: Math.min(row.progress, row.target),
        target: row.target,
        completed,
        started_at: new Date().toISOString(),
        completed_at: completed ? new Date().toISOString() : undefined,
        reset_at: periodReset(row.period_key, row.type) || undefined,
      });
      return;
    }
    // Standing never goes backwards inside a period, and a requirement met once in a
    // period stays met.
    const progress = Math.max(Number(current.progress) || 0, Math.min(row.progress, row.target));
    const stillCompleted = current.completed === true || progress >= row.target;
    const changed = progress !== (Number(current.progress) || 0)
      || stillCompleted !== (current.completed === true)
      || current.owner_email !== email;
    if (changed) {
      toUpdate.push({
        id: current.id,
        owner_email: email,
        progress,
        target: row.target,
        completed: stillCompleted,
        completed_at: current.completed_at || (stillCompleted ? new Date().toISOString() : undefined),
        reset_at: periodReset(row.period_key, row.type) || undefined,
      });
    }
  });

  if (toCreate.length > 0) await sr.entities.UserChallenge.bulkCreate(toCreate).catch(() => {});
  if (toUpdate.length > 0) await sr.entities.UserChallenge.bulkUpdate(toUpdate).catch(() => {});

  // ── The achievements these objectives stand for ───────────────────────────
  // Earned only from activity that actually happened, dated from the first time it did.
  const owned = new Set((achievements || []).map((a) => a.achievement_id));
  const newAchievements = [];
  for (const id of OBJECTIVE_ACHIEVEMENTS) {
    if (owned.has(id)) continue;
    const view = progressView[id];
    if (!view?.completed) continue;
    const firstAt = facts.signalFirstAt[id];
    const unlockedAt = firstAt ? new Date(firstAt).toISOString() : new Date().toISOString();
    newAchievements.push({
      owner_email: email,
      achievement_id: id,
      character_id: undefined,
      character_name: '',
      unlocked_at: unlockedAt,
      tier: 'bronze',
      is_seen: false,
    });
  }
  if (newAchievements.length > 0) await sr.entities.UserAchievement.bulkCreate(newAchievements).catch(() => {});

  return {
    email,
    periods: { today, week: thisWeek },
    progress: progressView,
    achievements_unlocked: newAchievements.map((a) => a.achievement_id),
    rows_written: toCreate.length + toUpdate.length,
    historical_periods: historical.length,
  };
}