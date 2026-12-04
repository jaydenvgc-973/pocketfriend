import { base44 } from "@/api/base44Client";
import { buildCharacterInScene } from "@/lib/chatSceneCharacter";
import { resolveCoPresence } from "@/lib/coPresenceResolver";
import { resolveKnownCrossAccountCharacters } from "@/lib/knownCrossAccountCharacters";
import { setCrossAccountSubjects } from "@/lib/crossAccountSubjectRegistry";
import { buildSceneNameReferenceKey } from "@/lib/sceneIdentityAuthority";
import { buildInstantImagePresenceAuthority } from "@/lib/instantImagePresenceAuthority";
import { resolveInstantSpace } from "@/lib/instantImageSpace";

/**
 * useInstantImageAction
 *
 * Owns the "Instant Image" tap handler.
 *
 * It describes the character's ALREADY-EXISTING current scene, then hands that
 * description to the existing createImageMessage pipeline — the same pipeline a
 * character-generated image uses. Nothing is re-implemented here:
 *
 *   - The scene snapshot comes from the same resolved character location every
 *     other surface reads (buildCharacterInScene).
 *   - User physical presence comes from the shared co-presence resolver
 *     (resolveCoPresence), which reads UserSettings.user_current_location_id /
 *     user_presence_status against the character's resolved location.
 *   - Other people physically at that location come from the same character
 *     roster Chat already resolves image subjects against.
 *   - Identity binding is unchanged: when a person is named in the resulting
 *     prompt, createImageMessage's existing subject resolver binds that user ID
 *     / character ID to its authoritative avatar references.
 *
 * The only new work is telling the scene description WHO the established moment
 * actually contains, so the existing identity pathways have something to bind.
 */
export function useInstantImageAction({
  character,
  messages,
  messagesRef,
  createImageMessage,
  userSettings = null,
  currentUser = null,
  queryClient = null,
}) {
  const handleInstantImage = async () => {
    try {
      if (!character?.name) return;

      const allMessages = messagesRef?.current || messages || [];

      // Candidate narratives for this moment, newest first. Whether each one actually
      // belongs to THIS moment is decided below, from the place it asserts — never from
      // how long ago it was written.
      const candidateNarratives = [...allMessages]
        .reverse()
        .filter(
          msg =>
            msg?.is_narrative === true &&
            typeof msg?.content === "string" &&
            msg.content.trim()
        )
        .slice(0, 6)
        .map(msg => msg.content.trim());

      // Recent dialogue, unfiltered for now: a line that asserts a place other than the
      // character's current presence is removed below, once presence is resolved.
      const recentDialogueLines = allMessages
        .filter(
          msg =>
            !msg?.is_narrative &&
            typeof msg?.content === "string" &&
            msg.content.trim()
        )
        .slice(-4)
        .map(msg => ({
          speaker:
            msg.sender_type === "user"
              ? "User"
              : (msg.character_name || character.name),
          content: msg.content.trim(),
        }));

      const genderValue =
        typeof character.gender === "string"
          ? character.gender.trim()
          : null;

      const genderRule = genderValue
        ? `Stored character gender: ${genderValue}. Respect the stored value.`
        : `Character gender is unset/null. Do NOT assign or infer a gender.
           Do not use "woman", "man", "female", "male", she/her, or he/him.
           Use ${character.name} or gender-neutral language/them if necessary.`;

      // ── AUTHORITATIVE SCENE SNAPSHOT (same pathway every surface uses) ─────
      // The stored resolved_* fields can lag, and a record can even disagree with itself
      // (presence "home" while the stored location still names the workplace). The live
      // resolver needs the real location records to answer, so the same fetch the image
      // dispatch itself performs is loaded here and passed in — the description and the
      // image then resolve to one identical place instead of two.
      const _locations = await base44.functions
        .invoke('fetchAllLocationsForUser', {})
        .then(r => r?.data?.locations || r?.locations || [])
        .catch(() => []);
      const _locMap = _locations.length
        ? Object.fromEntries(_locations.map(l => [l.id, l]))
        : {};

      const characterInScene = buildCharacterInScene(character, _locMap);

      // ── THE ACTUAL SPACE INSIDE THAT PLACE ─────────────────────────────────
      // A property keeps its own name, but the person lives in ONE residence inside it:
      // 7868 Bahía Pl rather than "Meridian City", Apartment A3 rather than "Gateway House".
      // That residence is already on the record, so the moment is described from it instead
      // of from the whole city or building.
      const _sceneLocRecord = characterInScene.resolved_current_location_id
        ? _locMap[characterInScene.resolved_current_location_id] || null
        : null;
      // While at work that space is the BUSINESS inside the property; otherwise it is the
      // residence. Both already exist on the record with their own room names.
      const space = resolveInstantSpace(
        _sceneLocRecord,
        character,
        character.resolved_presence_status
      );

      const worldName =
        userSettings?.fictional_world_name ||
        currentUser?.full_name ||
        null;

      // ── USER PHYSICAL PRESENCE (shared co-presence resolver) ───────────────
      // Location-level truth only. Whether the user is in the SAME immediate room
      // is decided by the established narrative below — never assumed.
      const coPresence = resolveCoPresence(characterInScene, userSettings, worldName);

      // ── PRESENCE IS THE LOCATION AUTHORITY ─────────────────────────────────
      // A narrative may describe what is happening; it never establishes where the
      // character is. Any candidate that asserts a place other than the current presence
      // describes a moment that has passed and is removed here — not ranked lower,
      // removed. When nothing remains, the moment is built from presence and current
      // state alone: no applicable narrative is a normal, supported case.
      const presenceAuthority = buildInstantImagePresenceAuthority({
        character: characterInScene,
        presenceStatus: character.resolved_presence_status,
        locationMap: _locMap,
      });
      // ── SLEEP IS A STATE, NOT AN ACTIVITY ─────────────────────────────────
      // A sleeping character is ASLEEP. Whatever they were doing before — paperwork, cooking,
      // a shift — belongs to a moment that has passed and must never be depicted. While asleep
      // no activity, situation note, micro-narration or narrative is carried into the scene.
      const sleepingNow = ['sleeping', 'napping', 'passed_out'].includes(
        presenceAuthority.presenceStatus
      );

      const applicableNarratives = presenceAuthority.applicableNarratives(candidateNarratives);
      // Sleep changes WHAT THE CHARACTER IS DOING. It never changes where they are or who is
      // beside them. The applicable narrative is therefore kept while asleep: it is the only
      // record of the room and of the person in it with them, and discarding it removed the
      // person lying next to them from the image. The sleep instruction below strips any
      // activity from it; the place, the room and the company stay.
      // While asleep only the newest applicable narrative describes this state: sleep is one
      // continuous state, and anything earlier describes what happened before it.
      const narratives = sleepingNow ? applicableNarratives.slice(0, 1) : applicableNarratives;
      const latestNarrative = narratives[0] || null;

      // The character's own stored descriptive fields are context for this moment only when
      // they describe the place the character is actually at. An activity, situation note or
      // micro-narration left over from the workplace describes a moment that has passed, so
      // it is removed here exactly like a conflicting narrative — it is not passed on for the
      // description to weigh. Same for a recent line of dialogue that names another place.
      const activityHere =
        sleepingNow || presenceAuthority.assertsConflictingPlace(characterInScene.current_activity)
          ? null
          : characterInScene.current_activity;
      const situationHere =
        sleepingNow || presenceAuthority.assertsConflictingPlace(character.current_situation)
          ? null
          : character.current_situation;
      const microNarrationHere =
        sleepingNow || presenceAuthority.assertsConflictingPlace(character.daily_micro_narration)
          ? null
          : character.daily_micro_narration;

      const recentDialogue = (sleepingNow ? [] : recentDialogueLines)
        .filter(line => !presenceAuthority.assertsConflictingPlace(line.content))
        .map(line => `${line.speaker}: ${line.content}`)
        .join("\n");

      // ── KNOWN CROSS-ACCOUNT CHARACTERS (existing contact graph) ────────────
      // Registered so identity binding resolves them, and included below only
      // when they are physically at this same location.
      let crossAccountCharacters = [];
      try {
        crossAccountCharacters = await resolveKnownCrossAccountCharacters({
          originCharacter: character,
          user: currentUser,
        });
        setCrossAccountSubjects(crossAccountCharacters);
      } catch (_) { /* non-blocking */ }

      // ── WHO ELSE MAY APPEAR: ONLY PEOPLE THE NARRATIVE NAMES ───────────────
      // Sharing a property is not sharing a room. Someone who lives in the same house, or is
      // elsewhere in the same building, is NOT in this moment and is never a candidate. The
      // only people who may appear beside the character are those the APPLICABLE narrative —
      // the one consistent with the current presence — explicitly names as being in the same
      // immediate space. A location roster is never a source of subjects.
      const allCharacters = [
        ...(queryClient?.getQueryData?.(["characters", currentUser?.email]) || []),
        ...crossAccountCharacters,
      ];
      const charLocId = coPresence?.characterLocationId || null;
      const narrativesText = narratives.join("\n").toLowerCase();
      // A narrative names people the way people do — by first name. Matching only the full
      // display name missed "Jayden" in "Ethan and Jayden are asleep in their bed together",
      // so the person the moment placed in the room was never a candidate.
      const namedInNarrative = (name) => {
        if (!name) return false;
        return String(name)
          .toLowerCase()
          .split(/\s+/)
          .filter(word => word.length >= 3)
          .some(word => {
            const escaped = word.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
            return new RegExp(`(^|[^a-z])${escaped}([^a-z]|$)`).test(narrativesText);
          });
      };

      // ── IS THE USER IN THIS MOMENT? ────────────────────────────────────────
      // Presence is the LOCATION authority. It is not a veto over the people the current
      // moment places in the room: a narrative that names the user beside the character —
      // "Ethan and Jayden are asleep in their bed together" — is evidence of the same
      // immediate space, and it is current, because that narrative's own place already
      // matches the character's presence. A sleeping character does not remove the person
      // in bed with them. A user the app can place somewhere else is not in this room.
      const userLocationId = userSettings?.user_current_location_id || null;
      const userPresenceStatus = userSettings?.user_presence_status || 'away';
      const userSharesLocation = !!(userLocationId && charLocId && userLocationId === charLocId);
      const userNamedInMoment = !!worldName && namedInNarrative(worldName);
      const userElsewhere = !!userLocationId && !userSharesLocation;
      const userInThisMoment = userNamedInMoment
        ? !userElsewhere
        : (userSharesLocation && userPresenceStatus !== 'away');
      // Named in the applicable narrative: the cast already contains them by identity, so the
      // wording of the description cannot drop them again.
      const userForcedIntoCast = userNamedInMoment && !userElsewhere;

      // The shared co-presence block speaks about the location registry. When the current
      // moment itself places the user in the room, that block must not argue them out of it.
      const coPresenceBlock = (userInThisMoment && !coPresence?.userIsHereWithCharacter)
        ? `\n\nCO-PRESENCE — CORRECTED FOR THIS MOMENT:\n${worldName || 'The user'} IS in the same immediate space as ${character.name} right now. The registry entry alone says otherwise; it records where each person is registered, not who is in this room in this moment. The applicable narrative above is the evidence, and it governs who is in frame.\n`
        : (coPresence?.promptBlock || "");

      const othersHere = allCharacters
        .filter(
          c =>
            c &&
            c.id !== character.id &&
            c.status !== "deleted" &&
            c.status !== "merged" &&
            charLocId &&
            c.resolved_current_location_id === charLocId &&
            namedInNarrative(c.display_name || c.name)
        )
        .map(c => {
          const name = c.display_name || c.name;
          const state = c.resolved_presence_status || "here";
          return name ? `${name} (${state})` : null;
        })
        .filter(Boolean);

      const sceneState = [
        `CURRENT CHARACTER / PRIMARY SUBJECT: ${character.name}`,
        characterInScene.resolved_current_location_name
          ? `CURRENT LOCATION: ${characterInScene.resolved_current_location_name}`
          : null,
        space?.name
          ? `THE EXACT SPACE THEY ARE IN: ${space.name} — ${
              space.kind === 'workplace'
                ? 'the business they work at inside that property'
                : 'the residence they live in inside that property'
            }. Depict them inside it, in one of its own rooms${
              space.zones.length ? `: ${space.zones.join(', ')}` : ''
            }.`
          : null,
        (userSettings?.user_current_location_name || coPresence?.userLocationName)
          ? `USER'S CURRENT LOCATION: ${userSettings?.user_current_location_name || coPresence?.userLocationName}`
          : null,
        userInThisMoment
          ? `USER IN THIS MOMENT: YES — ${worldName} is in the same immediate space as ${character.name} right now and must be depicted with them.`
          : null,
        activityHere
          ? `CURRENT ACTIVITY: ${activityHere}`
          : null,
        situationHere
          ? `CURRENT SITUATION: ${situationHere}`
          : null,
        microNarrationHere
          ? `CURRENT MICRO NARRATION: ${microNarrationHere}`
          : null,
        `AUTHORITATIVE LOCATION — the only place this image can take place: ${presenceAuthority.locationName || "unknown"}`,
        `AUTHORITATIVE PRESENCE: ${presenceAuthority.presenceStatus || "unknown"}`,
        sleepingNow
          ? `SLEEP STATE — ${character.name} IS ASLEEP RIGHT NOW. Depict them asleep, eyes closed, in bed or wherever they are resting at that location. They are NOT working, NOT reading paperwork, NOT cooking, NOT standing, NOT moving. Any earlier activity is a moment that has passed and must not be shown.`
          : null,
        applicableNarratives.excludedCount > 0
          ? `${applicableNarratives.excludedCount} narrative(s) describe a place other than the current presence. They are outdated, have been removed, and must not be used.`
          : null,
        latestNarrative
          ? sleepingNow
            ? `APPLICABLE NARRATIVE (the current moment — ${character.name} is ASLEEP in it: take the place, the room and the people it names, and nothing they were doing before): ${latestNarrative}`
            : `APPLICABLE NARRATIVE (consistent with the current presence — use it for the activity, the room and who is taking part): ${latestNarrative}`
          : `NO APPLICABLE NARRATIVE for this moment. Do not substitute an earlier one. Build the moment from the authoritative location, the current activity and the character's current state.`,
        narratives.length > 1
          ? `PRECEDING APPLICABLE NARRATIVES (the scene leading into this moment):\n${narratives.slice(1).join("\n")}`
          : null,
        worldName ? `USER IDENTITY (world name): ${worldName}` : null,
        othersHere.length > 0
          ? `PEOPLE THE APPLICABLE NARRATIVE NAMES IN THE SAME IMMEDIATE SPACE: ${othersHere.join(", ")}`
          : `PEOPLE THE APPLICABLE NARRATIVE NAMES IN THE SAME IMMEDIATE SPACE: none. Nobody else may appear in this image.`,
      ]
        .filter(Boolean)
        .join("\n");

      // The exact space this moment is inside, and — while at work — that they are working in it.
      const spaceRule = space?.name
        ? `THE EXACT SPACE — ${character.name} is inside ${space.name} right now${
            space.kind === 'workplace'
              ? ', the business they work at inside that property'
              : ', the residence they live in inside that property'
          }. This image is inside THAT space, in one of its own rooms${
            space.zones.length ? `: ${space.zones.join(', ')}` : ''
          }. Never depict a room, furniture or fixture that space does not have: a workplace with
no bed never has a bed, and someone at work is never lying down or asleep.`
        : '';
      const workRule = space?.kind === 'workplace'
        ? `${character.name} IS AT WORK at ${space.name} right now. Depict them working there, in
the room of that business that fits what they are doing. Their work clothing is resolved
separately — never invent an outfit or add clothing they would not wear there.`
        : '';

      const sceneResult =
        await base44.integrations.Core.InvokeLLM({
          prompt: `
Create ONE concise image-generation description of what is happening
RIGHT NOW with the current character.

This is an Instant Image of the character's ALREADY-EXISTING current scene.
Do not create a new scenario and do not progress the story.

AUTHORITY:

${sceneState}

${coPresenceBlock}

${genderRule}

RULES:

LOCATION AUTHORITY — ABSOLUTE, READ THIS FIRST:

${presenceAuthority.locationName || "The authoritative location above"} is where this
image takes place. Nothing may move it: not a narrative, not an earlier message, not a
promise, not a plan, not recent dialogue, and not where the character worked earlier.

A narrative is CONTEXT ONLY. It may tell you what the character is doing, which room of
that place they are in, and who is with them there. If a narrative — or any part of it —
describes the character somewhere other than the authoritative location, that narrative
belongs to a moment that has passed: ignore it completely, including its activity, its
place and any people it mentions. Never carry its workplace, its work activity or its
participants into this image.

There is no applicable narrative in many moments. That is normal and is never permission
to invent a scenario or reach back for an old one: use the authoritative location, the
current activity and the character's current state, and depict one concrete ordinary
thing they are doing there right now.

The character's job, employer and workplace are NOT part of this image unless the
authoritative presence above says they are at work. Never include a yard, workshop,
office, site, job tools, work clothing or work tasks that belong to another place —
even when the character's occupation, an earlier message or a chat entry names it.

${spaceRule}

${workRule}

The current character is the default primary image subject.

Recent Chat/Text dialogue is SECONDARY information only. It may help with
expression or mood, but it must NOT relocate the character.

The user saying where the USER is does not move the character there.

WHO IS ACTUALLY IN THIS IMAGE:

- Start from what the established moment says is happening in that immediate
  space. The only people who may be depicted are the current character and the
  people the applicable narrative explicitly names as being in that same space.
  Anyone else — housemates, family, people in another room of the same home —
  is NOT in this image.

- ${worldName || "The user"} IS IN THIS IMAGE when the established moment places them in
  the same immediate space as ${character.name}. The applicable narrative naming them
  there — "Ethan and Jayden are asleep in their bed together" — IS that evidence. It is
  current, not stale: the moment's own place already matches where the character is.
  The co-presence status is a location registry, not a veto over who is in the room, and
  a sleeping character never removes the person beside them. When they are in this
  moment, write their name (${worldName || "the user"}) explicitly into the description —
  for example "${worldName || "the user"} asleep beside ${character.name}" — because
  naming them is what binds their real, established appearance. Do NOT describe their
  face, body, age or clothing.

- If the established moment places ${worldName || "the user"} in a different room
  or zone, or does not place them in the moment at all, leave them out. Sharing a
  home or property is NOT sharing the room.

- NOBODY ELSE IS A CANDIDATE. This image contains ${character.name} and, at most,
  a person the applicable narrative above EXPLICITLY names as being in the same
  immediate space at this moment. Living in the same house, sharing the same
  property, or being somewhere else in the same building is NOT being in this
  moment — different rooms are different rooms. If the narrative does not name
  them, they are not in this image. When in doubt, leave them out. Always name
  ${character.name} rather than using only a pronoun, so nobody is ambiguous.

${sleepingNow ? `- ${character.name} IS ASLEEP. Depict them asleep, eyes closed, in bed or
  wherever they are resting. No work, no paperwork, no cooking, no standing, no
  activity of any kind. Being asleep is a state, not solitude: anyone the narrative
  places in that same bed or room stays in frame, also resting.` : ""}

- A mentioned person is not a present person. Discussing, messaging, remembering
  or planning about someone never puts them in this image.

- NEVER write the name of anyone who is not physically in the image. If someone
  is only being talked about, texted, missed or thought about, the description
  must not contain their name at all — describe only what is actually in frame.

- FORMAT — when anyone other than ${character.name} is in the image, the
  description MUST begin with the exact prefix "[JOINT] " followed by the
  description. That prefix is this system's existing signal that the image holds
  the character together with other people. If ${character.name} is the only
  person in frame, do NOT use the prefix.

- Do not invent anyone entering, approaching, smiling, touching, walking over or
  sitting down. Do not invent a room or location when the character already has
  one. Do not invent a person who is not in the established moment.

- Do not describe or reinterpret anyone's identity, face, body, or wardrobe. The
  existing image system already handles those authorities.

Capture the current moment only.

RECENT DIALOGUE — SECONDARY CONTEXT ONLY:
${recentDialogue || "No additional dialogue context needed."}

Return ONLY the concise image prompt.
`
        });

      const scenePrompt =
        typeof sceneResult === "string"
          ? sceneResult
          : sceneResult?.response ||
            sceneResult?.text ||
            sceneResult?.content;

      if (!scenePrompt?.trim()) {
        console.error("[Instant Image] Scene prompt was empty");
        return;
      }

      // ── CAST BINDING — BY ID, NEVER BY GUESS ──────────────────────────────
      // The people this moment can contain are already resolved by ID above: the
      // character, anyone physically at this location, and the user only when the
      // co-presence truth places them here. The description decides which of them it
      // depicts; each one it names is bound to their authoritative identity, so no
      // participant has to be re-identified from wording afterwards.
      const castCandidates = [
        { type: 'character', id: character.id, name: character.name },
        ...allCharacters
          .filter(c => c && c.id !== character.id && charLocId &&
            c.resolved_current_location_id === charLocId &&
            c.status !== 'deleted' && c.status !== 'merged' &&
            c.resolved_presence_status !== 'deceased' &&
            namedInNarrative(c.display_name || c.name))
          .map(c => ({ type: 'character', id: c.id, name: c.display_name || c.name })),
        ...(userInThisMoment && worldName
          ? [{ type: 'user', id: currentUser?.id || null, name: worldName }]
          : []),
      ];
      const promptLower = scenePrompt.toLowerCase();
      const participants = castCandidates.filter(
        p => (p.type === 'character' && p.id === character.id) ||
             (p.type === 'user' && userForcedIntoCast) ||
             (p.name && promptLower.includes(p.name.toLowerCase()))
      );

      // ── INDIVIDUAL IDENTITY BINDING — NAME + ID, NEVER A JOINT PLACEHOLDER ──
      // The [JOINT] marker is only the description model's multi-subject signal, and it
      // has already done its job: every person it named is bound above by their own
      // resolved identity. It is not part of the generation prompt and never stands in
      // for the individual identities. Each subject in the prompt is instead mapped to
      // exactly one bundle — their own name, their own Character ID or User ID, and
      // their own visual identity references — using the established Name Reference Key
      // that Media Grid already uses. The same requirement applies to one subject or
      // several.
      const keyParticipants = participants
        .filter(p => p && p.name)
        .map(p => ({ name: p.name, id: p.id, isUser: p.type === 'user' }));
      const nameReferenceKey = buildSceneNameReferenceKey(keyParticipants);
      const descriptivePrompt = scenePrompt
        .trim()
        .replace(/^\[(JOINT|CHARACTER|USER)\]\s*/i, '')
        .trim();
      const boundPrompt = nameReferenceKey
        ? `${nameReferenceKey}${descriptivePrompt}`
        : descriptivePrompt;

      // instantMoment marks this as the character's CURRENT moment, so the resolved
      // presence and the narrative's own room are the request's location authority.
      // A character sending a photo of some other place is not marked and keeps using
      // the place its prompt describes.
      await createImageMessage(boundPrompt, 300, { participants, instantMoment: true });
    } catch (err) {
      console.error("[Instant Image] Failed:", err);
    }
  };

  return { handleInstantImage };
}