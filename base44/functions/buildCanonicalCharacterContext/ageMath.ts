/**
 * AGE MATH — the app's authoritative age derivation, in Eastern Time.
 *
 * Extracted unchanged from the canonical context service so the file stays within its size
 * limit. Behaviour is identical: an explicit age wins, then the birthday, then the birth year,
 * then the established age range. Used by the age-based communication rules.
 */

export const _etNow = () => new Date(new Date().toLocaleString('en-US', { timeZone: 'America/New_York' }));

export const _dobAge = (c) => { const m = String(c?.birthday || '').match(/^(\d{4})-(\d{2})-(\d{2})/); if (!m) return null; const n = _etNow(); let a = n.getFullYear() - +m[1]; if (n.getMonth() + 1 < +m[2] || (n.getMonth() + 1 === +m[2] && n.getDate() < +m[3])) a--; return a >= 0 && a < 130 ? a : null; };

export function resolveCharacterAge(c) {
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