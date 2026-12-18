import { isServicioHybrid } from "@/lib/servicioHybridClassification";

/**
 * USER WORLD PHONE CONTACT ELIGIBILITY
 *
 * This rule belongs to ONE surface: the User World Phone on the User Profile, and its backend
 * pathway sendUserWorldPhoneMessage. It is passed into the shared contact retrieval as that
 * surface's own eligibility decision, so it never becomes a restriction on the Media Gallery,
 * the Scene Photo Modal, the Regenerate Image Modal, character recognition, image sharing,
 * image generation, Character World Phone, or participation in shared experiences.
 *
 * THE RULE
 * A connection between two Servicio Hybrid characters is a character-level relationship. It
 * does not establish that the two accounts know or communicate with each other, so it does not
 * expand the user's own User World Phone contacts. This holds for every designation, familial
 * connections included.
 *
 * WHAT IT DOES NOT DO
 *  • A Hybrid's connection to any other eligible character type still qualifies.
 *  • Independently established eligibility is untouched.
 *  • No relationship is removed, invalidated or altered: the connection stays exactly as it is,
 *    and the two Hybrids remain able to communicate, develop their relationship and participate
 *    in the wider ecosystem through the pathways that are theirs.
 *
 * HOW CLASSIFICATION IS READ
 * Only from the persisted designations on the resolved character records. Never from a name, a
 * surname, a familial label, a residence or the owning account's administrative authority.
 */

/**
 * The account characters that link to each known contact, from the same established contact
 * graph the shared retrieval walks (fictional_relationships and linked family members).
 */
export function buildLinkingSources(characterRecords = []) {
  const map = new Map();
  const note = (targetId, source) => {
    if (!targetId) return;
    if (!map.has(targetId)) map.set(targetId, []);
    map.get(targetId).push(source);
  };
  (characterRecords || []).forEach((character) => {
    (character?.fictional_relationships || []).forEach((rel) => note(rel?.related_character_id, character));
    (character?.family_members || []).forEach((member) => note(member?.character_id, character));
  });
  return map;
}

/**
 * The eligibility decision handed to loadCrossAccountContacts by the User World Phone.
 * `target` is the resolved contact record; `linkingSources` are the account characters that
 * reference it. A contact qualifies unless it is a Servicio Hybrid reachable only through
 * Servicio Hybrids.
 */
export function isUserWorldPhoneEligible(target, linkingSources = []) {
  if (!target) return false;
  if (!isServicioHybrid(target)) return true;
  return (linkingSources || []).some((source) => !isServicioHybrid(source));
}

/** Convenience for a caller that already holds resolved contacts and the account's characters. */
export function filterUserWorldPhoneContacts(contacts = [], characterRecords = []) {
  const linking = buildLinkingSources(characterRecords);
  return (contacts || []).filter((contact) => isUserWorldPhoneEligible(contact, linking.get(contact.id) || []));
}