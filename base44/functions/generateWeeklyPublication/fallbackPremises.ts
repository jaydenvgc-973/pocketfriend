/**
 * fallbackPremises.ts — the creative seed collection The Weekly draws from when no
 * eligible Public Story Event exists for the publication period.
 *
 * These are PREMISES, not finished articles. The newsletter generation process develops
 * each one into an original article; nothing here is ever published verbatim, and nothing
 * here is ever used when at least one eligible Public Story Event exists.
 *
 * They are grouped by the KIND of place a story belongs to, not by a fixed list of
 * location names, so a place carries the premises its own established description
 * supports. A premise is chosen for the place it fits, never the other way round.
 */

export const FALLBACK_THEMES: Record<string, string[]> = {
  // Economically distressed former industrial cities: decline, abandoned industry,
  // institutional neglect, family legacies and the people rebuilding anyway.
  distressed_industrial: [
    "A family's century-old factory legacy is contested when the last heir returns to a city that has moved on.",
    'A redevelopment deal promises to revive a shuttered plant, and the neighbors who were promised homes want to know who signed it.',
    'A fire in a condemned block forces a reckoning over years of unanswered inspection reports.',
    'Two sisters inherit their father’s failing hardware store and disagree over whether to sell it.',
    'A council vote on a demolition hides a conflict of interest one clerk refuses to ignore.',
    'A neighborhood group turns an abandoned rail spur into a community garden, and a developer claims the land.',
    'A laid-off machinist builds a small business out of his garage and receives an offer he cannot read.',
    'An audit finds redevelopment money spent on nothing at all.',
    'A longtime foreman is honored decades after the plant closed, and the ceremony reopens an old wound.',
    'A missing pension file leaves a widow fighting the city for what her husband earned.',
    "A contractor's bankruptcy strands families halfway through repairs.",
    'A high school marching band from the east side wins a state title nobody expected.',
    'A decades-old photograph of the plant’s last shift surfaces, and two men in it have not spoken since.',
  ],
  // Dense urban neighborhoods: dangerous housing, institutional failure, survival,
  // and the people holding the block together.
  dense_urban_neighborhood: [
    'A tenant’s documentation of a failing boiler becomes the center of a legal fight with her landlord.',
    'An outreach team’s overnight van is stolen, and the neighborhood replaces it in a weekend.',
    'A block party becomes the place where a long silence between two brothers finally breaks.',
    'A nuisance property is finally condemned, and the family living inside has nowhere to go.',
    'A corner store owner retires after forty years, and his customers reveal what he quietly paid for.',
    'A recovery program reports its strongest year, and one graduate explains how it happened.',
    'A youth arts program loses its funding and the teenagers organize to save it.',
    'A vacant lot becomes a garden, then a dispute over who owns the harvest.',
    'A street musician is heard by a producer passing through, and the neighborhood argues about what happens next.',
    'A missing child is found four blocks away by a stranger who stayed to help.',
    'A neighborhood’s oldest resident refuses to leave a building scheduled for demolition.',
    'A church basement kitchen feeds three hundred people a week and has just been told to stop.',
  ],
  // Financial, corporate, professional, governmental, technological and media districts.
  financial_corporate: [
    'A whistleblower’s memo forces a board to admit what its auditors had signed off on.',
    'Two rival firms fight over a single contract that would decide which one survives.',
    'A public development contract is awarded to a company incorporated eleven days earlier.',
    'A technology company’s breakthrough product is revealed to have been built on a stolen prototype.',
    'An executive’s resignation letter is published in full, and it names names.',
    'A family-owned firm faces a hostile takeover from the cousin nobody invited to the table.',
    'A startup’s founder disappears the week the funding closes.',
    'An investigative series on political influence inside a public agency prompts a formal inquiry.',
    'A bank’s lending patterns reveal a neighborhood quietly starved of credit.',
    'A young analyst’s first assignment uncovers an account that should not exist.',
    'A newsroom’s decision to publish is challenged in court by the subject of its reporting.',
    'A media company’s merger leaves a city with one newspaper and a lot of questions.',
  ],
  // Historic, commercial, working-class, nightlife and cultural corridors.
  historic_commercial: [
    'A music venue that launched three generations of performers is sold to a hotel developer.',
    'A family restaurant’s original recipe becomes a legal dispute between the founder’s children.',
    'A nightlife curfew splits residents, musicians and business owners down the middle.',
    'A historic theater’s restoration uncovers letters hidden behind a wall for sixty years.',
    'A jazz singer returns to the district that made her and finds her old club boarded up.',
    'A butcher shop’s closure ends a family line of work and starts an argument about the block.',
    'A trolley line’s proposed return divides a corridor that remembers the last one.',
    'Two musicians who built the district’s sound fall out over a single song.',
    'A landlord’s eviction of a beloved bookshop galvanizes the block.',
    'A photographer’s archive of the district, rediscovered, becomes a public exhibition.',
    'A bartender’s twenty-year tab book becomes evidence in a dispute over who really owns the place.',
  ],
  // Fashion, luxury, design, retail, artistic and cultural districts.
  fashion_luxury: [
    'An unknown designer’s collection is worn by the wrong person at the wrong show.',
    'A luxury house’s new creative director cancels a contract and takes half the atelier with her.',
    'Counterfeit handbags bearing a local label surface in three countries.',
    'A model walks out mid-show and the industry argues about who was owed what.',
    'A fabric supplier’s closure threatens the small houses that depend on it.',
    'A gallery discovers a portfolio in a storage unit and cannot identify the artist.',
    'A jewelry house’s heirloom commission becomes a dispute between two families.',
    'A stylist’s quiet influence is finally credited, and it changes the season.',
    'A boutique’s window display becomes the most photographed thing in the district.',
    'A photographer’s retrospective reveals the same anonymous face in thirty years of pictures.',
    'A fashion house’s founder retires without naming a successor, and three people assume they are it.',
  ],
  // Affluent residential, suburban and quality-of-life areas.
  affluent_residential: [
    'A disputed estate divides three siblings and the caretaker who was written out of the will.',
    'A zoning proposal for a new development draws a crowd to a meeting meant to be routine.',
    'A string of burglaries ends with an arrest nobody in the neighborhood expected.',
    'A family’s hidden debt surfaces the week their eldest is accepted to a university.',
    'A neighborhood association’s president resigns over a decision she will not explain.',
    'A commuter rail expansion cuts through a street that has been quiet for a century.',
    'A teacher’s after-school program becomes the reason a struggling student stays in school.',
    'A garden competition exposes a long-running feud between two households.',
    'A widower’s annual block party, held for his late wife, reaches its twentieth year.',
    'A teenager’s science project attracts attention from a university laboratory.',
    'A family returns to a house they sold fifteen years ago and finds the new owners kept everything.',
  ],
  // Correctional institutions: accountability, conditions, legal developments,
  // rehabilitation, families — not simply crime.
  correctional: [
    'Families demand answers after a medical request goes unanswered for three days.',
    'An attorney files a challenge over a conviction that rested on one witness.',
    'A corrections officer reports what he was ordered to do and is placed on leave.',
    'An audit of commissary accounts finds money that never reached the people it was taken from.',
    'A chaplain’s education program is cancelled for lack of staff and restarted by volunteers.',
    'Two brothers are held in the same unit for the first time in eleven years.',
    'A former inmate’s small business hires the people nobody else will.',
    'A lawsuit over solitary confinement moves forward after a judge visits the facility.',
    'A warden’s retirement prompts a review of a decade of disciplinary records.',
    'A mother learns her son’s release date was miscalculated by four months.',
    'A prison librarian’s book drive becomes the only library some inmates have ever used.',
  ],
  // Transportation hubs: concourses, ticket halls, platforms, bus bays, taxi ranks.
  transit_hub: [
    'A signal failure strands a concourse of commuters overnight and the station staff improvise.',
    'A traveler’s lost suitcase is returned with something inside nobody expected.',
    'A fare increase draws a protest that shuts the ticket hall.',
    'Two strangers meet on a delayed platform and are still together a year later.',
    'A terminal worker’s act of kindness on a night shift is caught on camera.',
    'An accessibility audit finds platforms that cannot be reached by half the people who need them.',
    'A bus route’s cancellation isolates a neighborhood that has no other way out.',
    'A concession stand’s closing ends a twenty-year morning ritual for commuters.',
    'A runaway teenager is recognized by a ticket clerk who knows exactly what to do.',
    'A station’s centennial brings back the families who once worked its platforms.',
    'A conductor’s announcement, repeated every morning for years, becomes the thing commuters miss most.',
  ],
  // A university campus: academic controversy, student life, research, activism,
  // institutional politics and personal turning points.
  campus_academic: [
    'A scholarship awarded to one student was quietly promised to another, and both find out.',
    'A professor’s research is published under someone else’s name.',
    'A dormitory’s safety complaints go unanswered until a student documents them.',
    'A dean’s resignation letter circulates across campus before the administration announces it.',
    'A student entrepreneur’s app attracts an investor and a lawsuit in the same week.',
    'A locked archive room and a missing manuscript draw a student investigation.',
    'A tenure decision splits a department and its students take sides.',
    'A first-generation student’s graduation becomes the story of an entire family.',
    'A student organization’s protest forces a policy review.',
    'A teaching assistant’s late-night study sessions become the reason a class passes.',
    'A campus radio station’s final broadcast is saved by an alumni campaign.',
    'A lost thesis is found in the library decades after its author graduated.',
    'A laboratory’s breakthrough is announced before the results are replicated.',
    'A campus mystery: a maintenance tunnel sealed in 1974 is opened, and the university will not say why.',
  ],
  // Campus athletics and campus-scale entertainment: the arena, the teams, the shows.
  campus_athletics: [
    'The Foxes reach a championship game nobody predicted in October.',
    'A coach’s substitution in the final minute becomes the argument of the season.',
    'A walk-on player’s season ends with a record nobody saw coming.',
    'A recruiting scandal threatens a program’s postseason eligibility.',
    'An injured captain returns for one game and changes the locker room.',
    'An esports team wins a national tournament from a dorm room.',
    'A mascot’s halftime routine makes the Aurelius Fox a national sensation.',
    'A referee’s decision prompts an official review and a very loud week on campus.',
    'A women’s team’s undefeated run draws record crowds to the arena.',
    'A graduating senior’s final home game becomes a campus-wide sendoff.',
    'A rival program’s coach is hired away mid-season, and the two schools have not forgotten.',
  ],
  // Entertainment, celebrity and culture: concerts, productions, public figures.
  entertainment_celebrity: [
    'A sold-out arena concert is extended by a second night after tickets vanish in minutes.',
    'A recording artist’s surprise campus appearance becomes the story of the semester.',
    'A film shoot closes four blocks and employs half a neighborhood for a week.',
    'An awards season dispute between two nominees plays out in public.',
    'A producer’s departure from a long-running show leaves its cast in limbo.',
    'A first tour reaches a city that has not hosted a major act in a decade.',
    'A celebrity chef’s restaurant opening divides a food district.',
    'A viral performance recorded on a phone makes an unknown dancer famous overnight.',
    'A studio’s cancellation of a beloved series prompts a fan campaign that works.',
    'A public figure’s private wedding is reported without the details everyone wants.',
    'A stage production’s lead walks out two nights before opening.',
  ],
  // Warm, funny, inspiring and family-friendly human interest.
  lighthearted: [
    'A neighborhood dog marks his hundredth birthday in dog years with a party on the block.',
    'A grandmother of five wins a competitive bachata contest against dancers half her age.',
    'Childhood sweethearts separated fifty years ago meet again at a bus stop.',
    'A retired teacher’s first painting sells at a local show and starts a second career.',
    'A block throws a surprise party for the crossing guard who has worked it for thirty years.',
    'A teenager’s small repair business becomes the neighborhood’s favorite weekend stop.',
    'An unlikely contestant wins over the audience at a local talent competition.',
    'A university mascot’s dance routine becomes the most-watched clip on campus.',
    'A mail carrier’s route includes a stop for every dog on the street, and the street notices.',
    'A library’s late-night study room receives an anonymous delivery of pizza during finals.',
    'A hardware store’s window display becomes a tradition nobody planned.',
    'A commuter’s daily crossword partnership with a stranger ends in a friendship and a trophy.',
    'A rescued dog learns to ride the bus and becomes a local celebrity.',
    'A choir of hospital staff performs on their break and draws a crowd in the lobby.',
    'A farmers market stall sells out because a nine-year-old wrote the signs.',
    'A rookie goaltender’s first shutout is celebrated by a town that has never won anything.',
  ],
  // Any authorized place whose own description supports a general local story.
  general: [
    'A government accountability investigation.',
    'A business opening or closure that changes a street.',
    'An economic development announcement and the argument it starts.',
    'A scientific discovery made by people nobody was watching.',
    'An educational achievement that lifts a family.',
    'A public health initiative and the neighborhood that runs it.',
    'A community celebration that becomes something more.',
    'An environmental restoration effort that finally works.',
    'A legal dispute that reaches the people who never expected to be part of it.',
    'A professional accomplishment decades in the making.',
    'An artistic achievement that changes a career.',
    'A consumer protection investigation.',
    'An emerging social trend and the people behind it.',
    'A community response to difficult circumstances.',
  ],
};

/**
 * How a place is matched to a premise group. The place's OWN established description
 * decides — never its name, and never a fixed list.
 */
export const FALLBACK_THEME_GUIDE = `Each place in SETTINGS lists the premise groups that suit it ("premise_groups"). Draw a place's stories from its own groups, and never force a story onto a place it does not fit. The groups:
- An economically distressed former industrial city, its neglected districts and its hardest-hit neighborhoods → distressed_industrial.
- A dense urban neighborhood with blight, dangerous housing, institutional failure and people holding it together → dense_urban_neighborhood.
- Financial, corporate, professional, governmental, technological or media districts → financial_corporate.
- Historic, commercial, working-class, nightlife or cultural corridors → historic_commercial.
- Fashion, luxury, design, retail, artistic or creative-industry districts → fashion_luxury.
- Affluent residential, suburban or quality-of-life areas → affluent_residential.
- A jail, prison, detention or correctional institution → correctional.
- A transit terminal, station, concourse or bus/taxi hub → transit_hub.
- A university or college campus: academic life, research, student organizations, institutional politics → campus_academic.
- Campus or venue athletics, teams, tournaments and arena-scale entertainment → campus_athletics.
- Entertainment, celebrity, media and culture coverage → entertainment_celebrity.
- Warm, funny, inspiring, family-friendly human interest → lighthearted.
- Anywhere else → general.
These are guidance, not an exclusive list: a place whose description supports a premise from another group may carry it. Never force a place to accommodate a story it does not fit, and never invent a new location, district or institution to suit a story.`;

/**
 * Tone references for the occasional lighthearted story. These exist ONLY as creative
 * direction: they show the register the paper reaches for now and then. They are never
 * published as written, and the paper is expected to invent its own equivalents.
 */
export const LIGHTHEARTED_REFERENCES: string[] = [
  'A beloved neighborhood dog named Puddles celebrates his 100th birthday in dog years.',
  'A grandmother of five wins a competitive bachata dancing contest.',
  'Childhood sweethearts reunite after fifty years apart.',
  'A retired teacher unexpectedly becomes a celebrated local artist.',
  'A neighborhood celebrates a resident’s extraordinary accomplishment.',
  'A young entrepreneur achieves unexpected success.',
  'A community comes together to surprise a beloved resident.',
  'An unusual contestant becomes the audience favorite at a local talent competition.',
  'A university mascot becomes an unexpected entertainment sensation.',
];

/**
 * The full premise block handed to the newsletter generator. Premises are seeds: the
 * generator develops one into a complete article, and never reuses a premise it has
 * already published in substantially the same form.
 */
export function buildFallbackPremisesBlock(): string {
  return Object.entries(FALLBACK_THEMES)
    .map(([theme, premises]) => `${theme}:\n${premises.map((p) => `  - ${p}`).join('\n')}`)
    .join('\n\n');
}

/**
 * THE SETTINGS OF A FALLBACK EDITION — the places its stories are set in.
 *
 * This is an exclusive list: the eleven authorized places and nothing else. Each entry
 * carries the premise groups and the editorial direction its own established character
 * supports, so a story is always suited to the place it is set in rather than forced
 * onto it. A district, facility or venue belonging to one of these places is a more
 * specific setting INSIDE it — never an addition to the list.
 */
export type FallbackPlace = {
  name: string;
  premise_groups: string[];
  story_notes: string;
  part_of?: string;
};

export const FALLBACK_PLACES: FallbackPlace[] = [
  {
    name: 'Briarwick City',
    premise_groups: ['distressed_industrial', 'lighthearted', 'general'],
    story_notes: 'A former manufacturing city in decades of decline: abandoned plants, boarded storefronts, condemned housing, deteriorating roads, and working-class neighborhoods that have not given up. Draw on redevelopment controversies, family legacies, neighborhood disputes, community activism, local entrepreneurs, unexpected success and inspirational residents. Briarwick is not only crime, poverty and tragedy.',
  },
  {
    name: 'The Hollows',
    premise_groups: ['dense_urban_neighborhood', 'lighthearted', 'general'],
    part_of: 'Briarwick City',
    story_notes: "The blighted neighborhood inside Briarwick City. Its challenges, neglected infrastructure, institutional failures, survival and resilience are all fair ground — as are its traditions, its extraordinary individuals, its achievements and residents overcoming difficult circumstances. Keep its detail to what Briarwick's own record establishes.",
  },
  {
    name: 'Meridian City',
    premise_groups: ['financial_corporate', 'entertainment_celebrity', 'lighthearted', 'general'],
    story_notes: 'A technologically advanced metropolis: striking architecture, cultural diversity, a thriving economy, influential fashion and media industries, economic contrasts and a metropolitan way of life. Technological breakthroughs, political controversies, corporate scandals, entertainment, public figures, family dramas, major investments and cultural accomplishments.',
  },
  {
    name: 'Crown District',
    premise_groups: ['financial_corporate', 'entertainment_celebrity', 'general'],
    story_notes: 'The corporate, professional, governmental and media core of Meridian City. Corporate rivalries, investigative reporting, professional scandals, political controversies, business achievements, public figures and influential institutions.',
  },
  {
    name: 'Riverside District',
    premise_groups: ['historic_commercial', 'lighthearted', 'general'],
    story_notes: 'A historic, working-class corridor of Meridian City with its own cultural identity, nightlife and neighborhood traditions. Community celebrations, musical performances, local business disputes, family histories, redevelopment and emotional human-interest stories.',
  },
  {
    name: 'The Galleria District',
    premise_groups: ['fashion_luxury', 'entertainment_celebrity', 'lighthearted', 'general'],
    story_notes: 'The fashion, luxury, retail, artistic and cultural district of Meridian City. Fashion showcases, emerging designers, celebrity appearances, business rivalries, luxury-industry controversies, artistic achievements and the discovery of new talent.',
  },
  {
    name: 'Palisade Heights',
    premise_groups: ['affluent_residential', 'lighthearted', 'general'],
    story_notes: 'An affluent residential community inside Meridian City: families, households, community organizations, commuter connections and social dynamics. Family secrets, neighborhood disputes, extraordinary residents, community celebrations, inheritance controversies and inspirational personal accomplishments.',
  },
  {
    name: 'CGV Jail',
    premise_groups: ['correctional', 'general'],
    story_notes: "A correctional institution under strain: its conditions, administration, institutional challenges and social environment. Institutional accountability, corruption allegations, healthcare concerns, legal developments, rehabilitation, family reunions and investigative reporting. Not every story is violence or criminal activity.",
  },
  {
    name: 'VGC Central Transit Terminal',
    premise_groups: ['transit_hub', 'lighthearted', 'general'],
    story_notes: 'The region’s transportation hub — concourse, ticket booths, bus bays, rail platforms and taxi rank — connecting neighborhoods and cities. Transportation controversies, infrastructure developments, unexpected reunions, remarkable acts of kindness, unusual commuter experiences and public-service achievements.',
  },
  {
    name: 'Ashmont Heights',
    premise_groups: ['dense_urban_neighborhood', 'transit_hub', 'lighthearted', 'general'],
    story_notes: 'The neighborhood the VGC Central Transit Terminal stands in, on the region’s transport network. Community developments, local controversies, transportation-related stories, neighborhood achievements, cultural activities and personal human-interest stories. Describe it only from what the world already establishes — invent no replacement identity, landmark, statistic or history.',
  },
  {
    name: 'Aurelian State University',
    premise_groups: ['campus_academic', 'campus_athletics', 'entertainment_celebrity', 'lighthearted', 'general'],
    story_notes: 'Aurelian State University — ASU, or simply Aurelian — motto "Create Beyond Boundaries", mascot the Aurelius Fox, athletic teams The Aurelian Foxes, colors midnight black, silver and electric violet. A campus where academics meet the arts, technology, activism, athletics and nightlife: neon-lit plazas, late cafés, rooftop film nights, dance battles, poetry nights, fashion showcases, esports tournaments, protests and campus festivals, with historic ivy-clad buildings beside modern glass towers. Established campus venues: The Solaris Atrium (the glass-covered student commons at the heart of campus life), The Nocturne Library (24-hour, glowing study pods, rooftop reading gardens, hidden archives), Ember Hall (the primary dormitory, legendary for parties, romances and gossip), and The Vertex Arena (basketball, esports, concerts, commencement and celebrity events). Academic divisions: Arts & Expression; Social Sciences; Biomedical & Health Sciences; Innovation & Technology; Business & Entrepreneurship. The campus is not only classrooms: major sporting events, concerts, celebrity appearances, political activism, scientific discovery, entertainment journalism, fashion, student organizations, academic controversy and emotionally compelling personal stories all belong here.',
  },
];

const normalizePlaceName = (value: unknown) => String(value || '')
  .toLowerCase()
  .replace(/^the\s+/, '')
  .replace(/[^a-z0-9]/g, '');

/**
 * Resolve the settings list against the world's existing records.
 *
 * - A name that is its own place uses that record.
 * - A name that is a district or venue inside a place uses that zone's own description and
 *   keeps the place it belongs to.
 * - A name with no record of its own still keeps its place in the list; any sentence the
 *   world's records already write about it is supplied as established reference.
 *
 * Pure read: nothing is created, changed or stored.
 */
export function buildFallbackPlacePool(locations: any[]): any[] {
  const list = (Array.isArray(locations) ? locations : []).filter((l) => l && l.name);
  const describedSentences = (name: string) => {
    const wanted = normalizePlaceName(name);
    if (!wanted) return [];
    const found: string[] = [];
    for (const l of list) {
      const text = String(l.description || '');
      if (!text) continue;
      for (const sentence of text.split(/(?<=[.!?])\s+/)) {
        if (!normalizePlaceName(sentence).includes(wanted)) continue;
        const clean = sentence.replace(/\*+/g, '').replace(/\s+/g, ' ').trim();
        if (clean) found.push(clean.slice(0, 240));
      }
    }
    return [...new Set(found)].slice(0, 2);
  };

  return FALLBACK_PLACES.map((entry) => {
    const wanted = normalizePlaceName(entry.name);
    const direct = list.find((l) => normalizePlaceName(l.name) === wanted) || null;
    const zoneParent = direct ? null : (list.find((l) => (l.zones || []).some((z: any) => normalizePlaceName(z?.zone_name) === wanted)) || null);
    const zone = zoneParent ? ((zoneParent.zones || []).find((z: any) => normalizePlaceName(z?.zone_name) === wanted) || null) : null;
    const record = direct || zoneParent || null;

    const positions: string[] = [];
    if (record) {
      if (record.owner_character_name) positions.push(`${record.owner_role || 'Owner'} — ${record.owner_character_name}`);
      else if (record.owner_npc_name) positions.push(`${record.owner_role || 'Owner'} — ${record.owner_npc_name}`);
      for (const a of (record.leadership_assignments || [])) {
        const who = a?.character_name || a?.npc_name;
        if (a?.role && who) positions.push(`${a.role} — ${who}`);
      }
    }

    const businesses = direct
      ? (direct.workplaces || []).map((w: any) => w?.name).filter(Boolean).slice(0, 4)
      : [];

    const ownDescription = String((zone?.zone_description || direct?.description) || '').replace(/\s+/g, ' ').slice(0, 300);

    return {
      name: entry.name,
      part_of: zoneParent ? String(zoneParent.name).trim() : (entry.part_of || null),
      part_of_description: zoneParent ? String(zoneParent.description || '').replace(/\s+/g, ' ').slice(0, 200) || null : null,
      kind: zone ? 'district' : (direct?.category || null),
      setting: direct?.physical_setting || null,
      description: ownDescription || null,
      established_references: ownDescription ? undefined : (describedSentences(entry.name).length ? describedSentences(entry.name) : undefined),
      zones: direct ? (direct.zones || []).map((z: any) => z?.zone_name).filter(Boolean).slice(0, 16) : undefined,
      established_positions: positions.length ? positions : undefined,
      businesses: businesses.length ? businesses : undefined,
      premise_groups: entry.premise_groups,
      story_notes: entry.story_notes,
    };
  });
}