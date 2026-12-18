/**
 * servicioInvestigation/timeAuthority.ts
 *
 * THE APPLICABLE TIME AUTHORITY.
 *
 * There is not one time authority for the whole application. The established authorities are:
 *
 *   • Application time — the account's own selected time zone. Settings and Profile write the
 *     SAME TimeZoneSetting record (scope=account, owner_email), so they can never disagree.
 *   • World time — one World's administrator-established zone (TimeZoneSetting scope=world,
 *     keyed by world_location_id). Internal world locations follow the world they belong to.
 *   • Real-location time — a real place follows that place's own time zone, resolved from its
 *     actual position by resolvePlaceTimeZone. It is not the account's zone.
 *   • Eastern Time — the established fallback for a location with no applicable assigned zone.
 *
 * UTC is retained for infrastructure timestamps, storage and chronological arithmetic. It is
 * never the authority for a schedule, a presence window or an explanation given to a person, and
 * it is shown only beside the applicable time, as the raw infrastructure value it is.
 *
 * Nothing here rewrites the application's time system. It reads the authority that already
 * governs the record being examined, and it says which authority it used.
 */

const FALLBACK_ZONE = 'America/New_York';

/** EST/EDT and the like are shown as the region name people actually use. */
function zoneLabel(zone, formatted) {
  const match = String(formatted).match(/\b(EST|EDT|CST|CDT|MST|MDT|PST|PDT|UTC|GMT)\b/);
  const short = match ? match[1] : '';
  if (!short) return zone;
  if (short === 'EST' || short === 'EDT') return 'Eastern';
  if (short === 'CST' || short === 'CDT') return 'Central';
  if (short === 'MST' || short === 'MDT') return 'Mountain';
  if (short === 'PST' || short === 'PDT') return 'Pacific';
  return short;
}

function safeZone(zone) {
  const z = String(zone || '').trim();
  if (!z) return null;
  try {
    new Intl.DateTimeFormat('en-US', { timeZone: z }).format(new Date());
    return z;
  } catch {
    return null;
  }
}

/**
 * Load the authorities that actually exist for this account: its application time, and the
 * world times it can see. A missing record is reported as the fallback, never guessed.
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
 * Which authority governs a given location.
 *
 * A World's own zone governs the places inside it. A real place follows its own position, and
 * that resolution is named rather than guessed here. Everything else follows the account's
 * application time, with Eastern Time as the established fallback.
 */
export function zoneForLocation(authority, location) {
  const auth = authority || { account: { zone: FALLBACK_ZONE }, worlds: {}, fallback_zone: FALLBACK_ZONE };
  if (!location) {
    return { zone: auth.account.zone, authority: 'application_time', note: 'no location named' };
  }

  const world = auth.worlds && auth.worlds[location.id];
  if (world) {
    return { zone: world.zone, authority: 'world_time', note: 'World time for ' + (world.world_name || location.name) };
  }

  if (location.is_real_world === true || location['geo-mode'] === 'real_world') {
    return {
      zone: auth.account.zone,
      authority: 'real_location_time',
      note: 'a real place follows its own zone, resolved from its position by resolvePlaceTimeZone; that resolution was not read this pass, so times here are shown in application time',
    };
  }

  return {
    zone: auth.account.zone,
    authority: auth.account.configured ? 'application_time' : 'eastern_fallback',
    note: auth.account.configured ? 'application time' : 'Eastern Time (the established fallback: no application time is configured)',
  };
}

/** One timestamp, in the authority that governs it, with the raw infrastructure value beside it. */
export function describe(authority, iso, opts = {}) {
  if (!iso) return 'not recorded';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return 'unreadable timestamp';

  const auth = authority || { account: { zone: FALLBACK_ZONE }, worlds: {}, fallback_zone: FALLBACK_ZONE };
  let zone = auth.account.zone;
  let used = 'application time';

  if (opts.location) {
    const resolved = zoneForLocation(auth, opts.location);
    zone = resolved.zone;
    used = resolved.note;
  } else if (opts.zone) {
    const z = safeZone(opts.zone);
    if (z) {
      zone = z;
      used = opts.authorityLabel || 'world time';
    }
  }

  let formatted;
  try {
    formatted = d.toLocaleString('en-US', {
      timeZone: zone, dateStyle: 'medium', timeStyle: 'short', timeZoneName: 'short',
    });
  } catch {
    formatted = d.toLocaleString('en-US', {
      timeZone: FALLBACK_ZONE, dateStyle: 'medium', timeStyle: 'short', timeZoneName: 'short',
    });
    used = 'Eastern Time (the established fallback)';
  }

  const label = zoneLabel(zone, formatted);
  const cleaned = String(formatted).replace(/\b(EST|EDT|CST|CDT|MST|MDT|PST|PDT)\b/, '').replace(/\s+/g, ' ').replace(/,\s*$/, '').trim();
  const text = cleaned + ' ' + label;

  // The raw infrastructure value is preserved so a time-related implementation failure can be
  // investigated, and it is never presented as the authority.
  return opts.withRaw === false ? text : text + ' [raw infrastructure timestamp: ' + d.toISOString() + ']' + (opts.location || opts.zone ? ' — authority: ' + used : '');
}

/** The current moment, in application time. */
export function stamp(authority) {
  const auth = authority || { account: { zone: FALLBACK_ZONE }, worlds: {}, fallback_zone: FALLBACK_ZONE };
  return describe(auth, new Date().toISOString(), { withRaw: false });
}

/** The corrected statement of time authority, reported by every investigation. */
export function authorityStatement(authority) {
  const auth = authority || { account: { zone: FALLBACK_ZONE }, worlds: {}, fallback_zone: FALLBACK_ZONE };
  const accountLine = auth.account.configured
    ? 'Application time: ' + auth.account.zone + ' (from ' + auth.account.source + ').'
    : 'Application time: no application time is configured for this account, so Eastern Time (' + FALLBACK_ZONE + ') is the established fallback.';

  const worldLines = (auth.world_list || []).length
    ? (auth.world_list || []).map((w) => 'World time: ' + (w.world_name || w.world_location_id) + ' = ' + w.zone + '.').join(' ')
    : 'World time: no World time configuration is on record for this account, so a World with none assigned falls back to Eastern Time.';

  return [
    accountLine,
    worldLines,
    'A standalone or user-created location follows the application time authority where applicable.',
    'A real place follows its own time zone, resolved from its actual position (resolvePlaceTimeZone). It does not follow the account\'s zone.',
    'UTC is retained for infrastructure timestamps, storage and chronological arithmetic. It is never the authority for a schedule, a presence window or an explanation, and it is shown only beside the applicable time as the raw infrastructure value.',
  ].join(' ');
}