/**
 * participants.ts — who an article is actually about.
 *
 * The Weekly already knows which established characters a story involved: the StoryEvent's
 * participant and Focus character IDs, and the character ID carried by a participation or
 * public-record entry. That authoritative association — not a name in the finished prose,
 * and not a flag the editor model happened to set — decides who appears in an article's
 * photograph.
 *
 * Two rules that must both hold at once:
 *   • An ACTUAL story keeps its people, including when the editorial model returned
 *     incomplete associations: the existing name-based recovery resolves them.
 *   • An article written from the newsroom's own list has no established person at all,
 *     so nothing is ever resolved into it — not an id, not a name in its prose.
 */
import { isOriginalReporting } from './origin.ts';

export type SourcePerson = { id: string; name: string };

export type ParticipantIndex = {
  /** source record id → the people that record says took part */
  participantsBySourceId: Map<string, SourcePerson[]>;
  /** character id → the name the source record carries */
  knownPeople: Map<string, string>;
  /** established name → character id */
  nameToIdMap: Record<string, string>;
};

const LOOKS_LIKE_ID = /^[0-9a-f]{20,}$/i;

export const normalizeText = (value: any) =>
  String(value || '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();

export const nameMentioned = (text: any, name: any) => {
  const body = normalizeText(text);
  const wanted = normalizeText(name);
  if (!body || !wanted) return false;
  if (body.includes(wanted)) return true;
  const words = wanted.split(' ').filter((w) => w.length > 2);
  const last = words[words.length - 1];
  return !!last && new RegExp(`(^| )${last}( |$)`).test(body);
};

export function buildParticipantIndex(material: any[] = []): ParticipantIndex {
  const participantsBySourceId = new Map<string, SourcePerson[]>();
  const knownPeople = new Map<string, string>();

  const rememberPerson = (id: any, name: any) => {
    if (!id || typeof id !== 'string') return;
    if (!knownPeople.has(id) || (!knownPeople.get(id) && name)) knownPeople.set(id, name || '');
  };

  for (const m of material || []) {
    if (m?.type === 'story_event') {
      const people = [...(m.participants || []), ...(m.focus_characters || [])].filter((p) => p && p.id);
      participantsBySourceId.set(m.id, people);
      people.forEach((p) => rememberPerson(p.id, p.name));
    } else if (m?.character_id) {
      participantsBySourceId.set(m.id, [{ id: m.character_id, name: m.character_name || '' }]);
      rememberPerson(m.character_id, m.character_name);
    }
  }

  const nameToIdMap: Record<string, string> = {};
  for (const [id, name] of knownPeople) { if (name) nameToIdMap[name] = id; }

  return { participantsBySourceId, knownPeople, nameToIdMap };
}

/** Every established character an article is about, by authoritative ID. */
export function resolveArticleParticipants(article: any, index: ParticipantIndex): string[] {
  // An article written from the newsroom's own list has no established participant: its
  // people exist only inside the article, so nothing is resolved into it.
  if (isOriginalReporting(article)) return [];

  const ids = new Set<string>();
  const { participantsBySourceId, knownPeople, nameToIdMap } = index;

  const linkedSources = (article?.story_event_ids || []).filter((sid) => participantsBySourceId.has(sid));
  for (const sourceId of linkedSources) {
    for (const person of participantsBySourceId.get(sourceId) || []) ids.add(person.id);
  }

  for (const token of article?.character_ids || []) {
    const value = typeof token === 'string' ? token.trim() : '';
    if (!value) continue;
    if (nameToIdMap[value]) { ids.add(nameToIdMap[value]); continue; }
    if (knownPeople.has(value)) { ids.add(value); continue; }
    if (LOOKS_LIKE_ID.test(value)) ids.add(value);
  }

  // No authoritative story link survived onto the article: identify its people by the
  // exact names the source records already carry. Still resolved to real records — never
  // to a name the image generator has to guess at.
  if (linkedSources.length === 0 && ids.size === 0) {
    const prose = normalizeText([article?.title, article?.subtitle, article?.body].filter(Boolean).join(' '));
    if (prose) {
      for (const [id, name] of knownPeople) {
        const wanted = normalizeText(name);
        if (wanted && prose.includes(wanted)) ids.add(id);
      }
    }
  }

  return [...ids];
}

/**
 * Who is in this photograph. A participant the scene description actually names is
 * depicted, whatever the editorial flag says — the scene prompt is the closest statement
 * of what the image shows. Otherwise the flag decides, and an article with no identified
 * person stays a general event photograph. Everyone mentioned in the prose is not dragged
 * into the frame.
 */
export function resolveArticleDepictedIds(article: any, index: ParticipantIndex): string[] {
  if (!article?.image_prompt) return [];
  if (isOriginalReporting(article)) return [];
  const ids = resolveArticleParticipants(article, index);
  const named = ids.filter((id) => nameMentioned(article.image_prompt, index.knownPeople.get(id) || ''));
  if (named.length) return named.slice(0, 4);
  if (article.image_depicts_characters === false) return [];
  return ids.slice(0, 4);
}