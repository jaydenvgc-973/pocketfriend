/**
 * furnishingCatalog — the furnishing and decoration catalogue used by the interior design
 * experience.
 *
 * One catalogue serves both the actual-space decorating experience and recreational design
 * challenges, so an item chosen in a challenge is the same item a character can buy for a
 * real room.
 *
 * Prices follow the approved direction: realistic but more affordable than retail. The
 * approved range for each item type is the authority, and a style may sit anywhere inside it.
 * A premium style costs more without becoming the standard, so an attractive room is always
 * reachable on a modest budget.
 */

/** Approved price range per item type (USD). These ranges are the pricing authority. */
export const FURNISHING_TYPES = [
  { key: 'sofa', label: 'Sofa', group: 'Seating', min: 250, max: 650, ratio: 2.6, wall: false, essentialFor: ['living', 'lounge'] },
  { key: 'sectional', label: 'Sectional', group: 'Seating', min: 450, max: 950, ratio: 2.1, wall: false, essentialFor: ['living', 'lounge'] },
  { key: 'loveseat', label: 'Loveseat', group: 'Seating', min: 175, max: 400, ratio: 2.0, wall: false, essentialFor: ['living', 'lounge'] },
  { key: 'accent_chair', label: 'Accent chair', group: 'Seating', min: 80, max: 250, ratio: 1.05, wall: false, essentialFor: ['living', 'bedroom', 'office'] },
  { key: 'bed_frame', label: 'Bed frame', group: 'Bedroom', min: 125, max: 350, ratio: 1.6, wall: false, essentialFor: ['bedroom'] },
  { key: 'mattress', label: 'Mattress', group: 'Bedroom', min: 150, max: 450, ratio: 1.7, wall: false, essentialFor: ['bedroom'] },
  { key: 'bedding', label: 'Bedding set', group: 'Bedroom', min: 25, max: 100, ratio: 1.7, wall: false, essentialFor: ['bedroom'] },
  { key: 'dresser', label: 'Dresser', group: 'Bedroom', min: 100, max: 300, ratio: 1.9, wall: false, essentialFor: ['bedroom'] },
  { key: 'nightstand', label: 'Nightstand', group: 'Bedroom', min: 35, max: 100, ratio: 1.0, wall: false, essentialFor: ['bedroom'] },
  { key: 'dining_set', label: 'Dining set', group: 'Dining', min: 200, max: 500, ratio: 1.7, wall: false, essentialFor: ['dining', 'kitchen'] },
  { key: 'coffee_table', label: 'Coffee table', group: 'Living', min: 50, max: 150, ratio: 1.9, wall: false, essentialFor: ['living', 'lounge'] },
  { key: 'entertainment_center', label: 'Entertainment center', group: 'Living', min: 80, max: 250, ratio: 2.2, wall: false, essentialFor: ['living'] },
  { key: 'desk', label: 'Desk', group: 'Work', min: 60, max: 200, ratio: 1.9, wall: false, essentialFor: ['office', 'study'] },
  { key: 'bookshelf', label: 'Bookshelf', group: 'Storage', min: 40, max: 150, ratio: 0.7, wall: false, essentialFor: ['office', 'study', 'living'] },
  { key: 'rug', label: 'Area rug', group: 'Textiles', min: 30, max: 150, ratio: 1.7, wall: false, floorLayer: true, essentialFor: ['living', 'bedroom', 'dining'] },
  { key: 'lighting', label: 'Lighting', group: 'Lighting', min: 15, max: 100, ratio: 0.75, wall: false, essentialFor: ['living', 'bedroom', 'dining'] },
  { key: 'curtains', label: 'Curtains', group: 'Textiles', min: 15, max: 60, ratio: 1.1, wall: true, essentialFor: [] },
  { key: 'artwork', label: 'Artwork', group: 'Decor', min: 15, max: 100, ratio: 1.25, wall: true, essentialFor: [] },
  { key: 'accessory', label: 'Decorative accessory', group: 'Decor', min: 5, max: 50, ratio: 1.1, wall: false, essentialFor: [] },
  { key: 'plant', label: 'Indoor plant', group: 'Decor', min: 10, max: 60, ratio: 0.75, wall: false, essentialFor: [] },
];

/**
 * Design directions. These are available starting points, never restrictions: any colour,
 * finish and item may be combined with any other.
 */
export const DESIGN_STYLES = [
  { key: 'contemporary', label: 'Contemporary', priceFactor: 1.0, palette: ['#f4f4f5', '#a1a1aa', '#3f3f46', '#7c6f64'], character: 'low, clean lines and an uncluttered surface' },
  { key: 'traditional', label: 'Traditional', priceFactor: 1.1, palette: ['#e8dcc8', '#8a6b4f', '#4a3527', '#9c8b6e'], character: 'rolled arms, turned legs and warm wood' },
  { key: 'industrial', label: 'Industrial', priceFactor: 1.0, palette: ['#4b4642', '#6b5b4b', '#2f2b28', '#8a7f72'], character: 'exposed metal, raw edges and dark leather' },
  { key: 'minimalist', label: 'Minimalist', priceFactor: 0.85, palette: ['#fafaf9', '#e7e5e4', '#d6d3d1', '#a8a29e'], character: 'nothing extra, quiet surfaces and soft neutrals' },
  { key: 'bohemian', label: 'Bohemian', priceFactor: 0.9, palette: ['#e0b58a', '#a8553a', '#6f7f5a', '#c9a227'], character: 'layered textiles, warm earth and collected pieces' },
  { key: 'glamorous', label: 'Glamorous', priceFactor: 1.25, palette: ['#2b2b33', '#c9a227', '#7c3f58', '#e6e1d8'], character: 'velvet, brass and a polished sheen' },
  { key: 'rustic', label: 'Rustic', priceFactor: 0.95, palette: ['#b08968', '#7f5539', '#5a3e2b', '#d6c3a5'], character: 'honest timber, woven texture and a lived-in feel' },
  { key: 'mid_century', label: 'Mid-century', priceFactor: 1.05, palette: ['#c1743c', '#3f6b5b', '#e2c48a', '#4a4a4a'], character: 'tapered legs, warm walnut and a saturated accent' },
  { key: 'coastal', label: 'Coastal', priceFactor: 0.95, palette: ['#e9f1f4', '#8fb8c4', '#5b7f8a', '#d8cbb6'], character: 'light linens, driftwood and soft blue' },
];

/** Finishes available on any upholstered or painted piece. */
export const FINISHES = [
  { key: 'linen', label: 'Linen', hex: '#d8d2c4' },
  { key: 'charcoal', label: 'Charcoal', hex: '#3f4147' },
  { key: 'sand', label: 'Sand', hex: '#c9b79c' },
  { key: 'sage', label: 'Sage', hex: '#8b9c86' },
  { key: 'navy', label: 'Navy', hex: '#2f4156' },
  { key: 'rust', label: 'Rust', hex: '#a8553a' },
  { key: 'cream', label: 'Cream', hex: '#efe9dd' },
  { key: 'blush', label: 'Blush', hex: '#d6a9a0' },
  { key: 'walnut', label: 'Walnut', hex: '#6b4a34' },
  { key: 'oak', label: 'Oak', hex: '#b08968' },
  { key: 'black', label: 'Black', hex: '#24242a' },
  { key: 'brass', label: 'Brass', hex: '#c9a227' },
];

const round5 = (n) => Math.round(n / 5) * 5;

/** Deterministic price inside the approved range for that type and style. */
function priceFor(type, style) {
  const raw = type.min + (type.max - type.min) * ((style.priceFactor - 0.8) / 0.5);
  return round5(Math.min(type.max, Math.max(type.min, raw)));
}

/**
 * The catalogue itself: every item type in every design direction, so each style offers
 * affordable pieces across the whole room rather than a single expensive signature piece.
 */
export const FURNISHING_CATALOG = FURNISHING_TYPES.flatMap((type) =>
  DESIGN_STYLES.map((style) => {
    const price = priceFor(type, style);
    return {
      id: `${style.key}:${type.key}`,
      type: type.key,
      name: `${style.label} ${type.label.toLowerCase()}`,
      style: style.key,
      styleLabel: style.label,
      group: type.group,
      price,
      ratio: type.ratio,
      wall: !!type.wall,
      floorLayer: !!type.floorLayer,
      essentialFor: type.essentialFor || [],
      defaultColor: style.palette[1] || '#8b9c86',
      description: `A ${style.label.toLowerCase()} ${type.label.toLowerCase()} — ${style.character}.`,
    };
  })
);

export const catalogById = (id) => FURNISHING_CATALOG.find((i) => i.id === id) || null;

export const itemsForStyle = (styleKey) => FURNISHING_CATALOG.filter((i) => i.style === styleKey);

export const styleByKey = (key) => DESIGN_STYLES.find((s) => s.key === key) || null;

/** Room purposes offered when a room is decorated. Used by the design brief and the judging. */
export const ROOM_PURPOSES = [
  { key: 'living', label: 'Living room' },
  { key: 'bedroom', label: 'Bedroom' },
  { key: 'dining', label: 'Dining room' },
  { key: 'office', label: 'Office or study' },
  { key: 'kitchen', label: 'Kitchen' },
  { key: 'lounge', label: 'Lounge or den' },
];