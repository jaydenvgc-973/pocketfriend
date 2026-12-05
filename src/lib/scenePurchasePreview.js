/**
 * scenePurchasePreview.js
 *
 * The purchase preview is the person the item is being bought for — not a flat product
 * shot. The recipient is already chosen when this runs, so the image is generated with
 * that person's own reference photos: a character's reference images, or the account
 * holder's own, and the item is shown worn by them.
 */

import { base44 } from "@/api/base44Client";
import { resolveCharacterVisualRefs, resolveUserVisualRefs } from "@/lib/mediaGridIdentityLock";
import { inferPieceType } from "@/lib/scenePurchaseCloset";

/** How much of the body the frame needs for this kind of purchase. */
function wornFocus(itemLabel, isOutfit) {
  if (isOutfit) {
    return {
      framing: "head-to-toe full-body photograph",
      note: "the complete outfit worn together, every piece visible",
    };
  }
  switch (inferPieceType(itemLabel)) {
    case "shoes":
      return { framing: "full-body photograph", note: "the footwear clearly visible and sharply in focus" };
    case "bottom":
      return { framing: "full-body photograph", note: "the trousers or skirt clearly visible and in focus" };
    case "top":
    case "outerwear":
      return { framing: "three-quarter photograph from the waist up", note: "the garment clearly visible and in focus" };
    case "dress":
      return { framing: "head-to-toe full-body photograph", note: "the dress clearly visible and in focus" };
    case "hat":
      return { framing: "head-and-shoulders portrait", note: "the hat clearly visible on their head" };
    case "bag":
      return { framing: "full-body photograph", note: "the bag clearly visible and carried" };
    case "accessories":
      return { framing: "three-quarter photograph", note: "the accessory clearly visible" };
    default:
      return { framing: "full-body photograph", note: "the item clearly visible" };
  }
}

/**
 * Generate the recipient wearing the purchased item.
 *
 * The merchandise is already established: the product card's own image is the authority
 * for what is being bought. It is supplied as a visual reference — the same way the working
 * Try On supplies it — so the garment in this picture is the item that was offered, never a
 * new one invented from its label.
 *
 * @param {object}   args
 * @param {string}   args.itemLabel          what was bought (e.g. "Leather Sneakers")
 * @param {string}   args.itemKind           "outfit" | "item"
 * @param {string}   args.wearerKind         "user" | "character"
 * @param {string}   [args.characterId]      the recipient character, when wearerKind is character
 * @param {string}   args.wearerName         display name used in the prompt
 * @param {string}   [args.userEmail]        account email, when wearerKind is user
 * @param {string}   [args.merchandiseImageUrl] the product card's own image — the exact merchandise
 * @returns {Promise<string>} the generated image URL
 */
export async function generateVehicleSeatPreview({
  vehicleLabel,
  vehicleImageUrl,
  interiorImageUrl,
  occupantKind,
  characterId,
  occupantName,
  userEmail,
}) {
  const name = occupantName || "the person";

  let refs = [];
  let appearanceText = null;
  if (occupantKind === "character" && characterId) {
    const resolved = await resolveCharacterVisualRefs(base44, characterId);
    refs = resolved.refs || [];
    appearanceText = resolved.appearanceText || null;
  } else if (occupantKind === "user") {
    const resolved = await resolveUserVisualRefs(base44, userEmail);
    refs = resolved.refs || [];
  }
  const personRefs = refs.slice(0, 2);

  // The vehicle's own references are the authority for the vehicle: the showroom photograph
  // is this exact car, and the interior photograph (when one exists) is its cabin.
  const vehicleRefs = [vehicleImageUrl, interiorImageUrl]
    .filter((u) => typeof u === "string" && u.trim());

  const refRoles = [
    personRefs.length > 0
      ? `The ${personRefs.length === 1 ? "first reference image is" : `first ${personRefs.length} reference images are`} ${name} — used only for ${name}'s face, hair, skin tone and build.`
      : null,
    vehicleRefs.length > 0
      ? `The remaining reference ${vehicleRefs.length === 1 ? "image is" : "images are"} the vehicle being purchased — the exact make, model, colour and interior. It must stay that same vehicle, never a different or generic car.`
      : null,
  ].filter(Boolean).join(" ");

  const prompt = [
    `Photorealistic photograph of ${name} seated inside ${vehicleLabel || "the vehicle"}, in the passenger compartment.`,
    appearanceText ? `Appearance: ${appearanceText}.` : null,
    `${name} is the exact person in the reference image — same face, hair, skin tone and build, wearing their own current clothing.`,
    vehicleRefs.length > 0
      ? `The vehicle is exactly the one in the reference photographs: identical exterior, colour and interior trim, with its own dashboard, seats, steering wheel and door panels.`
      : `A believable car interior around them, shown from inside the cabin.`,
    `Physically correct seating: ${name} sits upright on a seat, body inside the cabin, hands and arms in natural driving or resting positions, seen from inside the vehicle or through its window.`,
    `⛔ ${name} is never wearing the vehicle, never attached to its exterior, never merged with the bodywork, and never outside the car. No malformed interior, no impossible anatomy.`,
    "Natural daylight, sharp focus, no text, no watermark.",
  ].filter(Boolean).join(" ");

  const allRefs = [...personRefs, ...vehicleRefs];
  const result = await base44.integrations.Core.GenerateImage({
    prompt,
    ...(allRefs.length > 0 ? { existing_image_urls: allRefs } : {}),
  });
  return result.url;
}

export async function generateWornPreview({
  itemLabel,
  itemKind,
  wearerKind,
  characterId,
  wearerName,
  userEmail,
  merchandiseImageUrl,
}) {
  const isOutfit = itemKind === "outfit";
  const { framing, note } = wornFocus(itemLabel, isOutfit);
  const name = wearerName || "the person";

  // The recipient's own likeness, from the app's existing identity resolution.
  let refs = [];
  let appearanceText = null;
  if (wearerKind === "character" && characterId) {
    const resolved = await resolveCharacterVisualRefs(base44, characterId);
    refs = resolved.refs || [];
    appearanceText = resolved.appearanceText || null;
  } else if (wearerKind === "user") {
    const resolved = await resolveUserVisualRefs(base44, userEmail);
    refs = resolved.refs || [];
  }
  const personRefs = refs.slice(0, 2);

  // The merchandise photograph from the product card. It is the authority for the clothing,
  // exactly as it is for Try On — the label alone can never stand in for the actual item.
  const itemRef = typeof merchandiseImageUrl === "string" && merchandiseImageUrl.trim()
    ? merchandiseImageUrl.trim()
    : null;
  const allRefs = itemRef ? [...personRefs, itemRef] : personRefs;

  const refRoles = [
    personRefs.length > 0
      ? `The ${personRefs.length === 1 ? "first reference image is" : `first ${personRefs.length} reference images are`} ${name} — used only for ${name}'s face, hair, skin tone and build.`
      : null,
    itemRef
      ? `The last reference image is the merchandise product photograph — the ${itemLabel} being bought. ${name} wears EXACTLY that ${isOutfit ? "complete outfit, every piece of it together as one look" : "item"}: identical colour, pattern, cut, fabric, material, hardware and every recognizable detail. It is that item, never a different, similar or generic garment. Take no face, hair or body from the product photograph.`
      : null,
    itemRef && isOutfit
      ? `⛔ Every piece of the outfit is kept: nothing is removed, swapped, restyled or reduced to a single garment — shirts, jackets, knitwear, trousers, footwear and included accessories all stay exactly as the product photograph shows them.`
      : itemRef
        ? `Only the ${itemLabel} changes — the rest of ${name}'s own clothing stays as they were already dressed. ⛔ Never replace the item with a different one of the same kind.`
        : null,
  ].filter(Boolean).join(" ");

  const prompt = [
    `Photorealistic ${framing} of ${name}, wearing ${itemLabel}.`,
    appearanceText ? `Appearance: ${appearanceText}.` : null,
    `${name} is the exact person in the reference image — same face, hair, skin tone and build.`,
    `The ${isOutfit ? "outfit" : "item"} is the subject of the photograph: ${note}.`,
    refRoles,
    "Plain neutral studio backdrop, soft even lighting, editorial fashion photography, sharp focus, no text, no watermark.",
  ].filter(Boolean).join(" ");

  const result = await base44.integrations.Core.GenerateImage({
    prompt,
    ...(allRefs.length > 0 ? { existing_image_urls: allRefs } : {}),
  });
  return result.url;
}