/**
 * scenePetAction.js — a pet activity, from the animal's own record to the picture.
 *
 * Every pet activity acts on the animal registered in the actor's Property / Belongings.
 * An owner with no pet is told so and nothing happens. A species-specific activity (Walk
 * Pet) also checks the animal matches and says what they actually have instead. The picture
 * is drawn from that animal's own reference, and the established Social need rises for the
 * person who did it — no new need, no new record, no invented animal.
 */
import { base44 } from "@/api/base44Client";
import {
  loadBelongings, hasPet, petLabel, petMatchesSpecies, petActivityPrompt, buildWalkPetPrompt,
} from "@/lib/ownerBelongings";

export const PET_ACTION_IDS = ["walk_pet", "play_pet", "feed_pet", "talk_pet"];

/**
 * Who is doing it, and which animal is theirs.
 * Returns { blocked: true, missing } for an owner without a pet,
 * { blocked: true, message } for the wrong species, otherwise { blocked: false, pet, ownerName }.
 */
export async function resolvePetAction({ action, actors, fallbackPeople = [], currentUser, displayName }) {
  if (!action || !PET_ACTION_IDS.includes(action.id)) return null;
  const owner = (Array.isArray(actors) && actors.length > 0 ? actors : fallbackPeople)[0] || null;
  const ownerIsUser = !owner || owner.isUser || owner.id === currentUser?.id;
  const record = await loadBelongings(
    currentUser?.email,
    ownerIsUser ? "user" : "character",
    ownerIsUser ? (currentUser?.id || "user") : owner?.id,
  );
  const pet = record?.pet || null;
  const ownerName = ownerIsUser ? displayName : owner?.name;

  if (!hasPet(pet)) {
    return { blocked: true, missing: { kind: "pet", ownerName, isUser: ownerIsUser } };
  }
  if (action.pet_species && !petMatchesSpecies(pet, action.pet_species)) {
    const theirs = pet?.name ? `${petLabel(pet)}, ${pet.name}` : petLabel(pet);
    return {
      blocked: true,
      message: {
        id: `pet_species_${Date.now()}`,
        sender: "narrative",
        content: `${ownerName} doesn't have a ${action.pet_species}. Their pet is ${theirs}.`,
        timestamp: new Date().toISOString(),
      },
    };
  }
  return { blocked: false, pet, ownerName };
}

/**
 * The picture and the Social need. `draw` receives the two extra fields the existing Scenes
 * image call takes, so the same pipeline draws the moment with the animal in it.
 * Returns how many characters had their Social need raised.
 */
export async function drawPetMoment({ action, pet, ownerName, actors, draw }) {
  const prompt = action?.id === "walk_pet"
    ? buildWalkPetPrompt(ownerName, pet)
    : petActivityPrompt({ actionId: action?.id, ownerName, pet });
  draw({
    actionOverridePrompt: prompt,
    extraReferenceImages: pet?.image_url ? [pet.image_url] : [],
  });
  const people = (actors || []).filter((p) => p?.id && !p.isUser);
  await Promise.all(people.map((p) => base44.entities.Character.update(p.id, {
    social_value: Math.min(100, Math.round(Number(p.social_value ?? 65) + 8)),
  }).catch(() => {})));
  return people.length;
}