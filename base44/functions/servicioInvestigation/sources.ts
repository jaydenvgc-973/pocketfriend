import { describe, stamp, resolveZoneForLocation } from './timeAuthority.ts';

/**
 * servicioInvestigation/sources.ts
 *
 * EVERY DIAGNOSTIC SOURCE THE SERVICIO DIAGNOSTIC TOOL CAN ACTUALLY READ.
 *
 * Each source is a real retrieval against the application's records. Each one is collected in
 * isolation: a source that fails is reported as unavailable, with its error, and the remaining
 * sources still run. A broken component must never disable the investigation of that component.
 *
 * Nothing here is narrated. A source that returns no records says so; it never fills the gap
 * with an assumption.
 */

const BATCH = 100;

// ── TIME AUTHORITY ────────────────────────────────────────────────────────────
// Every timestamp below is shown in the authority that governs the record it belongs to —
// application time, world time, or the real place's own zone — with the raw infrastructure value
// kept beside it. The authority logic itself lives in timeAuthority.ts, so it exists once and
// cannot disagree with the entry point and the report that name the same authorities.
const et = (authority, iso, opts) => describe(authority, iso, opts || { withRaw: true });
const etNow = (authority) => stamp(authority);

function hoursSince(iso) {
  if (!iso) return null;
  const t = new Date(iso).getTime();
  if (Number.isNaN(t)) return null;
  return (Date.now() - t) / 3600000;
}

/** Resolve character records by id in batches of 100, so no lookup is silently truncated. */
export async function resolveCharacters(db, ids) {
  const idsToResolve = [...new Set((ids || []).filter(Boolean))];
  const out = new Map();
  for (let i = 0; i < idsToResolve.length; i += BATCH) {
    const batch = idsToResolve.slice(i, i + BATCH);
    try {
      const rows = await db.entities.Character.filter({ id: { $in: batch } }, null, BATCH);
      for (const row of rows || []) out.set(row.id, row);
    } catch (err) {
      console.warn('[servicioInvestigation] character batch resolution failed: ' + (err && err.message));
    }
  }
  return out;
}

/** Collect one source with full isolation. */
async function collect(def, ctx) {
  try {
    const r = await def.run(ctx);
    const findings = r.findings || [];
    return {
      id: def.id,
      label: def.label,
      status: findings.length ? 'checked' : 'empty',
      findings: findings,
      contradictions: r.contradictions || [],
      restrictions: r.restrictions || [],
      failures: r.failures || [],
      evidence: r.evidence || {},
    };
  } catch (err) {
    return {
      id: def.id,
      label: def.label,
      status: 'unavailable',
      findings: [],
      contradictions: [],
      restrictions: [],
      failures: [def.label + ' could not be read: ' + ((err && err.message) || String(err))],
      error: (err && err.message) || String(err),
    };
  }
}

// ── SOURCE DEFINITIONS ────────────────────────────────────────────────────────

const accountCharacters = {
  id: 'account_characters',
  label: 'Character records and account boundaries',
  run: async ({ db, ownerEmail }) => {
    if (!ownerEmail) {
      return { findings: ['No account in scope: an account-scoped investigation requires a signed-in account.'], failures: ['account scope unavailable'] };
    }
    const chars = await db.entities.Character.filter({ owner_email: ownerEmail }, '-created_date', 300);
    const byType = {};
    let legacy = 0;
    let noLocation = 0;
    for (const c of chars || []) {
      const t = c.character_type || 'legacy_missing_type';
      byType[t] = (byType[t] || 0) + 1;
      if (!c.character_type) legacy += 1;
      if (!c.resolved_current_location_id) noLocation += 1;
    }
    return {
      findings: [
        'Characters on this account: ' + (chars || []).length,
        'By type: ' + (Object.entries(byType).map(([t, n]) => t + '=' + n).join(', ') || 'none'),
        'Legacy records without character_type: ' + legacy + ' (grandfathered, never hidden)',
        'Records without a resolved location: ' + noLocation,
      ],
      evidence: { count: (chars || []).length, byType: byType, legacy: legacy, noLocation: noLocation },
    };
  },
};

const crossAccountContacts = {
  id: 'cross_account_contacts',
  label: 'Established contacts, including cross-account contacts',
  run: async ({ db, ownerEmail, shared }) => {
    if (!ownerEmail) return { findings: ['No account in scope.'] };
    const chars = await db.entities.Character.filter({ owner_email: ownerEmail }, '-created_date', 300);
    const referenced = [];
    for (const c of chars || []) {
      for (const r of c.fictional_relationships || []) if (r && r.related_character_id) referenced.push(r.related_character_id);
      for (const f of c.family_members || []) if (f && f.character_id) referenced.push(f.character_id);
    }
    const resolved = await resolveCharacters(db, referenced);
    const crossAccount = [];
    const accountsById = new Map();
    let dangling = 0;

    for (const c of chars || []) accountsById.set(c.id, ownerEmail);

    for (const id of new Set(referenced)) {
      const other = resolved.get(id);
      if (!other) { dangling += 1; continue; }
      accountsById.set(other.id, other.owner_email || 'unknown');
      if (other.owner_email && other.owner_email !== ownerEmail) crossAccount.push(other);
    }

    const pairs = new Set();
    for (const c of chars || []) {
      for (const r of c.fictional_relationships || []) {
        const other = r && r.related_character_id ? resolved.get(r.related_character_id) : null;
        if (other && other.owner_email && other.owner_email !== ownerEmail) {
          pairs.add([c.id, other.id].sort().join('::'));
        }
      }
    }
    shared.crossAccountPairs = pairs;
    shared.accountsById = accountsById;

    const sample = crossAccount.slice(0, 8).map((c) => c.name + ' (another account)');
    const contradictions = [];
    if (crossAccount.length > 0) {
      contradictions.push(
        'P1: ' + crossAccount.length + ' established cross-account contact(s) exist. This is evidence that character connectivity between accounts was intended, so any failure of cross-account communication is a contradiction to investigate, not a rule to accept.',
      );
    }

    return {
      findings: [
        'Established cross-account contacts: ' + crossAccount.length + ' distinct characters across ' + pairs.size + ' established pair(s)',
        sample.length ? 'Examples: ' + sample.join('; ') : 'No cross-account contacts established for this account.',
        'Relationship entries pointing at a record that does not exist: ' + dangling,
      ],
      contradictions: contradictions,
      evidence: { crossAccountCount: crossAccount.length, pairCount: pairs.size, dangling: dangling },
    };
  },
};

const worldPhoneConnectivity = {
  id: 'world_phone_connectivity',
  label: 'Character World Phone and User World Phone connectivity',
  run: async ({ db, shared }) => {
    const convos = await db.entities.Conversation.filter({ channel: 'world_phone' }, '-last_message_date', 300);
    const since = new Date(Date.now() - 30 * 24 * 3600 * 1000).toISOString();
    const recent = await db.entities.Message.filter(
      { channel: 'world_phone', created_date: { $gte: since } },
      '-created_date', 300,
    );
    const pairs = shared.crossAccountPairs || new Set();
    const accountsById = shared.accountsById || new Map();

    let crossAccountTraffic = 0;
    let unattributed = 0;
    for (const m of recent || []) {
      const a = m.sender_character_id;
      const b = m.receiver_character_id;
      if (!a || !b) { unattributed += 1; continue; }
      const key = [a, b].sort().join('::');
      const accountA = accountsById.get(a);
      const accountB = accountsById.get(b);
      if (pairs.has(key) || (accountA && accountB && accountA !== accountB)) crossAccountTraffic += 1;
    }

    const staleUnanswered = (convos || []).filter((c) => (hoursSince(c.last_message_date) || 0) > 48).length;
    const contradictions = [];
    if (pairs.size > 0 && crossAccountTraffic === 0) {
      contradictions.push(
        'P1: ' + pairs.size + ' established cross-account pair(s) exist, but no cross-account Character World Phone message was recorded in the last 30 days. Established contacts are evidence of intended connectivity, so zero traffic across them is a contradiction to investigate.',
      );
    }

    return {
      findings: [
        'Character World Phone conversations: ' + (convos || []).length,
        'Conversations with no activity for over 48 hours: ' + staleUnanswered,
        'World Phone messages in the last 30 days: ' + (recent || []).length,
        'Of those, involving an established cross-account pair: ' + crossAccountTraffic,
        'Messages missing a sender or receiver character id: ' + unattributed,
        'Character World Phone and User World Phone are separate systems with separate eligibility. A rule applied to one does not govern the other.',
      ],
      contradictions: contradictions,
      evidence: { conversations: (convos || []).length, recentMessages: (recent || []).length, crossAccountTraffic: crossAccountTraffic },
    };
  },
};

const relationshipRecords = {
  id: 'relationship_records',
  label: 'Relationships and familial designations',
  run: async ({ db, ownerEmail }) => {
    if (!ownerEmail) return { findings: ['No account in scope.'] };
    const chars = await db.entities.Character.filter({ owner_email: ownerEmail }, '-created_date', 300);
    let entries = 0;
    let family = 0;
    let designated = 0;
    let missingTarget = 0;
    for (const c of chars || []) {
      for (const r of c.fictional_relationships || []) {
        entries += 1;
        if (r && (r.is_family === true || String(r.relationship_type || '').toLowerCase() === 'family')) family += 1;
        if (r && r.designation) designated += 1;
        if (!r || !r.related_character_id) missingTarget += 1;
      }
    }
    const contradictions = [];
    if (missingTarget > 0) {
      contradictions.push(missingTarget + ' relationship entr(ies) point at no character. A relationship with no target cannot be evaluated and cannot be reported as a working connection.');
    }
    return {
      findings: [
        'Relationship entries across this account: ' + entries,
        'Family entries: ' + family,
        'Entries carrying an explicit designation: ' + designated,
        'Entries with no related_character_id: ' + missingTarget,
        'Each direction is its own judgement. Social Pull, Romantic Interest, Envy and Jealousy are separate dimensions and are never collapsed into one score.',
      ],
      contradictions: contradictions,
      evidence: { entries: entries, family: family, designated: designated, missingTarget: missingTarget },
    };
  },
};

const presenceAndLocation = {
  id: 'presence_and_location',
  label: 'Presence and authoritative location',
  run: async ({ db, ownerEmail, focusCharacterId, authority }) => {
    const query = focusCharacterId ? { id: focusCharacterId } : { owner_email: ownerEmail };
    const chars = await db.entities.Character.filter(query, '-created_date', focusCharacterId ? 1 : 300);
    const byPresence = {};
    let stayLocked = 0;
    let jailed = 0;
    let traveling = 0;
    for (const c of chars || []) {
      const p = c.resolved_presence_status || 'unset';
      byPresence[p] = (byPresence[p] || 0) + 1;
      if (c.presence_stay_lock === true) stayLocked += 1;
      if (c.is_jailed === true) jailed += 1;
      if (c.travel_status && c.travel_status !== 'not_traveling') traveling += 1;
    }
    const focus = focusCharacterId ? (chars || [])[0] : null;
    const findings = [
      'Presence states: ' + (Object.entries(byPresence).map(([p, n]) => p + '=' + n).join(', ') || 'none'),
      'Presence stay locks active: ' + stayLocked,
      'Incarcerated: ' + jailed + ' | travelling: ' + traveling,
    ];
    if (focus) {
      // The clock that governs the place the person is actually in, resolved through the
      // application's own pathway — never assumed to be the account's zone.
      const place = focus.resolved_current_location_id
        ? await resolveZoneForLocation(db, authority, {
          id: focus.resolved_current_location_id,
          name: focus.resolved_current_location_name,
        })
        : null;
      findings.push(
        'Focus character ' + focus.name + ': presence "' + (focus.resolved_presence_status || 'unset') +
        '" at ' + (focus.resolved_current_location_name || 'no resolved location') +
        ' (reason: ' + (focus.resolved_source_reason || 'not recorded') + '), last resolved ' +
        et(authority, focus.resolved_last_updated_at, {
          withRaw: true,
          zone: place ? place.zone : null,
          authorityLabel: place ? place.note : null,
        }),
      );
    }
    return { findings: findings, evidence: { byPresence: byPresence, stayLocked: stayLocked, jailed: jailed, traveling: traveling } };
  },
};

const employmentAndEducation = {
  id: 'employment_and_education',
  label: 'Employment and education',
  run: async ({ db, ownerEmail, focusCharacterId }) => {
    const query = focusCharacterId ? { id: focusCharacterId } : { owner_email: ownerEmail };
    const chars = await db.entities.Character.filter(query, '-created_date', focusCharacterId ? 1 : 300);
    const employed = (chars || []).filter((c) => c.occupation_location_id);
    const enrolled = (chars || []).filter((c) => c.education_location_id);
    const locationIds = [...new Set([...employed, ...enrolled].map((c) => c.occupation_location_id || c.education_location_id).filter(Boolean))];
    const locations = new Map();
    for (let i = 0; i < locationIds.length; i += BATCH) {
      const rows = await db.entities.LocationReference.filter({ id: { $in: locationIds.slice(i, i + BATCH) } }, null, BATCH);
      for (const r of rows || []) locations.set(r.id, r);
    }
    const contradictions = [];
    let mismatches = 0;

    for (const c of employed.slice(0, 10)) {
      const loc = locations.get(c.occupation_location_id);
      if (!loc) {
        mismatches += 1;
        contradictions.push(c.name + ' has occupation_location_id ' + c.occupation_location_id + ' but that location does not exist.');
        continue;
      }
      const workers = loc.worker_character_ids || [];
      if (workers.length > 0 && !workers.includes(c.id)) {
        mismatches += 1;
        contradictions.push(c.name + ' is recorded as working at ' + loc.name + ' but is not listed in that location worker roster.');
      }
    }
    for (const c of enrolled.slice(0, 10)) {
      const loc = locations.get(c.education_location_id);
      if (!loc) {
        mismatches += 1;
        contradictions.push(c.name + ' has education_location_id ' + c.education_location_id + ' but that location does not exist.');
        continue;
      }
      const students = (loc.enrolled_students || []).map((s) => s && s.character_id);
      if (students.length > 0 && !students.includes(c.id)) {
        mismatches += 1;
        contradictions.push(c.name + ' is recorded as enrolled at ' + loc.name + ' but does not appear in that school student roster.');
      }
    }

    return {
      findings: [
        'Characters with an occupation location: ' + employed.length,
        'Characters with an education location: ' + enrolled.length,
        'Roster disagreements found: ' + mismatches,
      ],
      contradictions: contradictions,
      evidence: { employed: employed.length, enrolled: enrolled.length, mismatches: mismatches },
    };
  },
};

const schedulingAndAutomation = {
  id: 'scheduling_and_automation',
  label: 'Scheduling and autonomous processing',
  run: async ({ db, ownerEmail, authority }) => {
    const events = await db.entities.ScheduledEvent.filter({ status: 'pending' }, 'trigger_time', 50);
    const overdue = (events || []).filter((e) => e.trigger_time && new Date(e.trigger_time).getTime() < Date.now() - 15 * 60 * 1000);
    const travel = await db.entities.TravelSession.filter({ route_status: 'in_transit' }, '-created_date', 50);
    const chars = ownerEmail ? await db.entities.Character.filter({ owner_email: ownerEmail }, '-created_date', 300) : [];
    const staleRelocations = (chars || []).filter(
      (c) => c.pending_scheduled_relocation_at && new Date(c.pending_scheduled_relocation_at).getTime() < Date.now() - 15 * 60 * 1000,
    );

    const findings = [
      'Pending scheduled events: ' + (events || []).length + ' (overdue by more than 15 minutes: ' + overdue.length + ')',
      'Travel sessions still in transit: ' + (travel || []).length,
      'Confirmed relocations whose moment has passed without executing: ' + staleRelocations.length,
      'Reference time: ' + etNow(authority),
    ];
    for (const e of overdue.slice(0, 5)) {
      findings.push('Overdue event: ' + (e.description || e.type) + ' was due ' + et(authority, e.trigger_time));
    }

    const failures = [];
    if (overdue.length) {
      failures.push(overdue.length + ' scheduled event(s) are past their due time and still pending. A parked or unscheduled run is a failure of autonomous processing, not an acceptable delay.');
    }
    if (staleRelocations.length) {
      failures.push(staleRelocations.length + ' confirmed relocation(s) passed their scheduled moment without the character moving.');
    }

    return {
      findings: findings,
      failures: failures,
      evidence: { pending: (events || []).length, overdue: overdue.length, inTransit: (travel || []).length, staleRelocations: staleRelocations.length },
    };
  },
};

const failedOperations = {
  id: 'failed_operations',
  label: 'Failed operations and error records',
  run: async ({ db, authority }) => {
    const issues = await db.entities.IssueReport.list('-created_date', 20);
    const violations = await db.entities.TravelViolation.list('-created_date', 20);
    const pendingMsgs = await db.entities.PendingMessage.list('-created_date', 20);
    const stuckPending = (pendingMsgs || []).filter((m) => (hoursSince(m.created_date) || 0) > 1);

    const findings = [
      'Issue reports on file: ' + (issues || []).length,
      'Travel violations on file: ' + (violations || []).length,
      'Pending messages waiting over one hour: ' + stuckPending.length,
    ];
    for (const i of (issues || []).slice(0, 5)) {
      findings.push('Issue report: "' + String(i.title || i.description || 'untitled').slice(0, 120) + '" — ' + et(authority, i.created_date));
    }

    const failures = [];
    if (stuckPending.length) {
      failures.push(stuckPending.length + ' message(s) have been pending for over an hour. A message that never leaves the pending state is a failed operation, not a delay.');
    }

    return {
      findings: findings,
      failures: failures,
      evidence: { issues: (issues || []).length, violations: (violations || []).length, stuckPending: stuckPending.length },
    };
  },
};

const previousInvestigations = {
  id: 'previous_investigations',
  label: 'Previous investigations and repair attempts',
  run: async ({ db, authority }) => {
    const rows = await db.entities.VickInvestigation.list('-created_date', 15);
    if (!rows || rows.length === 0) {
      return { findings: ['No previous investigation records on file. An empty result means none were recorded, not that no investigation ever happened.'] };
    }
    const findings = (rows || []).slice(0, 8).map(
      (r) => '"' + (r.title || 'untitled') + '" — status ' + (r.status || 'unknown') +
        ', findings delivered: ' + (r.findings_delivered === true) + ', started ' + et(authority, r.started_at || r.created_date),
    );
    return { findings: findings, evidence: { count: (rows || []).length } };
  },
};

const implementationRecords = {
  id: 'implementation_records',
  label: 'Implementation history, completion reports and regressions',
  run: async ({ db, authority }) => {
    const rows = await db.entities.ImplementationRecord.list('-recorded_at', 25);
    if (!rows || rows.length === 0) {
      return {
        findings: [
          'No implementation records on file. Records are written prospectively, so this means no change has been recorded since recording began, not that none occurred.',
        ],
      };
    }
    // Each record names what it touched, so an investigation can go straight to the responsible
    // component instead of searching for it.
    const findings = (rows || []).slice(0, 12).map((r) => {
      const fns = (r.affected_function_names || []).slice(0, 4).join(', ');
      const systems = (r.affected_systems || []).slice(0, 3).join(', ');
      return '[' + r.record_type + '] "' + r.title + '" — reported ' + (r.reported_status || 'unknown') +
        ', verified ' + (r.verified_status || 'unverified') + ' (' + et(authority, r.recorded_at || r.created_date) + ')' +
        (fns ? ' | functions: ' + fns : '') +
        (systems ? ' | systems: ' + systems : '') +
        (r.evidence ? ' | evidence: ' + String(r.evidence).slice(0, 140) : '');
    });

    const claimedButUnverified = (rows || []).filter(
      (r) => ['reported_complete', 'reported_fixed'].includes(r.reported_status) &&
        ['unverified', 'verified_still_failing', 'contradicted'].includes(r.verified_status),
    );
    const contradictions = [];
    if (claimedButUnverified.length) {
      contradictions.push(
        'P7: ' + claimedButUnverified.length + ' change(s) were reported complete but are not verified as restored. A completion report is a claim; it does not establish that the functionality works.',
      );
    }
    const restrictions = (rows || [])
      .filter((r) => r.record_type === 'imposed_restriction')
      .map((r) => 'Imposed restriction on record: "' + r.title + '"');

    return {
      findings: findings,
      contradictions: contradictions,
      restrictions: restrictions,
      evidence: {
        count: (rows || []).length,
        claimedButUnverified: claimedButUnverified.length,
        // The records themselves, so a report can link an implementation to the systems and
        // functions it actually touched instead of only quoting its title.
        records: (rows || []).slice(0, 25).map((r) => ({
          title: r.title,
          record_type: r.record_type,
          reported_status: r.reported_status || 'unknown',
          verified_status: r.verified_status || 'unverified',
          affected_systems: r.affected_systems || [],
          affected_function_names: r.affected_function_names || [],
          recorded_at: r.recorded_at || r.created_date || null,
        })),
      },
    };
  },
};

const evaluationLedger = {
  id: 'evaluation_ledger',
  label: 'Relationship evaluation ledger',
  run: async ({ db }) => {
    const recent = await db.entities.RelationshipEvaluationLedger.list('-created_date', 50);
    const pending = (recent || []).filter((r) => r.outcome === 'pending');
    const stalePending = pending.filter((r) => (hoursSince(r.evaluated_at || r.created_date) || 0) > 0.25);

    const findings = [
      'Ledger entries examined: ' + (recent || []).length,
      'Outcome pending: ' + pending.length + ' (older than 15 minutes: ' + stalePending.length + ')',
      'Changed: ' + (recent || []).filter((r) => r.outcome === 'changed').length +
        ' | unchanged: ' + (recent || []).filter((r) => r.outcome === 'unchanged').length,
    ];

    const failures = [];
    if (stalePending.length) {
      failures.push(stalePending.length + ' evaluation claim(s) have been pending for over 15 minutes. A claim left pending is an interrupted evaluation: it must remain completable and must never be treated as a finished judgement.');
    }

    return {
      findings: findings,
      failures: failures,
      evidence: { examined: (recent || []).length, pending: pending.length, stalePending: stalePending.length },
    };
  },
};

const worldState = {
  id: 'world_state',
  label: 'World state and processing positions',
  run: async ({ db }) => {
    const rows = await db.entities.AppWorldState.list(null, 40);
    const cursor = (rows || []).find((r) => r.key === 'world_phone_overdue_scan_cursor');
    const findings = [
      'World state keys on file: ' + (rows || []).length,
      cursor && cursor.value
        ? 'World Phone continuation retrieval position: ' + cursor.value
        : 'World Phone continuation retrieval position: not recorded (the next run restarts from the beginning).',
    ];
    return { findings: findings, evidence: { keys: (rows || []).map((r) => r.key) } };
  },
};

const accountHelpAndRepair = {
  id: 'account_help_and_repair',
  label: 'Settings → Account Help & Repair AI findings',
  run: async ({ db, caller, ownerEmail, authority }) => {
    if (!ownerEmail) {
      return { findings: ['No account in scope: Account Help & Repair is account-scoped and was not examined this pass.'] };
    }
    // READ-ONLY. No repair_action is ever passed, so no repair path in that diagnostic is invoked.
    const invoke = db && db.functions && db.functions.invoke
      ? db.functions.invoke.bind(db.functions)
      : (caller && caller.functions && caller.functions.invoke ? caller.functions.invoke.bind(caller.functions) : null);
    if (!invoke) throw new Error('No client was available to reach the Account Help & Repair diagnostic.');

    const res = await invoke('userAccountDiagnostic', { owner_email: ownerEmail, categories: 'all' });
    const data = (res && res.data) || res || {};
    if (!data || typeof data !== 'object' || !data.findings) {
      throw new Error('Account Help & Repair returned no readable findings.');
    }

    const checks = Object.values(data.findings).flatMap((f) => (f && f.checks) || []);
    const notPassing = checks.filter((c) => c && c.status && c.status !== 'passed');
    const findings = [
      'Account Help & Repair summary: ' + (data.summary || 'no summary returned'),
      'Checks performed: ' + checks.length + ' (not passing: ' + notPassing.length + ')',
      'Its own check time: ' + et(authority, data.checked_at),
    ];
    for (const c of notPassing.slice(0, 10)) {
      findings.push('Not passing: ' + c.check + ' — ' + (c.detail || 'no detail returned'));
    }
    if (data.repair) {
      findings.push('A repair result was present on that record: ' + JSON.stringify(data.repair).slice(0, 200));
    }

    return {
      findings: findings,
      failures: notPassing.length
        ? [notPassing.length + ' Account Help & Repair check(s) are not passing. A failing check is an observed failure, not a cosmetic warning.']
        : [],
      evidence: { checks: checks.length, notPassing: notPassing.length, summary: data.summary || null },
    };
  },
};

export const SOURCE_DEFINITIONS = [
  accountCharacters,
  crossAccountContacts,
  worldPhoneConnectivity,
  relationshipRecords,
  presenceAndLocation,
  employmentAndEducation,
  schedulingAndAutomation,
  failedOperations,
  previousInvestigations,
  implementationRecords,
  evaluationLedger,
  worldState,
  accountHelpAndRepair,
];

/**
 * Run every source in isolation. Ordering matters only in that cross-account contacts are
 * resolved before World Phone traffic uses them; a failure in the first does not stop the second.
 */
export async function runSources(ctx) {
  const results = [];
  for (const def of SOURCE_DEFINITIONS) {
    results.push(await collect(def, ctx));
  }
  return results;
}