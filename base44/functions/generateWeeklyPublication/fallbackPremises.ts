/**
 * fallbackPremises.ts — the creative seed collection The Weekly draws from when no
 * eligible Public Story Event exists for the publication period.
 *
 * These are PREMISES, not finished articles. The newsletter generation process develops
 * each one into an original article; nothing here is ever published verbatim, and nothing
 * here is ever used when at least one eligible Public Story Event exists.
 *
 * They are grouped by the KIND of place a story belongs to, not by a fixed list of
 * location names, so any existing Pocketfriend location can carry the premises that its
 * own established description supports. A premise is chosen for the place it fits, never
 * the other way round.
 */

export const FALLBACK_THEMES: Record<string, string[]> = {
  // Economically distressed former industrial cities: deteriorating infrastructure,
  // abandoned buildings, poverty, institutional neglect, and community resilience.
  distressed_industrial: [
    'A fire displaces the occupants of an abandoned or deteriorating building.',
    'Residents come forward to expose dangerous housing conditions.',
    'Questions arise over missing neighborhood revitalization funds.',
    'Unhoused residents struggle to survive a spell of extreme weather.',
    'Community volunteers establish an emergency assistance initiative.',
    'Residents organize against the closure of an essential community service.',
    'An investigation examines inadequate municipal services.',
    'Former industrial workers struggle with the consequences of factory closures.',
    'Local entrepreneurs attempt to revitalize a neglected commercial area.',
    'Residents demand accountability following neighborhood violence.',
    'Emergency response delays raise public concern.',
    'Predatory landlords exploit vulnerable tenants.',
    'A community organization develops a successful employment initiative.',
    'A formerly unhoused individual achieves a significant personal accomplishment.',
    'Residents organize to restore a neglected public space.',
    'Independent businesses contribute to a neighborhood recovery.',
    'A neighborhood resident receives recognition for an extraordinary act of kindness.',
    'An investigation examines corruption involving abandoned property redevelopment.',
  ],
  // Dense urban neighborhoods with urban blight, dangerous living conditions, substance
  // use, street violence and survival — and the people holding the neighborhood together.
  dense_urban_neighborhood: [
    'A neighborhood block party becomes a show of solidarity after a difficult year.',
    'Residents document hazardous conditions in a neglected apartment block.',
    'A street outreach team expands its overnight services.',
    'A corner store owner is honored for decades of service to the neighborhood.',
    'An investigation examines how a local nuisance property was allowed to stand.',
    'A youth arts program gives local teenagers a place to work after school.',
    'A neighborhood watches a long-vacant lot become a community garden.',
    'Residents question whether a promised public investment will ever arrive.',
    'A recovery program reports an unusually strong year of placements.',
    'A long-time resident is reunited with family after years apart.',
  ],
  // Financial, corporate, professional, technological and media districts.
  financial_corporate: [
    'A corporate whistleblower exposes questionable business practices.',
    'A technology company introduces an innovative product.',
    'An investigation examines municipal development contracts.',
    'A financial institution faces allegations of misconduct.',
    'Competing corporations pursue a major business opportunity.',
    'Employees challenge discriminatory workplace practices.',
    'An emerging technology creates public controversy.',
    'A startup achieves unexpected international success.',
    'An independent investigation examines political influence within corporate institutions.',
    'A professional receives recognition for a significant industry achievement.',
  ],
  // Historic, commercial, working-class, nightlife and community corridors.
  historic_commercial: [
    'Long-time residents face displacement as property values rise.',
    'Authorities investigate organized crime involving people unconnected to any established resident.',
    'Residents organize to preserve a historic building.',
    'Independent restaurants revitalize a commercial corridor.',
    'Business owners and residents debate nightlife regulations.',
    'Questions arise over a neighborhood redevelopment project.',
    'A family-owned business celebrates a significant anniversary.',
    'Community organizations establish new neighborhood initiatives.',
    'Residents expose exploitative business practices.',
    'A neighborhood cultural celebration attracts attention from across the city.',
  ],
  // Fashion, luxury, design, entertainment and creative-industry districts.
  fashion_luxury: [
    'An emerging designer receives international recognition.',
    'Allegations of exploitation emerge within the modeling industry.',
    'Independent designers challenge the unauthorized use of their work.',
    'A fashion collection generates widespread public discussion.',
    'Competition intensifies within the luxury retail industry.',
    'An investigative feature examines the pressures faced by aspiring models.',
    'Authorities investigate counterfeit luxury merchandise.',
    'Independent artists transform an overlooked creative space.',
    'A photographer receives recognition for an innovative exhibition.',
    'A previously unknown creative professional achieves an unexpected breakthrough.',
  ],
  // Affluent residential, suburban, community and quality-of-life areas.
  affluent_residential: [
    'Residents debate a proposed residential development.',
    'A series of neighborhood burglaries raises public concern.',
    'Families challenge disparities in educational resources.',
    'An investigation examines hidden financial hardship within an affluent community.',
    'Residents organize to protect public parks.',
    'A community celebration attracts visitors from across the city.',
    'A transportation expansion generates public discussion.',
    'Neighborhood volunteers establish a community assistance initiative.',
    'Residents debate environmental or infrastructure concerns.',
    'A local individual receives recognition for an extraordinary achievement.',
  ],
  // Correctional institutions: overcrowding, deteriorating infrastructure, medical
  // neglect, institutional failures, legal controversy and human-interest stories.
  correctional: [
    'An investigation exposes overcrowded housing conditions.',
    'Families demand answers regarding inadequate medical treatment.',
    'An independent attorney challenges a questionable conviction.',
    'Former correctional employees expose institutional misconduct.',
    'Legal advocates investigate allegations involving missing inmate grievances.',
    'Mental health advocates challenge inadequate psychiatric care.',
    'Authorities investigate allegations of correctional employee corruption.',
    'Attorneys challenge prolonged solitary confinement.',
    'Deteriorating infrastructure worsens institutional living conditions.',
    'Families struggle to obtain information about incarcerated relatives.',
    'A former inmate attempts to rebuild their life.',
    'Volunteers establish educational or rehabilitation opportunities.',
    'A civil lawsuit challenges institutional conditions.',
    'A correctional employee receives recognition for treating incarcerated individuals with dignity.',
    'An investigation examines inadequate staffing.',
    'Community organizations advocate for improved institutional oversight.',
    'A former inmate achieves a significant educational or professional accomplishment.',
  ],
  // Transportation hubs: concourses, ticket halls, platforms, bus bays, taxi ranks.
  transit_hub: [
    'A service disruption leaves commuters stranded.',
    'A family seeks information about a missing traveler.',
    'A commuter assists someone experiencing a medical emergency.',
    'Passengers raise concerns about transportation accessibility.',
    'Commuters debate transportation affordability.',
    'A lost possession is unexpectedly reunited with its owner.',
    'A human-interest feature examines the lives of late-night commuters.',
    'A proposed modernization program generates public interest.',
    'Travelers experience unexpected delays.',
    'Taxi drivers raise concerns about industry regulations.',
    'Two individuals unexpectedly reconnect while traveling.',
    'An investigation examines transportation inequality.',
    'Terminal vendors struggle with rising operating costs.',
    'Commuters organize assistance for a stranded traveler.',
    'A transportation employee receives recognition for an extraordinary act of kindness.',
    'An unusual discovery attracts public attention.',
    'An investigation examines commuter safety concerns.',
    'A community initiative assists individuals who depend on public transportation.',
  ],
  // Any other existing location whose established description supports one of these.
  general: [
    'A government accountability investigation.',
    'A business opening or closure.',
    'An economic development announcement.',
    'A scientific discovery.',
    'An educational achievement.',
    'A public health initiative.',
    'A community celebration.',
    'An environmental restoration effort.',
    'A legal dispute.',
    'A professional accomplishment.',
    'An artistic achievement.',
    'A cultural controversy.',
    'A neighborhood improvement project.',
    'An institutional failure.',
    'An unexpected act of generosity.',
    'An unusual discovery.',
    'A personal story of perseverance.',
    'A consumer protection investigation.',
    'An emerging social trend.',
    'A community response to difficult circumstances.',
  ],
};

/**
 * How a place is matched to a premise group. The place's OWN established description
 * decides — never its name, and never a fixed list.
 */
export const FALLBACK_THEME_GUIDE = `Each place in SETTINGS lists the premise groups that suit it ("premise_groups"). Draw a place's stories from its own groups, and never force a story onto a place it does not fit. The groups:
- An economically distressed former industrial city, its neglected districts and its hardest-hit neighborhoods → distressed_industrial.
- A dense urban neighborhood with blight, dangerous housing, street violence and people holding it together → dense_urban_neighborhood.
- Financial, corporate, professional, technological or media districts → financial_corporate.
- Historic, commercial, working-class, nightlife or community corridors → historic_commercial.
- Fashion, luxury, design, entertainment or creative-industry districts → fashion_luxury.
- Affluent residential, suburban or quality-of-life areas → affluent_residential.
- A jail, prison, detention or correctional institution → correctional.
- A transit terminal, station, concourse or bus/taxi hub → transit_hub.
- Anywhere else → general.
These are guidance, not an exclusive list: a place whose description supports a premise from another group may carry it. Never force a place to accommodate a story it does not fit, and never invent a new location, district or institution to suit a story.`;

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
 * These are the world's own places, listed exactly as they are named in it. Each one
 * carries the premise groups its own established character supports, so a story is
 * always suited to the place it is set in rather than forced onto it.
 *
 * A listed place may be a whole place in its own right (a city, a jail, a transit
 * terminal) or a district inside one (Crown District and Palisade Heights are districts
 * of Meridian City). The pool resolves each name against the records that exist, so the
 * article always uses that place's real name, its own description and the positions it
 * already fills — and nothing here is ever created or changed.
 */
export const FALLBACK_PLACES: Array<{ name: string; premise_groups: string[]; part_of?: string }> = [
  { name: 'Briarwick City', premise_groups: ['distressed_industrial', 'general'] },
  // The Hollows is the blighted neighborhood inside Briarwick City, established in
  // Briarwick's own description rather than as a place of its own.
  { name: 'The Hollows', premise_groups: ['dense_urban_neighborhood', 'general'], part_of: 'Briarwick City' },
  { name: 'Meridian City', premise_groups: ['financial_corporate', 'general'] },
  { name: 'Crown District', premise_groups: ['financial_corporate', 'general'] },
  { name: 'Riverside District', premise_groups: ['historic_commercial', 'general'] },
  { name: 'The Galleria District', premise_groups: ['fashion_luxury', 'general'] },
  { name: 'Palisade Heights', premise_groups: ['affluent_residential', 'general'] },
  { name: 'CGV Jail', premise_groups: ['correctional', 'general'] },
  { name: 'VGC Central Transit Terminal', premise_groups: ['transit_hub', 'general'] },
  { name: 'Ashmont Heights', premise_groups: ['dense_urban_neighborhood', 'general'] },
];

const normalizePlaceName = (value: unknown) => String(value || '')
  .toLowerCase()
  .replace(/^the\s+/, '')
  .replace(/[^a-z0-9]/g, '');

/**
 * Resolve the settings list against the world's existing records.
 *
 * - A name that is its own place uses that record.
 * - A name that is a district inside a place uses the district's own zone description and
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
      zones: direct ? (direct.zones || []).map((z: any) => z?.zone_name).filter(Boolean).slice(0, 10) : undefined,
      established_positions: positions.length ? positions : undefined,
      businesses: businesses.length ? businesses : undefined,
      premise_groups: entry.premise_groups,
    };
  });
}