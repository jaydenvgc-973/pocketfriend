/**
 * origin.ts — how an edition decides what kind of week it is, and where each article came from.
 *
 * Two different questions, kept apart on purpose:
 *
 *   1. Is there enough eligible material to print this week?
 *      Answered from the substance of the reporting itself — how much was actually written
 *      about what happened — never from a count of records, developments or articles.
 *
 *   2. Did this article come from an eligible source, or from the newsroom's own list?
 *      Answered by the writer declaring it, and then checked against evidence: an identifier
 *      only counts when the article itself corroborates the record it points at. A model can
 *      attach a real identifier to a story it invented, so the identifier alone proves nothing.
 */

/** Normalized title, used only to group records that describe the same development. */
const normalizeTitle = (value) => String(value || '').trim().toLowerCase().replace(/\s+/g, ' ');

/**
 * REFERENCE ISSUE SUBSTANCE — the paper's own established fullness.
 *
 * Edition 19 (a headliner, two secondary articles and its Around Town items) is the reference
 * for a satisfactory issue, and its written substance is roughly this many words of actual
 * reporting. This is a measure of how much there is to say, not a number of developments and
 * not an article quota: a week that produces more is reported as it is, and a week with real
 * reporting that cannot carry a whole issue keeps its stories and is filled out.
 */
export const REFERENCE_ISSUE_WORDS = 220;

/** The words of actual reporting a single source record carries. */
function substanceOf(record) {
  const text = [
    record?.plot,
    record?.description,
    record?.narrative_preview,
    record?.notes,
    record?.impact_summary,
    record?.role_description,
  ]
    .filter(Boolean)
    .join(' ');
  return text.trim().split(/\s+/).filter(Boolean).length;
}

/**
 * How much reporting this period actually holds.
 *
 * Records describing one development are counted once, at the depth of the fullest account of
 * it, so a Story Event with a participation row per participant is not five stories. What
 * decides sufficiency is the total written substance of the distinct developments.
 */
export function assessStoryCoverage(material: any[] = []) {
  const byDevelopment = new Map();
  (material || []).forEach((record) => {
    const key = normalizeTitle(record?.title);
    if (!key) return;
    byDevelopment.set(key, Math.max(byDevelopment.get(key) || 0, substanceOf(record)));
  });

  const substance = [...byDevelopment.values()].reduce((sum, words) => sum + words, 0);
  return {
    developments: byDevelopment.size,
    substance_words: substance,
    sufficient: substance >= REFERENCE_ISSUE_WORDS,
  };
}

/**
 * Was this article written from the newsroom's own list rather than from a source record?
 *
 * Only the writer's own declaration counts. An empty story_event_ids array does NOT make an
 * article autonomous: the editorial model routinely returns incomplete associations for real
 * stories, and the existing recovery mechanism resolves those by the names the source records
 * already carry. Treating a missing id as "autonomous" would strip a real story of the
 * established characters who were actually there.
 */
export function isOriginalReporting(article) {
  return !!article && typeof article === 'object' && article.is_original_reporting === true;
}

/**
 * Does the article itself corroborate the record it points at?
 *
 * An identifier can be attached to a story it has nothing to do with, so an identifier is only
 * evidence when the article shows it is about that record: the record's own title appears in
 * the article, or a person the record establishes appears in the article. Both directions are
 * safe — a real story about a real event naturally names it, and a story the newsroom invented
 * cannot accidentally reproduce another record's title and people.
 */
function corroborates(article, record) {
  const haystack = [article?.title, article?.subtitle, article?.body, article?.image_caption]
    .filter(Boolean)
    .join(' ')
    .toLowerCase();
  const named = (article?.character_names || []).map((n) => String(n).toLowerCase());

  const title = normalizeTitle(record?.title);
  if (title && title.length > 6 && haystack.includes(title)) return true;

  const people = [
    ...(record?.participants || []).map((p) => p?.name),
    ...(record?.focus_characters || []).map((p) => p?.name),
    record?.character_name,
  ].filter(Boolean);

  return people.some((name) => {
    const lower = String(name).toLowerCase();
    return haystack.includes(lower) || named.includes(lower);
  });
}

/**
 * Apply the autonomous-reporting protection to the articles that declared themselves original,
 * and to those only.
 *
 * A declaration contradicted by evidence the writer supplied is not trusted: identifiers that
 * the article's own words corroborate are kept, because the story really is about those
 * records. Identifiers that nothing in the article supports are discarded, so an invented
 * story cannot acquire an established person or an established event.
 *
 * The declaration travels on the returned article object, so every later stage — the
 * participant resolution, the photograph, the saved edition — reads the same answer from the
 * same object. Nothing is tracked by object identity.
 */
export function classifyEditionArticles(editionData, { supplement, material = [] } = {}) {
  if (!editionData) return editionData;

  const recordsById = new Map();
  // A person's id lives inside a record's participant list rather than being a record of its
  // own, so their established name is indexed too: that is what an article can corroborate.
  const nameById = new Map();
  (material || []).forEach((record) => {
    if (record?.id) recordsById.set(record.id, record);
    (record?.participants || []).forEach((p) => { if (p?.id && p?.name) nameById.set(p.id, p.name); });
    (record?.focus_characters || []).forEach((p) => { if (p?.id && p?.name) nameById.set(p.id, p.name); });
    if (record?.character_id && record?.character_name) nameById.set(record.character_id, record.character_name);
  });

  const protect = (article) => {
    if (!article || typeof article !== 'object') return article;

    // A week with enough real news: every article came from a source record by definition,
    // so the writer's own opinion about origin is discarded rather than trusted. Without
    // this, a writer that marked a real story "original" would silence the recognition of
    // the people who were actually there.
    if (!supplement) {
      const { is_original_reporting, ...rest } = article;
      return rest;
    }

    if (!isOriginalReporting(article)) return article;

    const characterIds = Array.isArray(article.character_ids) ? article.character_ids : [];
    const eventIds = Array.isArray(article.story_event_ids) ? article.story_event_ids : [];

    const corroboratedCharacters = characterIds.filter((id) => {
      const record = recordsById.get(id);
      if (record) {
        // A participation or public-record row is the person themselves.
        return corroborates(article, record.character_id === id ? { ...record, character_name: record.character_name } : record);
      }
      // A person established by a record's participant list: their own name is the evidence.
      const name = nameById.get(id);
      return !!name && corroborates(article, { character_name: name });
    });

    const corroboratedEvents = eventIds.filter((id) => {
      const record = recordsById.get(id);
      return !!record && corroborates(article, record);
    });

    // Nothing in the article supports any identifier: this is the newsroom's own story.
    if (corroboratedCharacters.length === 0 && corroboratedEvents.length === 0) {
      return {
        ...article,
        character_ids: [],
        character_names: [],
        story_event_ids: [],
        image_depicts_characters: false,
      };
    }

    // Evidence exists, so the story is an established one: keep what it supports, and only
    // the names those supported records actually establish.
    const supportedNames = new Set(
      [...corroboratedCharacters, ...corroboratedEvents]
        .map((id) => recordsById.get(id))
        .flatMap((record) => [
          record?.character_name,
          ...(record?.participants || []).map((p) => p?.name),
          ...(record?.focus_characters || []).map((p) => p?.name),
        ])
        .filter(Boolean)
        .map((name) => String(name).toLowerCase())
    );
    const { is_original_reporting, ...rest } = article;
    return {
      ...rest,
      character_ids: corroboratedCharacters,
      character_names: (article.character_names || []).filter((name) =>
        supportedNames.has(String(name).toLowerCase())
      ),
      story_event_ids: corroboratedEvents,
    };
  };

  return {
    ...editionData,
    headliner: protect(editionData.headliner),
    sections: (editionData.sections || []).map(protect),
  };
}