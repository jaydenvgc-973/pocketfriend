/**
 * origin.ts — how an edition decides what kind of week it is, and where each article
 * came from.
 *
 * Two different questions, kept apart on purpose:
 *
 *   1. Is there enough eligible material to print this week?
 *      Answered from the source records, never from a fixed article quota.
 *
 *   2. Did this article come from an eligible source, or from the newsroom's own list?
 *      Answered by the writer declaring it, and carried on the article itself, so the
 *      answer survives every later transformation of that article object. It is never
 *      inferred from a missing id: an actual story whose returned associations were
 *      incomplete is still an actual story, and the existing recovery pathway must be
 *      allowed to find its people.
 */

/** Normalized title, used only to group records that describe the same development. */
const normalizeTitle = (value) => String(value || '').trim().toLowerCase().replace(/\s+/g, ' ');

/**
 * REFERENCE FULLNESS — the paper's own established standard.
 *
 * Edition 19 (headliner, two secondary articles and its Around Town items) is the
 * established reference for a satisfactory issue, so that is the bar: a headliner and
 * two secondary stories. It is a floor for deciding whether to supplement, NOT a target
 * article count and NOT a quota — a week that produces more is reported as it is, and a
 * week below it keeps its real stories and is filled out to read like a normal issue.
 */
export const SUFFICIENT_DEVELOPMENTS = 3;

/**
 * How many distinct developments this period actually offers. Several records often
 * describe one development — a Story Event, one participation row per participant and a
 * public record for each of them are one story, not five — so they are grouped by title.
 */
export function assessStoryCoverage(material: any[] = []) {
  const developments = new Set(
    (material || []).map((m) => normalizeTitle(m?.title)).filter(Boolean)
  );
  return {
    developments: developments.size,
    sufficient: developments.size >= SUFFICIENT_DEVELOPMENTS,
  };
}

/**
 * Was this article written from the newsroom's own list rather than from a source record?
 *
 * Only the writer's own declaration counts. An empty story_event_ids array does NOT make
 * an article autonomous: the editorial model routinely returns incomplete associations
 * for real stories, and the existing recovery mechanism resolves those by the names the
 * source records already carry. Treating a missing id as "autonomous" would strip a real
 * story of the established characters who were actually there.
 */
export function isOriginalReporting(article) {
  return !!article && typeof article === 'object' && article.is_original_reporting === true;
}

/**
 * Apply the autonomous-reporting protection to the articles that declared themselves
 * original, and to those only.
 *
 * The declaration travels on the returned article object, so every later stage — the
 * participant resolution, the photograph, the saved edition — reads the same answer from
 * the same object. Nothing is tracked by object identity, so a replaced or copied article
 * cannot lose its protection or gain another article's.
 */
export function classifyEditionArticles(editionData, { supplement } = {}) {
  if (!editionData) return editionData;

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

    // A DECLARATION CONTRADICTED BY THE WRITER'S OWN IDS IS NOT TRUSTED.
    //
    // Record identifiers cannot be invented: they only ever come from the eligible material
    // the writer was given. So an article that calls itself original while returning a
    // character or story-event id is an established story the writer mislabelled — the exact
    // weakness that removed real people from a real story. The ids are the evidence, so they
    // win, and the article keeps its associations and its imagery.
    //
    // The opposite direction is unaffected: an article the newsroom wrote from its own list
    // has no record id to return, so it still cannot acquire anyone's associations.
    const returnedRecordIds = [
      ...(Array.isArray(article.character_ids) ? article.character_ids : []),
      ...(Array.isArray(article.story_event_ids) ? article.story_event_ids : []),
    ].filter((id) => typeof id === 'string' && id.trim().length > 0);

    if (returnedRecordIds.length > 0) {
      const { is_original_reporting, ...rest } = article;
      return rest;
    }

    return {
      ...article,
      character_ids: [],
      character_names: [],
      story_event_ids: [],
      image_depicts_characters: false,
    };
  };

  return {
    ...editionData,
    headliner: protect(editionData.headliner),
    sections: (editionData.sections || []).map(protect),
  };
}