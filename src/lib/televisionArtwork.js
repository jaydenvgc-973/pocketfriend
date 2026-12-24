/**
 * televisionArtwork — the channel's own artwork.
 *
 * Each category of programming has one fixed, representative image, so DiGi TV reads as a
 * television service rather than a list of labels. The artwork is a property of the channel,
 * never a stand-in for a specific program's own imagery: a program's card uses a still from
 * that program itself wherever the broadcast has one.
 */

export const CATEGORY_ARTWORK = {
  weekly_broadcast: "https://media.base44.com/images/public/69bfd8da2f47364437a2deaa/552e69dddadde5c1d7b96aa88b96dfc9_generated_image.png",
  talk_show: "https://media.base44.com/images/public/69bfd8da2f47364437a2deaa/8873e60a539233e67833606f686e1550_generated_image.png",
  interview: "https://media.base44.com/images/public/69bfd8da2f47364437a2deaa/12042bf060e77761509c29dffebca947_generated_image.png",
  lifestyle: "https://media.base44.com/images/public/69bfd8da2f47364437a2deaa/d2fd3f716b2d3ee81ccbe5849501b1e7_generated_image.png",
  sports: "https://media.base44.com/images/public/69bfd8da2f47364437a2deaa/77aadb89610f521d3ebbea97bfa8d276_generated_image.png",
  talent_show: "https://media.base44.com/images/public/69bfd8da2f47364437a2deaa/178b38c50323fe1b59f0ad149870ed1c_generated_image.png",
  community: "https://media.base44.com/images/public/69bfd8da2f47364437a2deaa/178b38c50323fe1b59f0ad149870ed1c_generated_image.png",
};

export function categoryArtwork(kind) {
  return CATEGORY_ARTWORK[kind] || CATEGORY_ARTWORK.talk_show;
}

/**
 * The still that represents one specific program.
 *
 * A real frame from the broadcast is always preferred — a content segment before the opening
 * title card, so a card shows the program's actual subject rather than its logo card. Only a
 * program that carries no imagery of its own at all falls back to its category's artwork.
 */
export function programThumbnail(program) {
  const segments = program?.segments || [];
  const content = segments.find((s) => s.image_url && s.kind !== "title_card" && s.kind !== "sign_off");
  const anyFrame = content || segments.find((s) => s.image_url);
  return anyFrame?.image_url || categoryArtwork(program?.kind);
}