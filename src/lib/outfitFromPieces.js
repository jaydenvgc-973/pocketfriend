/**
 * outfitFromPieces
 *
 * One saved outfit built from individual pieces that already exist in a closet.
 *
 * The pieces are only READ: nothing is moved, consumed, renamed or edited, and every piece
 * stays in the Pieces section exactly as it was, available for any other outfit. The new
 * outfit is an ordinary closet outfit — it appears in the Outfits section with its own
 * itemized components and is edited, rotated and worn like any other.
 *
 * Each piece's own description carries its appearance, colours, materials and design, so the
 * outfit text is built from those descriptions rather than from invented garments.
 *
 * The pieces' own photographs travel with the seed as reference_image_urls. They are the
 * primary visual authority for the new outfit's image: the written text supplements them and
 * never substitutes for them.
 */

// Which itemized outfit field a piece's type contributes to. A dress is worn on the torso,
// and accessories (including jewelry, hats and bags) are carried in the accessories field —
// the existing outfit shape, not a new one.
const FIELD_FOR_TYPE = {
  top: 'top',
  bottom: 'bottom',
  shoes: 'shoes',
  outerwear: 'outerwear',
  dress: 'top',
  accessories: 'accessories',
  hat: 'accessories',
  bag: 'accessories',
};

const describePiece = (piece) =>
  String(piece?.description || '').trim() || String(piece?.label || '').trim();

export function buildOutfitSeedFromPieces(pieces = []) {
  const fields = { top: [], bottom: [], shoes: [], outerwear: [], accessories: [] };
  const allDescriptions = [];

  for (const piece of pieces) {
    const text = describePiece(piece);
    if (!text) continue;
    const field = FIELD_FOR_TYPE[piece.piece_type] || 'accessories';
    if (!fields[field].includes(text)) fields[field].push(text);
    if (!allDescriptions.includes(text)) allDescriptions.push(text);
  }

  const label = pieces
    .map((p) => String(p?.label || '').trim())
    .filter(Boolean)
    .slice(0, 3)
    .join(' + ');

  return {
    label: label || 'New outfit',
    category: 'daily_casual',
    // The selected pieces' own photographs, in the order they were chosen.
    reference_image_urls: pieces
      .map((p) => String(p?.image_url || '').trim())
      .filter(Boolean),
    top: fields.top.join('; '),
    bottom: fields.bottom.join('; '),
    shoes: fields.shoes.join('; '),
    outerwear: fields.outerwear.join('; '),
    accessories: fields.accessories.join('; '),
    full_description: allDescriptions.join(', '),
  };
}