/**
 * servicioHybridClassification.js
 *
 * THE SINGLE SHARED DEFINITION OF A SERVICIO HYBRID.
 *
 * Eligibility comes from the established persisted designations a character already carries.
 * It is not a surname, not a first name, not a naming convention, not an individual character
 * ID, not an account owner, and not fourth-wall awareness.
 *
 * AUTHORITATIVE SIGNALS (any one of them establishes the classification):
 *   1. servicio_hybrid === true          — the explicit designation, inherited at creation
 *   2. is_world_service === true         — the protected world-service designation
 *   3. diagnostic_only === true          — the investigative designation
 *   4. character_type === 'npc_world_service' — the world-service class
 *
 * Verified against the established hybrids: Vick Servicio and Vincent Servicio carry the
 * world-service designation; Vickiel Hammer carries the investigative designation. None of them
 * depends on a name, so a later hybrid that carries one of these designations is covered the
 * moment it is created, and no existing hybrid loses access.
 *
 * The backend twin lives at buildCanonicalCharacterContext/servicioFoundation.ts and reads the
 * SAME four persisted fields. Neither copy may introduce its own eligibility rule.
 */

const SIGNALS = [
  { key: 'explicit_designation', field: 'servicio_hybrid' },
  { key: 'world_service_flag', field: 'is_world_service' },
  { key: 'diagnostic_designation', field: 'diagnostic_only' },
  { key: 'world_service_type', field: 'character_type' },
];

/**
 * Which established designation makes this character a Servicio Hybrid, or null.
 * @param {object} character — a character record (partial records are accepted)
 * @returns {string|null}
 */
export function servicioHybridSignal(character) {
  if (!character) return null;
  if (character.servicio_hybrid === true) return 'explicit_designation';
  if (character.is_world_service === true) return 'world_service_flag';
  if (character.diagnostic_only === true) return 'diagnostic_designation';
  if (character.character_type === 'npc_world_service') return 'world_service_type';
  return null;
}

/**
 * Is this character a Servicio Hybrid?
 * @param {object} character
 * @returns {boolean}
 */
export function isServicioHybrid(character) {
  return servicioHybridSignal(character) !== null;
}

/** The authoritative signals, for diagnostics and verification. */
export function servicioHybridSignals() {
  return SIGNALS.map((s) => ({ ...s }));
}