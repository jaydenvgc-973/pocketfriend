/**
 * zoneMaps — the named-zone tables used by generateImageAsync's zone resolution.
 *
 * Extracted verbatim from entry.ts so the generator file stays within the platform's
 * editable size. Pure data: no reads, no writes, no side effects.
 */

// ── NAMED ZONE ALIAS MAP ──────────────────────────────────────────────────────
// Authority: aliases only resolve zones INSIDE the current location.
// Aliases are full multi-word identifiers — never generic single-word tokens.
// Order: most-specific alias first so "employee lounge" matches before "lounge" alone.
export const ZONE_ALIAS_MAP = [
  { aliases: ['vip section', 'vip lounge', 'vip area', 'bottle service area', 'private lounge', 'vip room'], zone: 'vip section' },
  { aliases: ['employee lounge', 'staff lounge', 'break room', 'employee break room', 'staff break room', 'breakroom'], zone: 'employee lounge' },
  { aliases: ['den', 'family room', 'sitting room', 'tv room', 'media room'], zone: 'den' },
  // nursery/kids bedroom — zone may be named either way; both aliases and canonical labels cover both names
  { aliases: ['nursery', 'kids bedroom', 'kid bedroom', 'kids room', 'child room', "children's room", 'baby room', "baby's room", 'toddler room'], zone: 'nursery' },
  { aliases: ['nursery', 'baby room', "baby's room", 'toddler room', 'child room', "children's room"], zone: 'kids bedroom' },
  { aliases: ['event hall', 'banquet hall', 'function hall', 'event space', 'ballroom', 'reception hall', 'great hall', 'event room', 'banquet room'], zone: 'event hall' },
  { aliases: ['man cave', 'game room', 'recreation room', 'rec room', 'game den', 'gaming room', 'hangout room'], zone: 'man cave' },
  { aliases: ['balcony', 'terrace', 'outdoor balcony', 'private terrace', 'rooftop terrace', 'patio terrace'], zone: 'balcony' },
  { aliases: ['master bedroom', 'primary bedroom', 'main bedroom', "owner's bedroom", 'master suite'], zone: 'master bedroom' },
  { aliases: ['guest bedroom', 'guest room', 'spare bedroom', 'spare room', 'visitor room', 'second bedroom'], zone: 'guest bedroom' },
  { aliases: ['home office', 'office', 'study', 'workspace', 'work room'], zone: 'office' },
  { aliases: ['living room', 'main room', 'front room'], zone: 'living room' },
  { aliases: ['dining room', 'dining area', 'eating area', 'dinner room'], zone: 'dining room' },
  { aliases: ['kitchen', 'cooking area'], zone: 'kitchen' },
  { aliases: ['backyard', 'back yard', 'patio', 'deck', 'yard', 'garden'], zone: 'backyard' },
  { aliases: ['rooftop', 'roof deck', 'rooftop bar', 'roof terrace'], zone: 'rooftop' },
  { aliases: ['dance floor', 'main floor', 'dancefloor', 'floor'], zone: 'dance floor' },
  { aliases: ['bar area', 'bar counter', 'behind the bar', 'bartending area'], zone: 'bar area' },
  { aliases: ['laundry room', 'laundry', 'laundry area', 'washer room'], zone: 'laundry' },
];

// ZONE_KEYWORD_MAP — TIER 4 fallback. Bed/sleep-intent phrases may resolve a bedroom; couch/sofa/TV are NOT zone signals.
export const ZONE_KEYWORD_MAP = [
  // BEDROOM — sleep intent phrases only. "going to bed" = room intent. "on the bed" = furniture detail.
  // Named-room matches ("bedroom", "my room") also included — these are room names, not objects.
  // ⛔ "couch" and "sofa" are NOT in this list and must NEVER be added.
  {keywords:['bedroom','in bed','going to bed','heading to bed','getting in bed','time for bed','going to sleep','woke up','waking up','nightstand','duvet','my room','her room','his room'],zone:'bedroom'},
  {keywords:['kitchen','cooking','stove','fridge','oven','microwave','pancake','breakfast','making food','grabbing food'],zone:'kitchen'},
  {keywords:['bathroom','shower','bathtub','toilet','vanity','brushing teeth','getting ready'],zone:'bathroom'},
  // LIVING ROOM — only when explicitly named. "couch" alone must NOT resolve living room.
  // ⛔ Do NOT add couch/sofa/TV/sectional to this entry.
  {keywords:['living room'],zone:'living room'},
  {keywords:['backyard','patio','deck','yard','garden','grill','fire pit','outside at home'],zone:'backyard'},
  {keywords:['dining room','dining table','dinner table'],zone:'dining room'},
  {keywords:['home office','office','desk','workspace','working from home'],zone:'office'},
  {keywords:['gym','workout','weights','treadmill','lifting','training','exercise'],zone:'gym'},
  {keywords:['rooftop','roof deck','rooftop bar','on the roof'],zone:'rooftop'},
  // hallway: ONLY explicit hallway terms. "hall" alone is BLOCKED — it would match "event hall".
  {keywords:['hallway','corridor','entryway','front door','foyer'],zone:'hallway'},
  {keywords:['balcony','on the balcony','balcony view'],zone:'balcony'},
  {keywords:['laundry room','laundry','washer','dryer'],zone:'laundry'},
  {keywords:['lake','by the lake','on the lake','shoreline','reflecting off the water','city lights reflecting'],zone:'main area'},
  {keywords:['trail','hiking','path','forest','woods','trees'],zone:'trail'},
  {keywords:['picnic','picnic area','picnic table'],zone:'picnic area'},
  {keywords:['shelter','pavilion','under shelter','covered area'],zone:'shelter / pavilion'},
  {keywords:['entrance','at the entrance','front entrance','entry'],zone:'entrance'},
  {keywords:['dance floor','dancefloor','main floor'],zone:'main floor'},
  {keywords:['bar area','behind the bar','bartending','bar counter'],zone:'bar area'},
  {keywords:['vip section','vip lounge','vip area'],zone:'vip'},
];