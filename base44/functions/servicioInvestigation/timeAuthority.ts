/**
 * servicioInvestigation/timeAuthority.ts
 *
 * THE APPLICABLE TIME AUTHORITY — one module, used by every investigative source, the report
 * and the entry point, so no part of an investigation can disagree about which clock it used.
 *
 * The established authorities are:
 *
 *   • Application time — the account's own selected zone. Settings and Profile write the SAME
 *     TimeZoneSetting record (scope=account, owner_email), so they can never disagree.
 *   • World time — one World's administrator-established zone (TimeZoneSetting scope=world,
 *     keyed by world_location_id). A place inside a World follows that World's authority.
 *   • Real-location time — a real place follows the zone resolved for that place through the
 *     application's existing pathway (resolvePlaceTimeZone), from its actual position.
 *   • Eastern Time — the established fallback where no applicable authority is assigned.
 *
 * UTC is retained for infrastructure timestamps, storage and chronological arithmetic. It is
 * never the authority for a schedule, a presence window or an explanation, and it is shown only
 * beside the applicable time as the raw infrastructure value it is.
 *
 * Nothing here rewrites the application's time system. It reads the authority that already
 * governs the record being examined, and it says which authority it used.
 */

const FALLBACK_ZONE = 'America/New_York';

/** A zone is usable only when the runtime can actually format in it. */
function safeZone(zone) {
  const z = String(zone || '').trim();
  if (!z) return null;
  try {
    new Intl.DateTimeFormat('en-US', { timeZone: z }).format(new Date());
    return z;
  } catch (err) {
    return null;
  }
}

/**
 * Format one instant in one zone.
 *
 * dateStyle/timeStyle may NOT be combined with timeZoneName — that combination throws. The date
 * and time are formatted with explicit fields, and the zone abbreviation is read separately from
 * formatToParts, which is the supported way to obtain it.
 */
function formatIn(zone, date) {
  const text = new Intl.DateTimeFormat('en-US', {
    timeZone: zone,
    year: 'numeric',
    month: 'short',
    day: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
  }).format(date);

  let abbr = '';
  try {
    const part = new Intl.DateTimeFormat('en-US', { timeZone: zone, timeZoneName: 'short' })
      .formatToParts(date)
      .find((p) => p.type === 'timeZoneName');
    abbr = part ? part.value : '';
  } catch (err) {
    abbr = '';
  }
  return { text, abbr };
}

/** EST/EDT and the like are shown as the region name people actually use. */
function zoneLabel(zone, abbr) {
  if (abbr === 'EST' || abbr === 'EDT') return 'Eastern';
  if (abbr === 'CST' || abbr === 'CDT') return 'Central';
  if (abbr === 'MST' || abbr === 'MDT') return 'Mountain';
  if (abbr === 'PST' || abbr === 'PDT') return 'Pacific';
  if (abbr) return abbr;
  return zone;
}

const EMPTY_AUTHORITY = {
  fallback_zone: FALLBACK_ZONE,
  account: { zone: FALLBACK_ZONE, source: 'fallback', configured: false },
  worlds: {},
  world_list: [],
  read_errors: [],
};

function authorityOf(authority) {
  return authority && authority.account ? authority : EMPTY_AUTHORITY;
}

/**
 * Load the authorities that actually exist: this account's application time, and the world
 * times on record. A read that fails is recorded as a read failure — it is never reported as
 * proof that no authority exists.
 */
export async function loadTimeAuthority(db, ownerEmail) {
  const out = {
    fallback_zone: FALLBACK_ZONE,
    account: { zone: FALLBACK_ZONE, source: 'fallback', configured: false },
    worlds: {},
    world_list: [],
    read_errors: [],
  };

  try {
    const rows = await db.entities.TimeZoneSetting.filter(
      ownerEmail ? { scope: 'account', owner_email: ownerEmail } : { scope: 'account' },
      '-updated_date', 5,
    );
    const row = (rows || [])[0];
    const zone = row ? safeZone(row.time_zone) : null;
    if (zone) {
      out.account = {
        zone,
        source: 'TimeZoneSetting scope=account (Settings and Profile)',
        configured: true,
      };
    }
  } catch (err) {
    out.read_errors.push('application time could not be read: ' + ((err && err.message) || String(err)));
  }

  try {
    const rows = await db.entities.TimeZoneSetting.filter({ scope: 'world' }, '-updated_date', 100);
    for (const row of rows || []) {
      const zone = safeZone(row.time_zone);
      if (!row.world_location_id || !zone) continue;
      out.worlds[row.world_location_id] = {
        zone,
        world_name: row.world_name || '',
        source: 'TimeZoneSetting scope=world',
      };
      out.world_list.push({
        world_location_id: row.world_location_id,
        world_name: row.world_name || '',
        zone,
      });
    }
  } catch (err) {
    out.read_errors.push('world times could not be read: ' + ((err && err.message) || String(err)));
  }

  return out;
}

/**
 * The clock that governs one place, resolved through the application's own pathway.
 *
 * resolvePlaceTimeZone already answers this in the established order — World Time for a World,
 * the place's own zone, then the owning account's Application Time — and it reports which of
 * those answered. That source is what decides the authority named here: an answer that came
 * from the owning account is reported as application time, never described as the real place's
 * own geographical zone.
 */
export async function resolveZoneForLocation(db, authority, location) {
  const auth = authorityOf(authority);
  if (!location || !location.id) {
    return {
      zone: auth.account.zone,
      authority: auth.account.configured ? 'application_time' : 'eastern_fallback',
      note: auth.account.configured
        ? 'application time (' + auth.account.zone + ')'
        : 'Eastern Time (the established fallback: no application time is configured)',
      resolved: false,
    };
  }

  // A World's own zone, when this place is itself a configured World.
  const world = auth.worlds && auth.worlds[location.id];
  if (world) {
    return {
      zone: world.zone,
      authority: 'world_time',
      note: 'World time for ' + (world.world_name || location.name || location.id) + ' (' + world.zone + ')',
      resolved: true,
    };
  }

  let answer = null;
  let failure = null;
  try {
    const invoke = db && db.functions && db.functions.invoke ? db.functions.invoke.bind(db.functions) : null;
    if (invoke) {
      const res = await invoke('resolvePlaceTimeZone', { location_id: location.id });
      answer = (res && res.data) || res || null;
    }
  } catch (err) {
    failure = (err && err.message) || String(err);
  }

  const zone = answer ? safeZone(answer.time_zone) : null;
  const source = answer ? String(answer.source || '') : '';

  if (zone && source === 'world') {
    return { zone, authority: 'world_time', note: 'World time for ' + (location.name || location.id) + ' (' + zone + ')', resolved: true };
  }
  if (zone && source === 'location') {
    const real = location.is_real_world === true || location['geo-mode'] === 'real_world';
    return {
      zone,
      authority: real ? 'real_location_time' : 'location_time',
      note: (real ? "this real place's own zone" : "this place's own zone") + ' (' + zone + ')',
      resolved: true,
    };
  }
  if (zone && source === 'owner_account') {
    return {
      zone,
      authority: 'application_time',
      note: "the owning account's application time (" + zone + '), which is what resolvePlaceTimeZone answered for this place',
      resolved: true,
    };
  }

  // The authoritative value could not be read. That is not the same as no authority existing.
  const unavailable = failure || (answer ? 'resolvePlaceTimeZone returned no zone for this place' : 'no client was available to resolve this place');
  return {
    zone: auth.account.zone,
    authority: 'unavailable',
    note: 'the authority for this place could not be read (' + unavailable + '), so times here are shown in application time and are not established as this place\'s own',
    resolved: false,
    unavailable: true,
  };
}

/** Synchronous view of the loaded authority, for callers that already hold a resolved zone. */
export function zoneForLocation(authority, location) {
  const auth = authorityOf(authority);
  if (!location || !location.id) {
    return {
      zone: auth.account.zone,
      authority: auth.account.configured ? 'application_time' : 'eastern_fallback',
      note: auth.account.configured ? 'application time' : 'Eastern Time (the established fallback)',
    };
  }
  const world = auth.worlds && auth.worlds[location.id];
  if (world) {
    return { zone: world.zone, authority: 'world_time', note: 'World time for ' + (world.world_name || location.name) };
  }
  return {
    zone: auth.account.zone,
    authority: auth.account.configured ? 'application_time' : 'eastern_fallback',
    note: auth.account.configured
      ? 'application time (the place\'s own authority was not resolved this pass)'
      : 'Eastern Time (the established fallback)',
  };
}

/** One timestamp, in the authority that governs it, with the raw infrastructure value beside it. */
export function describe(authority, iso, opts) {
  const o = opts || {};
  if (!iso) return 'not recorded';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return 'unreadable timestamp';

  const auth = authorityOf(authority);
  let zone = auth.account.zone;
  let used = auth.account.configured
    ? 'application time (' + auth.account.zone + ')'
    : 'Eastern Time (the established fallback)';

  if (o.location) {
    const resolved = zoneForLocation(auth, o.location);
    zone = resolved.zone;
    used = resolved.note;
  }
  if (o.zone) {
    const z = safeZone(o.zone);
    if (z) {
      zone = z;
      used = o.authorityLabel || 'world time (' + z + ')';
    }
  }

  let formatted;
  try {
    formatted = formatIn(zone, d);
  } catch (err) {
    // The fallback uses the same valid field set — it must not repeat the failure.
    try {
      formatted = formatIn(FALLBACK_ZONE, d);
      used = 'Eastern Time (the established fallback: ' + zone + ' could not be formatted)';
    } catch (inner) {
      return 'unreadable timestamp';
    }
  }

  const label = zoneLabel(zone, formatted.abbr);
  const text = formatted.text.replace(/\s+/g, ' ').trim() + ' ' + label;
  return o.withRaw === false
    ? text
    : text + ' [raw infrastructure timestamp: ' + d.toISOString() + ']' + (o.location || o.zone ? ' — authority: ' + used : '');
}

/** The current moment, in the applicable authority. */
export function stamp(authority) {
  return describe(authority, new Date().toISOString(), { withRaw: false });
}

/** The statement of time authority that every investigation reports. */
export function authorityStatement(authority) {
  const auth = authorityOf(authority);
  const accountLine = auth.account.configured
    ? 'Application time: ' + auth.account.zone + ' (from ' + auth.account.source + ').'
    : 'Application time: no application time is configured for this account, so Eastern Time (' + FALLBACK_ZONE + ') is the established fallback.';

  const worldLines = (auth.world_list || []).length
    ? (auth.world_list || []).map((w) => 'World time: ' + (w.world_name || w.world_location_id) + ' = ' + w.zone + '.').join(' ')
    : 'World time: no World time configuration is on record for this account, so a World with none assigned falls back to Eastern Time.';

  const lines = [
    accountLine,
    worldLines,
    'A place inside a World follows that World\'s established time authority.',
    'A standalone or user-created place follows the applicable application time authority.',
    'A real place follows the zone resolved for it from its actual position through resolvePlaceTimeZone; an answer that came from the owning account is reported as application time, never as the real place\'s own zone.',
    'A time value that could not be read is reported as unavailable, never as proof that no authority exists.',
    'UTC is retained for infrastructure timestamps, storage and chronological arithmetic. It is never the authority for a schedule, a presence window or an explanation, and it is shown only beside the applicable time as the raw infrastructure value.',
  ];

  if ((auth.read_errors || []).length) {
    lines.push('Time authority read failures this pass: ' + auth.read_errors.join(' | '));
  }
  return lines.join(' ');
}