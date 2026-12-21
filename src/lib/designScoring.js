/**
 * designScoring — the automated judging of a room design.
 *
 * 100 points, five criteria of 20, exactly as approved:
 *   Functionality · Colour and material coordination · Furniture arrangement and placement
 *   Fulfilment of the design brief · Creativity and visual balance
 *
 * The scoring reads the design that was actually arranged, never one preferred aesthetic.
 * A minimalist room is not penalised for being minimal and a layered room is not penalised
 * for being layered: the brief decides what a room is meant to be.
 */
import { catalogById, ROOM_PURPOSES } from './furnishingCatalog';

const clamp20 = (n) => Math.max(0, Math.min(20, Math.round(n)));

function placedItems(layers = []) {
  return layers
    .map((l) => ({ ...l, item: catalogById(l.item_id) }))
    .filter((l) => l.item);
}

/** Overlap ratio between two placed rectangles (0 = no overlap, 1 = identical). */
function overlap(a, b) {
  const aw = a.width || 10;
  const ah = a.height || 10;
  const bw = b.width || 10;
  const bh = b.height || 10;
  const dx = Math.abs((a.x || 0) - (b.x || 0));
  const dy = Math.abs((a.y || 0) - (b.y || 0));
  const ox = Math.max(0, (aw + bw) / 2 - dx);
  const oy = Math.max(0, (ah + bh) / 2 - dy);
  const inter = ox * oy;
  const smaller = Math.min(aw * ah, bw * bh) || 1;
  return Math.min(1, inter / smaller);
}

function scoreFunctionality(items, purpose) {
  if (!items.length) return 0;
  const purposeKey = purpose || 'living';
  const needed = items.filter((i) => (i.item.essentialFor || []).includes(purposeKey));
  const coverage = new Set(needed.map((i) => i.item.type)).size;
  // A room is functional when it holds what that room is actually for. Six essential types
  // is a fully furnished room of that purpose; fewer are scored for what is present.
  const base = Math.min(1, coverage / 4) * 16;
  const seating = items.some((i) => ['sofa', 'sectional', 'loveseat', 'accent_chair'].includes(i.item.type));
  const light = items.some((i) => i.item.type === 'lighting');
  return clamp20(base + (seating ? 2 : 0) + (light ? 2 : 0));
}

function scoreCoordination(items) {
  if (!items.length) return 0;
  const colors = new Set(items.map((i) => (i.color || i.item.defaultColor || '').toLowerCase()).filter(Boolean));
  const styles = new Set(items.map((i) => i.item.style));
  // A tight palette reads as intentional; a very wide one reads as unfinished. Deliberate
  // mixing across styles is rewarded rather than punished, so this counts palette only.
  let palette = 20;
  if (colors.size === 1) palette = 14;
  else if (colors.size <= 4) palette = 20;
  else if (colors.size <= 6) palette = 16;
  else palette = 11;
  // Two or three design directions working together is deliberate; nine is noise.
  const styleBonus = styles.size <= 3 ? 0 : styles.size <= 5 ? -2 : -4;
  return clamp20(palette + styleBonus);
}

function scoreArrangement(items) {
  if (!items.length) return 0;
  const floor = items.filter((i) => !i.item.wall);
  let collisions = 0;
  for (let i = 0; i < floor.length; i += 1) {
    for (let j = i + 1; j < floor.length; j += 1) {
      if (overlap(floor[i], floor[j]) > 0.45) collisions += 1;
    }
  }
  const collisionPenalty = Math.min(14, collisions * 3.5);
  const spreadX = floor.length ? Math.max(...floor.map((i) => i.x || 0)) - Math.min(...floor.map((i) => i.x || 0)) : 0;
  const spreadY = floor.length ? Math.max(...floor.map((i) => i.y || 0)) - Math.min(...floor.map((i) => i.y || 0)) : 0;
  // A room arranged in one tight corner is not arranged. Use of the whole floor counts.
  const useOfFloor = Math.min(1, (spreadX / 55) * 0.6 + (spreadY / 40) * 0.4);
  return clamp20(20 * (0.45 + 0.55 * useOfFloor) - collisionPenalty);
}

function scoreBrief(items, brief) {
  if (!brief) return clamp20(items.length ? 14 : 0);
  const requiredStyle = brief.style;
  const requiredTypes = Array.isArray(brief.required_types) ? brief.required_types : [];
  const parts = [];
  if (requiredStyle) {
    const matching = items.filter((i) => i.item.style === requiredStyle).length;
    parts.push(Math.min(1, matching / Math.max(1, Math.ceil(items.length * 0.4))));
  }
  if (requiredTypes.length) {
    const present = new Set(items.map((i) => i.item.type));
    parts.push(requiredTypes.filter((t) => present.has(t)).length / requiredTypes.length);
  }
  if (!parts.length) return clamp20(items.length ? 15 : 0);
  return clamp20((parts.reduce((a, b) => a + b, 0) / parts.length) * 20);
}

function scoreCreativity(items) {
  if (!items.length) return 0;
  const types = new Set(items.map((i) => i.item.type)).size;
  const decor = items.filter((i) => ['artwork', 'accessory', 'plant', 'rug', 'curtains', 'lighting'].includes(i.item.type)).length;
  const variety = Math.min(1, types / 8);
  const finishing = Math.min(1, decor / 4);
  const balance = items.length >= 5 && items.length <= 22 ? 1 : 0.6;
  return clamp20((variety * 0.45 + finishing * 0.4 + balance * 0.15) * 20);
}

/**
 * Judge a room design automatically.
 * @param {{layers:Array, purpose?:string, brief?:object}} design
 */
export function scoreDesign({ layers = [], purpose = 'living', brief = null } = {}) {
  const items = placedItems(layers);
  const criteria = {
    functionality: scoreFunctionality(items, purpose),
    coordination: scoreCoordination(items),
    arrangement: scoreArrangement(items),
    brief: scoreBrief(items, brief),
    creativity: scoreCreativity(items),
  };
  const total = Object.values(criteria).reduce((a, b) => a + b, 0);
  return { criteria, total, itemCount: items.length };
}

/** Combined competition score: character judging 50%, automated judging 50%. */
export function combinedScore(characterScore, automatedScore) {
  if (typeof characterScore !== 'number' && typeof automatedScore !== 'number') return null;
  if (typeof characterScore !== 'number') return Math.round(automatedScore);
  if (typeof automatedScore !== 'number') return Math.round(characterScore);
  return Math.round((characterScore + automatedScore) / 2);
}

export const purposeLabel = (key) => ROOM_PURPOSES.find((p) => p.key === key)?.label || 'Room';