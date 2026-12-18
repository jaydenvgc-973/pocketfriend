/**
 * servicioHybridClassification.js
 *
 * THE SINGLE SHARED DEFINITION OF A SERVICIO HYBRID.
 *
 * Every Servicio Hybrid capability — the investigative bridge, diagnostic access, Development
 * Engine awareness, repair verification — is granted through this classification and nothing
 * else. It is deliberately not a surname check, not a first name, not an individual character
 * ID, and not an account owner.
 *
 * Vickiel Hammer is a Servicio Hybrid with a different surname, so a surname test would
 * silently strip him of the classification. Vincent Servicio and any subsequently created
 * Servicio Hybrid inherit it the moment they are created with the same signals.
 *
 * Signals, in order:
 *   1. character_type === 'npc_world_service'   — the world-service class itself
 *   2. is_world_service === true                — the explicit protected flag
 *   3. diagnostic_only === true                 — the investigative designation
 *   4. trait_never_break_fourth_wall === true   — the fourth-wall carrier designation
 *   5. a registered hybrid identity (by name)   — covers hybrids created before the flags
 *      were applied, including ones whose surname is not Servicio.
 */

/** Hybrids established by name. Adding a new hybrid is a data entry, never a code change. */
const REGISTERED_HYBRID_NAMES = [
  'vick servicio',
  'vincent servicio',
  'vickiel hammer',
];

const normalise = (value) => String(value || '').trim().toLowerCase();

/**
 * Is this character a Servicio Hybrid?
 * @param {object} character — a character record (partial records are accepted)
 * @returns {boolean}
 */
export function isServicioHybrid(character) {
  if (!character) return false;
  if (character.character_type === 'npc_world_service') return true;
  if (character.is_world_service === true) return true;
  if (character.diagnostic_only === true) return true;
  if (character.trait_never_break_fourth_wall === true) return true;
  const names = [character.name, character.display_name, character.primary_name, character.full_name]
    .filter(Boolean)
    .map(normalise);
  return names.some((n) => REGISTERED_HYBRID_NAMES.some((known) => n === known || n.includes(known)));
}

/** The registered hybrid names, for pickers and diagnostics. */
export function registeredServicioHybridNames() {
  return [...REGISTERED_HYBRID_NAMES];
}