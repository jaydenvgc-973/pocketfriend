/**
 * origin.ts — where each article came from, and what it is allowed to be about.
 *
 * THE RULE THIS FILE ENFORCES
 * The same generation process produces article prose, character names, event titles and
 * record identifiers. So none of them can be evidence: text cannot authenticate its own
 * association, a title it repeats cannot prove it is about that event, and the writer's own
 * "this is original reporting" flag cannot decide anything either.
 *
 * What decides is STRUCTURE, established before the writer is called:
 *
 *   1. The newsroom groups the records that describe the same development and gives each
 *      development a key (`dev_1`, `dev_2`, …). The people and record ids of that
 *      development come from the records themselves.
 *   2. The writer is given those keys and nothing else to identify a story with. It returns
 *      one key per article — or none for a piece from the newsroom's own list.
 *   3. This file attaches the associations: an article that returned a known key carries
 *      that development's real ids and people; an article that returned no key (or an
 *      unknown one) carries none, whatever its prose says and whatever it claimed about
 *      itself.
 *
 * Nothing here counts records, developments, articles or words to decide how full an issue
 * should be — that is an editorial judgement made from the significance, substance, variety
 * and reporting potential of what happened, and it belongs to the writer, not to a threshold.
 */

/** Normalized title, used only to group records that describe the same development. */
const normalizeTitle = (value) => String(value || '').trim().toLowerCase().replace(/\s+/g, ' ');

export type PlannedPerson = { id: string; name: string };

export type Development = {
  /** The only identifier the writer is given for this development. */
  key: string;
  /** Every source record that describes it — the ids the article will carry. */
  source_ids: string[];
  type: string;
  title: string;
  event_date: string | null;
  venue: string | null;
  summary: string;
  /**
   * The substance of what happened, record by record: the event's own recorded account, its
   * description, how the evening actually went, what each act performed and what the people
   * who were there said about it. This is the reporting the writer works from — without it an
   * article could only restate the event's listing.
   */
  details: string;
  people: PlannedPerson[];
  character_ids: string[];
  character_names: string[];
  previously_reported: boolean;
};

export type EditionPlan = {
  developments: Development[];
  byKey: Map<string, Development>;
};

/**
 * Group the eligible material into the developments it actually describes, and give each
 * one a key. Several records about one happening (the event, its participation rows, its
 * public-record entry) are one development; a development may still support more than one
 * article.
 */
export function buildEditionPlan(material: any[] = []): EditionPlan {
  const groups = new Map<string, any[]>();
  for (const record of material || []) {
    const key = normalizeTitle(record?.title);
    if (!key) continue;
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(record);
  }

  const developments: Development[] = [];
  let index = 0;

  for (const records of groups.values()) {
    index += 1;
    const source_ids: string[] = [];
    const people: PlannedPerson[] = [];
    const character_ids: string[] = [];
    const character_names: string[] = [];
    let title = '';
    let event_date: string | null = null;
    let venue: string | null = null;
    let summary = '';
    let previously_reported = false;
    const detailParts: string[] = [];

    for (const record of records) {
      if (record?.id) source_ids.push(record.id);
      if (!title && record?.title) title = record.title;
      if (!event_date && record?.event_date) event_date = record.event_date;
      if (!venue && record?.venue) venue = record.venue;
      if (record?.previously_reported === true) previously_reported = true;

      const text = [
        record?.plot,
        record?.description,
        record?.narrative_preview,
        record?.notes,
        record?.impact_summary,
        record?.role_description,
      ].filter(Boolean).join(' ');
      if (text.length > summary.length) summary = text;

      // The reporting itself, kept apart from the one-line summary so nothing the newsroom
      // already holds is thrown away before the writer sees it.
      if (record?.plot) detailParts.push(`WHAT HAPPENED: ${record.plot}`);
      if (record?.narrative) detailParts.push(`RECORDED ACCOUNT: ${record.narrative}`);
      if (record?.description) detailParts.push(`THE EVENT: ${record.description}`);
      if (record?.outcome_summary) detailParts.push(`HOW THE EVENING WENT: ${record.outcome_summary}`);
      for (const performance of record?.performances || []) {
        if (!performance) continue;
        const who = performance.character_name || 'An act';
        const what = performance.act ? ` — ${performance.act}` : '';
        const how = performance.note ? ` ${performance.note}` : '';
        detailParts.push(`PERFORMANCE: ${who}${what}.${how}`);
      }
      if (record?.notes) {
        detailParts.push(record?.character_name
          ? `ACCOUNT — ${record.character_name} (${record.participation_type || 'took part'}): ${record.notes}`
          : `NOTES: ${record.notes}`);
      }

      const rememberPerson = (id: any, name: any) => {
        if (!id || typeof id !== 'string' || character_ids.includes(id)) return;
        character_ids.push(id);
        character_names.push(name || '');
        people.push({ id, name: name || '' });
      };
      for (const person of [...(record?.participants || []), ...(record?.focus_characters || [])]) {
        rememberPerson(person?.id, person?.name);
      }
      if (record?.character_id) rememberPerson(record.character_id, record.character_name);
    }

    developments.push({
      key: `dev_${index}`,
      source_ids,
      type: records[0]?.type || 'story_event',
      title,
      event_date,
      venue,
      summary: summary.slice(0, 900),
      details: detailParts.join('\n').slice(0, 9000),
      people,
      character_ids,
      character_names,
      previously_reported,
    });
  }

  return { developments, byKey: new Map(developments.map((d) => [d.key, d])) };
}

/**
 * Was this article written from the newsroom's own list? Set by this file from the
 * structure of the plan — never by the writer's declaration.
 */
export function isOriginalReporting(article: any) {
  return !!article && typeof article === 'object' && article.is_original_reporting === true;
}

/**
 * Attach the real associations to the finished edition.
 *
 * The writer's own character_ids, character_names, story_event_ids and
 * is_original_reporting are discarded before anything is read from them: the returned
 * `source_key` is the single piece of provenance accepted, and it can only point at a
 * development the newsroom itself built from real records.
 */
export function classifyEditionArticles(editionData: any, { plan }: { plan?: EditionPlan } = {}) {
  if (!editionData) return editionData;
  const byKey = plan?.byKey || new Map<string, Development>();

  const assign = (article: any) => {
    if (!article || typeof article !== 'object') return article;
    const {
      source_key,
      character_ids,      // discarded: the writer never supplies associations
      character_names,    // discarded
      story_event_ids,    // discarded
      is_original_reporting, // discarded: provenance is decided here
      ...rest
    } = article;

    const development = typeof source_key === 'string' ? byKey.get(source_key.trim()) : null;

    if (!development) {
      // A piece from the newsroom's own list: it has no established person or event, and
      // its photograph can never depict one.
      return {
        ...rest,
        character_ids: [],
        character_names: [],
        story_event_ids: [],
        is_original_reporting: true,
        image_depicts_characters: false,
      };
    }

    return {
      ...rest,
      character_ids: development.character_ids,
      character_names: development.character_names,
      story_event_ids: development.source_ids,
      is_original_reporting: false,
    };
  };

  return {
    ...editionData,
    headliner: assign(editionData.headliner),
    sections: (editionData.sections || []).map(assign),
  };
}