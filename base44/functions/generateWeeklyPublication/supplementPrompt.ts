/**
 * supplementPrompt.ts — the editorial instruction for a SUPPLEMENTED edition of The Weekly.
 *
 * Reached when the period has eligible public stories, but not enough of them to fill an
 * edition. The real stories are reported exactly as they are, under the paper's existing
 * rules; the newsroom then adds original stories from its own list until the edition is
 * worth printing. Everything written from the supplementary direction is article-only
 * reporting set in the world's own listed places: nothing becomes a record anywhere.
 *
 * Nothing here is a second newspaper, a second generation pipeline or a competing source of
 * truth. It is the same edition, the same writer and the same output structure.
 */
import { buildFallbackPremisesBlock } from './fallbackPremises.ts';

type SupplementContext = {
  places?: any[];
  previous_articles?: any[];
};

export function buildSupplementPrompt({
  storyEventPrompt,
  context = null,
  distinctStoryCount = 0,
  targetArticles = 6,
}: {
  storyEventPrompt: string;
  context?: SupplementContext | null;
  distinctStoryCount?: number;
  targetArticles?: number;
}): string {
  const storyWord = distinctStoryCount === 1 ? 'story' : 'stories';
  return `${storyEventPrompt}

═══════════════════════════════════════════════════════════
SUPPLEMENTARY REPORTING — THE PAPER IS STILL THIN THIS WEEK
═══════════════════════════════════════════════════════════
The qualifying events above are the paper's REAL news and must be reported exactly as they are, under the same rules. This week they do not fill an edition: there ${distinctStoryCount === 1 ? 'is' : 'are'} only ${distinctStoryCount} distinct ${storyWord} to report, and a paper that thin is not printed.

The newsroom is therefore also working from its own story list. Write ADDITIONAL original articles, set in the world's own listed places below, until the edition carries at least ${targetArticles} articles in total (headliner plus sections). A supplementary article is ordinary reporting of this world: invented people, businesses and events that exist only inside the article.

RULES FOR THE SUPPLEMENTARY ARTICLES — VIOLATING THESE IS A SYSTEM FAILURE:
1. They are ORIGINAL stories. They never describe, extend, continue or contradict any of the qualifying events above, and are never presented as a development of one.
2. NO ESTABLISHED CHARACTER TAKES PART. Never give any character from this world an invented action, statement, achievement, relationship, allegation or experience. The people in a supplementary article exist only inside the article.
3. For every supplementary article: character_ids, character_names and story_event_ids MUST be empty arrays, and image_depicts_characters MUST be false.
4. Set each supplementary story in one of the places listed under SETTINGS, using that place's exact name, drawing on its premise groups and story notes. This is an exclusive list, not a suggestion.
5. Never use internal or meta language: no "fictional", "generated", "supplementary", "filler", "no events available", "based on", "inspired by". A reader must not be able to tell a supplementary article from any other article in this paper.
6. Report nothing private. No private experience, private Story Event or private matter may appear in this edition.
7. The structure, categories, bylines, image rules and length limits above are unchanged. Every article — real or supplementary — is written to the same standard: circumstances, decisions, consequences and stakes, never a bare announcement.
8. Select the headliner from the most newsworthy story in the finished edition. If a real story is the most significant, it is the headliner; otherwise a supplementary story may lead.

SETTINGS — the world's own listed places, with the editorial direction each supports:
${JSON.stringify(context?.places || [], null, 2)}

PREMISE GROUPS — draw each place's story from its own groups:
${buildFallbackPremisesBlock()}

ALREADY PRINTED — do not repeat these stories in different words:
${JSON.stringify((context?.previous_articles || []).slice(0, 40), null, 2)}`;
}