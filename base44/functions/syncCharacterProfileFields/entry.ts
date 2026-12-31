import { createClientFromRequest } from 'npm:@base44/sdk@0.8.25';

/**
 * syncCharacterProfileFields
 *
 * A character's birthday establishes their birth year and their chronological age. Those two
 * fields live on the Character record itself, so they are populated there and kept current
 * rather than being worked out on each surface.
 *
 * What this does:
 * - Reads every character, across every account, through pagination.
 * - Works out `birth_year` and `age` from the recorded `birthday`, in America/New_York.
 * - Fills `zodiac_sign` from the birthday only when it is empty — a recorded sign is never
 *   overwritten.
 * - Writes ONLY those fields, as targeted updates. Employment and workplace information is
 *   never read into a payload and never written: the update carries nothing but the fields
 *   that actually differ.
 * - Nothing is invented. A character with no recorded birthday is left exactly as they are,
 *   and an age range is never converted into a birthday or an age.
 *
 * Modes:
 * - `refresh` (the existing daily run): only corrects values that have gone stale, such as a
 *   character whose birthday has passed since the age was last written.
 * - `backfill`: the same correction, reported per character.
 *
 * Callable by an administrator, or with no signed-in user from the app's own scheduled run.
 */
const EASTERN = 'America/New_York';
const PAGE_SIZE = 200;

function easternToday(now = new Date()) {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone: EASTERN,
    year: 'numeric',
    month: 'numeric',
    day: 'numeric',
  }).formatToParts(now);
  const read = (type) => Number(parts.find((part) => part.type === type)?.value || 0);
  return { year: read('year'), month: read('month'), day: read('day') };
}

function parseBirthday(value) {
  if (value === null || value === undefined || value === '') return null;
  const text = String(value).trim();
  const match = text.match(/^(\d{4})-(\d{1,2})-(\d{1,2})/);
  if (match) {
    const year = Number(match[1]);
    const month = Number(match[2]);
    const day = Number(match[3]);
    if (month >= 1 && month <= 12 && day >= 1 && day <= 31) return { year, month, day };
    return null;
  }
  const parsed = new Date(text);
  if (isNaN(parsed.getTime())) return null;
  return { year: parsed.getUTCFullYear(), month: parsed.getUTCMonth() + 1, day: parsed.getUTCDate() };
}

function chronologicalFields(birthday, now) {
  const born = parseBirthday(birthday);
  if (!born) return {};
  const today = easternToday(now);
  let age = today.year - born.year;
  if (today.month < born.month || (today.month === born.month && today.day < born.day)) age -= 1;
  if (age < 0) return { birth_year: born.year };
  return { birth_year: born.year, age };
}

/** The sign a recorded birthday falls in, using the same boundaries the profile displays. */
function zodiacFromBirthday(birthday) {
  const born = parseBirthday(birthday);
  if (!born) return null;
  const { month, day } = born;
  const signs = [
    ['capricorn', 1, 19], ['aquarius', 2, 18], ['pisces', 3, 20], ['aries', 4, 19],
    ['taurus', 5, 20], ['gemini', 6, 20], ['cancer', 7, 22], ['leo', 8, 22],
    ['virgo', 9, 22], ['libra', 10, 22], ['scorpio', 11, 21], ['sagittarius', 12, 21],
  ];
  for (const [sign, m, lastDay] of signs) {
    if (month === m) return day <= lastDay ? sign : signs[(signs.findIndex((s) => s[0] === sign) + 1) % 12][0];
  }
  return 'capricorn';
}

Deno.serve(async (req) => {
  try {
    const base44 = createClientFromRequest(req);

    // Called by the app's own daily run as an administrator, and by an administrator from the
    // app. It is never open to an unauthenticated caller.
    const user = await base44.auth.me();
    if (!user) return Response.json({ error: 'Unauthorized' }, { status: 401 });
    if (user.role !== 'admin') {
      return Response.json({ error: 'Administrator access required' }, { status: 403 });
    }

    const body = await req.json().catch(() => ({}));
    const mode = body?.mode === 'refresh' ? 'refresh' : 'backfill';
    const dryRun = body?.dry_run === true;

    const now = new Date();
    let skip = 0;
    let examined = 0;
    let alreadyAccurate = 0;
    let withoutBirthday = 0;
    const corrected: any[] = [];
    const errors: any[] = [];

    while (true) {
      const page = await base44.asServiceRole.entities.Character
        .filter({}, '-created_date', PAGE_SIZE, skip)
        .catch((err: any) => { errors.push({ page: skip, error: err?.message }); return []; });
      const rows = Array.isArray(page) ? page : (page?.items || []);
      if (rows.length === 0) break;

      for (const character of rows) {
        if (!character?.id) continue;
        examined += 1;

        const desired = chronologicalFields(character.birthday, now);
        if (Object.keys(desired).length === 0) {
          withoutBirthday += 1;
          continue;
        }

        const changes: Record<string, any> = {};
        if (Number(character.birth_year) !== desired.birth_year) changes.birth_year = desired.birth_year;
        if (desired.age !== undefined && Number(character.age) !== desired.age) changes.age = desired.age;

        // A missing sign is established by the birthday. A sign already recorded is kept.
        if (!character.zodiac_sign) {
          const sign = zodiacFromBirthday(character.birthday);
          if (sign) changes.zodiac_sign = sign;
        }

        if (Object.keys(changes).length === 0) {
          alreadyAccurate += 1;
          continue;
        }

        if (!dryRun) {
          const written = await base44.asServiceRole.entities.Character
            .update(character.id, changes)
            .catch((err: any) => { errors.push({ character_id: character.id, name: character.name, error: err?.message }); return null; });
          if (!written) continue;
        }

        corrected.push({
          character_id: character.id,
          name: character.name,
          owner_email: character.owner_email || null,
          birthday: character.birthday,
          ...changes,
        });
      }

      if (rows.length < PAGE_SIZE) break;
      skip += PAGE_SIZE;
    }

    return Response.json({
      success: true,
      mode,
      dry_run: dryRun,
      characters_examined: examined,
      characters_corrected: corrected.length,
      characters_already_accurate: alreadyAccurate,
      characters_without_recorded_birthday: withoutBirthday,
      corrected,
      errors,
    });
  } catch (error: any) {
    console.error('[syncCharacterProfileFields]', error);
    return Response.json({ error: error.message }, { status: 500 });
  }
});