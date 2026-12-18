/**
 * sendWorldPhoneMessage
 *
 * Shared backend function for all World Phone character-to-character messaging.
 * Called from two paths:
 *   - "user_instruction": user explicitly told Character A to text/call/message Character B
 *   - "character_action": character's LLM response claimed it sent a message to someone
 *
 * DESIGN RULES:
 * - Canonical key format: "world_phone::${sortedA}::${sortedB}" — matches WorldContactsPopup exactly
 * - Conversation type: "direct" for active_created↔active_created, "npc" otherwise
 * - ONE outbound Message record + ONE inbound response from Character B's own LLM pipeline
 * - Character A may NOT claim Character B responded unless Character B's record actually exists
 * - Memory + fictional_relationships updates delegated to syncBilateralCharacterConversation
 * - If Message write fails → return success:false → caller must not let character claim it was sent
 * - owner_email scoping only — never created_by
 *
 * CRITICAL BEHAVIOR:
 * - After sending, Character B generates their OWN response using their own context/memory/mood
 * - Character A's dialogue text must NOT include invented summaries of Character B's reply
 * - Only after Character B's Message record exists does bilateral memory get written
 */
import { createClientFromRequest } from 'npm:@base44/sdk@0.8.31';

/**
 * WORLD PHONE BOUNDARY GUARD (inline — no local imports in Deno functions)
 *
 * World Phone is communication-only. It must NEVER contain narrative records.
 * Any message payload with is_narrative truthy is rejected before write.
 * This is a permanent system-level guard. The root cause of the June 2026
 * contamination was that narrative records were written into world_phone
 * conversations. This guard prevents that at the write layer.
 */
function assertNotNarrative(payload, callerLabel) {
  const isNarrativeTruthy =
    payload.is_narrative === true ||
    payload.is_narrative === 1 ||
    payload.is_narrative === '1' ||
    payload.is_narrative === 'true';
  if (isNarrativeTruthy) {
    throw new Error(
      `[WORLD_PHONE_BOUNDARY_VIOLATION] ${callerLabel} attempted to write a narrative record ` +
      `(is_narrative=${JSON.stringify(payload.is_narrative)}) to a World Phone conversation. ` +
      `World Phone is communication-only. Narrative content must target direct user↔character conversations.`
    );
  }
}

Deno.serve(async (req) => {
  try {
    const base44 = createClientFromRequest(req);
    // auth.me() may return null when called from automation/function context (no user session).
    // Security is maintained by ownerEmail scoping on all entity operations below.
    const user = await base44.auth.me().catch(() => null);

    // If called from a real user session, validate ownership.
    // If called from automation/function context (no session), ownerEmail param is authoritative.
    // We do NOT block non-session callers — they must supply a valid owner_email.

    const {
      sender_character_id,
      recipient_identifier,       // character ID or name string — may be null for pronoun intents
      requested_message,          // raw message content to send
      image_url,                  // optional: image URL for image sends
      image_description,          // optional: caption/description for image
      image_analysis_status,      // optional: 'complete' | 'pending' | 'failed'
      image_analysis_is_transport_metadata, // true = description is routing metadata, not image analysis
      message_type,               // optional: 'text' | 'image' (default: 'text')
      source,                     // "user_instruction" | "character_action"
      user_instruction_context,   // optional: the raw user command (e.g. "text him") — used when requested_message is null to generate content
      recent_conversation_context, // optional: last N messages of the chat — used to recover pending intent (e.g. "send the message" after "I need the photos")
      current_chat_message_id,    // source message ID in the active chat conversation
      current_conversation_id,    // active chat conversation ID (not the WP thread)
      owner_email,
      generate_recipient_response, // optional: if true, generate Character B's response now
      // Pronoun resolution: when user says "text him/her/them", pass recent message text
      // so we can resolve the pronoun to a known contact name
      pronoun_context,            // optional: recent conversation text to resolve pronoun recipient
      // Media Gallery send tracking (non-destructive, written to new message only)
      needs_detailed_visual_analysis, // true = no original context, trigger detailed visual analysis
      source_media_message_id,    // original gallery message ID
      source_media_url,           // original gallery image URL
      source_media_had_prompt,    // was original context present
      source_media_had_generation_context,
      autonomy_marker,
    } = await req.json();

    // Allow null recipient_identifier when pronoun_context is provided — will be resolved below
    if (!sender_character_id || (!recipient_identifier && !pronoun_context)) {
      return Response.json({
        success: false,
        error: 'Missing required fields: sender_character_id, and either recipient_identifier or pronoun_context',
      }, { status: 400 });
    }

    // Image sends must have image_url; text sends must have requested_message OR user_instruction_context
    const isImageSend = message_type === 'image';
    if (isImageSend && !image_url) {
      return Response.json({
        success: false,
        error: 'Image send requires image_url',
      }, { status: 400 });
    }
    if (!isImageSend && !requested_message && !user_instruction_context) {
      return Response.json({
        success: false,
        error: 'Text send requires requested_message or user_instruction_context',
      }, { status: 400 });
    }

    // ownerEmail: from payload if present (automation callers), else from session user.
    // If neither is available, fail fast — all entity operations require a scope.
    const ownerEmail = owner_email || user?.email;
    if (!ownerEmail) {
      return Response.json({ success: false, error: 'owner_email is required when calling without a user session' }, { status: 400 });
    }
    const warnings = [];
    // Kept for the failure path: a Servicio Hybrid whose own communication failed investigates it.
    let failureSender = null;

    // ── LOAD SENDER ────────────────────────────────────────────────────────────
    // Use asServiceRole — this function is called from automations and other functions
    // that don't carry a user session. ownerEmail ensures data isolation.
    const senderArr = await base44.asServiceRole.entities.Character.filter({ id: sender_character_id }, null, 1).catch(() => []);
    const sender = senderArr?.[0];
    if (!sender) {
      return Response.json({ success: false, error: `Sender character not found: ${sender_character_id}` });
    }
    failureSender = sender;

    // DECEASED — a dead character cannot call, text, or send anything.
    if (sender.life_status === 'deceased' || sender.status === 'deceased') {
      return Response.json({ success: false, error: `${sender.name} is deceased and cannot send messages.`, reason: 'deceased' });
    }

    // ── SLEEP AUTHORITY GUARD — SENDER ──────────────────────────────────────
    // Canonical rule (sleepUtils.js): "Sleep and naps are the SUSPENSION of
    // activities. Social, travel, and activity systems do NOT fire." A sleeping,
    // napping, or passed_out character cannot send a World Phone message.
    // Return a sleep notice with the expected wake time instead.
    const SLEEP_STATES = new Set(['sleeping', 'napping', 'passed_out']);
    if (SLEEP_STATES.has(sender.resolved_presence_status)) {
      const wakeRef = sender.pending_alarm_time || sender.presence_stay_lock_expires_at || null;
      const wakeNote = wakeRef
        ? `${sender.name} is ${sender.resolved_presence_status} and should wake around ${new Date(wakeRef).toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit', hour12: true, timeZone: 'America/New_York' })} Eastern.`
        : `${sender.name} is currently ${sender.resolved_presence_status} and can't send messages right now.`;
      return Response.json({
        success: false,
        blocked: true,
        reason: 'sender_sleep_state',
        sleep_notice: wakeNote,
        sender_presence_status: sender.resolved_presence_status,
        message: wakeNote,
      });
    }

    // ── RESOLVE RECIPIENT FROM PRONOUN CONTEXT ────────────────────────────────
    // When recipient_identifier is null but pronoun_context is provided,
    // use the LLM to extract the most likely recipient from recent conversation text.
    let effectiveRecipientIdentifier = recipient_identifier;
    if (!effectiveRecipientIdentifier && pronoun_context) {
      try {
        const knownNames = (sender.fictional_relationships || [])
          .map(r => r.person_name).filter(Boolean)
          .concat((sender.family_members || []).map(f => f.name).filter(Boolean))
          .join(', ');

        const extractedName = await base44.asServiceRole.integrations.Core.InvokeLLM({
          prompt: `Recent conversation:
${pronoun_context}

Known contacts of ${sender.name}: ${knownNames || 'none listed'}

Based on the conversation above, who is the person being referred to by "him", "her", or "them" in the most recent user message?
If you can identify the person from the conversation context or known contacts list, return their exact name.
If you cannot determine who they are, return the word "UNKNOWN".
Return ONLY the person's name or "UNKNOWN" — nothing else.`,
        });
        const resolved = (typeof extractedName === 'string' ? extractedName : '').trim();
        if (resolved && resolved !== 'UNKNOWN' && resolved.length > 1) {
          effectiveRecipientIdentifier = resolved;
          console.log(`[sendWorldPhoneMessage] Pronoun resolved to: "${resolved}" via LLM context`);
        } else {
          return Response.json({
            success: false,
            error: 'Could not resolve pronoun (him/her/them) to a known contact from conversation context.',
            pronoun_resolution: 'failed',
          });
        }
      } catch (pronErr) {
        return Response.json({
          success: false,
          error: `Pronoun resolution failed: ${pronErr.message}`,
        });
      }
    }

    // ── RESOLVE RECIPIENT ──────────────────────────────────────────────────────
    let recipient = null;
    let recipientResolutionPath = null;

    // 1. Direct character ID
    if (effectiveRecipientIdentifier.length > 15 && !effectiveRecipientIdentifier.includes(' ')) {
      const byId = await base44.asServiceRole.entities.Character.filter({ id: effectiveRecipientIdentifier }, null, 1).catch(() => []);
      if (byId?.[0]) {
        recipient = byId[0];
        recipientResolutionPath = 'direct_id';
      }
    }

    // 2. sender's fictional_relationships — use related_character_id (stable ID), fall back to name
    if (!recipient && sender.fictional_relationships?.length > 0) {
      const nameLower = effectiveRecipientIdentifier.toLowerCase().trim();
      const relMatch = sender.fictional_relationships.find(r =>
        r.related_character_id === effectiveRecipientIdentifier ||
        r.person_name?.toLowerCase() === nameLower ||
        r.name?.toLowerCase() === nameLower ||
        r.character_name?.toLowerCase() === nameLower
      );
      if (relMatch?.related_character_id) {
        const relArr = await base44.asServiceRole.entities.Character.filter({ id: relMatch.related_character_id }, null, 1).catch(() => []);
        if (relArr?.[0]) {
          recipient = relArr[0];
          recipientResolutionPath = 'fictional_relationships';
        }
      }
    }

    // 3. sender's family_members — use character_id (stable ID), fall back to name
    if (!recipient && sender.family_members?.length > 0) {
      const nameLower = effectiveRecipientIdentifier.toLowerCase().trim();
      const famMatch = sender.family_members.find(f =>
        f.character_id === effectiveRecipientIdentifier ||
        f.name?.toLowerCase() === nameLower
      );
      if (famMatch?.character_id) {
        const famArr = await base44.asServiceRole.entities.Character.filter({ id: famMatch.character_id }, null, 1).catch(() => []);
        if (famArr?.[0]) {
          recipient = famArr[0];
          recipientResolutionPath = 'family_members';
        }
      }
    }

    // 3b. The sender's ESTABLISHED CONTACTS, across accounts.
    // Character World Phone is not limited to characters who share an owner_email. An established
    // contact — one the sender already carries in their relationships or family — may belong to a
    // different account, and those records are invisible to an owner-scoped query. Resolving from
    // the contact graph first restores that communication globally without opening a pathway to
    // anyone the sender has no established connection with.
    if (!recipient) {
      const nameLower = effectiveRecipientIdentifier.toLowerCase().trim();
      const contactIds = [...new Set([
        ...(sender.fictional_relationships || []).map((r) => r.related_character_id),
        ...(sender.family_members || []).map((f) => f.character_id),
      ].filter(Boolean))];

      const contactRecords = [];
      for (let i = 0; i < contactIds.length; i += 100) {
        const batch = contactIds.slice(i, i + 100);
        const found = await base44.asServiceRole.entities.Character
          .filter({ id: { $in: batch } }, null, 100)
          .catch(() => []);
        if (Array.isArray(found)) contactRecords.push(...found);
      }

      const contactMatch = contactRecords.find((c) =>
        c.id === effectiveRecipientIdentifier
        || String(c.name || '').toLowerCase() === nameLower
        || String(c.display_name || '').toLowerCase() === nameLower
        || String(c.primary_name || '').toLowerCase() === nameLower
      );
      if (contactMatch) {
        recipient = contactMatch;
        recipientResolutionPath = 'established_contact_cross_account';
      }
    }

    // 4. Account-wide name search — exact match only; partial match requires unique result
    // CRITICAL: Must include ALL characters accessible to this account, including:
    //   - npc_world_service characters (e.g. Vick Servicio) which have owner_email = null
    //   - shared/global characters seeded by admin
    // We query BOTH owner_email-scoped AND name-direct to ensure world service characters are found.
    if (!recipient) {
      const nameLower = effectiveRecipientIdentifier.toLowerCase().trim();

      // Primary: owner-scoped characters (most characters)
      const ownerChars = await base44.asServiceRole.entities.Character.filter({ owner_email: ownerEmail, status: 'active' }, null, 200).catch(() => []);

      // Secondary: name-direct lookup for world service / shared characters that may have null owner_email
      // This catches Vick Servicio and any other global service characters.
      const nameDirectChars = await base44.asServiceRole.entities.Character.filter({ name: effectiveRecipientIdentifier, status: 'active' }, null, 10).catch(() => []);
      const primaryNameDirectChars = await base44.asServiceRole.entities.Character.filter({ primary_name: effectiveRecipientIdentifier, status: 'active' }, null, 10).catch(() => []);

      // Merge all candidates, deduplicate by id
      const seenCharIds = new Set();
      const allChars = [...ownerChars, ...nameDirectChars, ...primaryNameDirectChars].filter(c => {
        if (seenCharIds.has(c.id)) return false;
        seenCharIds.add(c.id);
        return true;
      });

      const exactMatches = allChars.filter(c =>
        c.name?.toLowerCase() === nameLower ||
        c.display_name?.toLowerCase() === nameLower ||
        c.primary_name?.toLowerCase() === nameLower
      );
      // ── OWNERSHIP PREFERENCE: always prefer user-owned over service/admin accounts ──
      // Service accounts (e.g. service+* no-reply.base44.com) are infrastructure.
      // They must never win an ambiguous name resolution against a user-owned character.
      const SERVICE_PATTERNS_WP = [/^service\+/i, /no-reply\.base44\.com$/i, /test-harness@/i];
      const isServiceOwner = (email) => !email || SERVICE_PATTERNS_WP.some(p => p.test(email));
      // Sort: user-owned first, service-owned last
      const sortedExactMatches = [...exactMatches].sort((a, b) => {
        const aIsService = isServiceOwner(a.owner_email);
        const bIsService = isServiceOwner(b.owner_email);
        if (aIsService && !bIsService) return 1;
        if (!aIsService && bIsService) return -1;
        return 0;
      });

      if (sortedExactMatches.length === 1) {
        recipient = sortedExactMatches[0];
        recipientResolutionPath = 'account_exact_name';
      } else if (sortedExactMatches.length > 1) {
        // Prefer the one with matching owner_email if there's ambiguity
        const ownedMatch = sortedExactMatches.find(c => c.owner_email === ownerEmail);
        if (ownedMatch) {
          recipient = ownedMatch;
          recipientResolutionPath = 'account_exact_name_owned';
        } else {
          // Take the first non-service match
          const nonServiceMatch = sortedExactMatches.find(c => !isServiceOwner(c.owner_email));
          if (nonServiceMatch) {
            recipient = nonServiceMatch;
            recipientResolutionPath = 'account_exact_name_non_service';
          } else {
            return Response.json({
              success: false,
              error: `Ambiguous recipient: "${effectiveRecipientIdentifier}" matches ${exactMatches.length} characters. Use a character ID to be precise.`,
              ambiguous_matches: exactMatches.map(c => ({ id: c.id, name: c.name })),
            });
          }
        }
      } else {
        const partialMatches = allChars.filter(c =>
          c.name?.toLowerCase().includes(nameLower) ||
          c.display_name?.toLowerCase().includes(nameLower)
        );
        if (partialMatches.length === 1) {
          recipient = partialMatches[0];
          recipientResolutionPath = 'account_partial_name';
          warnings.push(`Recipient resolved via partial name match ("${effectiveRecipientIdentifier}" → "${recipient.name}"). Use character ID for precision.`);
        } else if (partialMatches.length > 1) {
          return Response.json({
            success: false,
            error: `Ambiguous partial name: "${effectiveRecipientIdentifier}" matches ${partialMatches.length} characters. Provide a more specific name or character ID.`,
            ambiguous_matches: partialMatches.map(c => ({ id: c.id, name: c.name })),
          });
        }
      }
    }

    if (!recipient) {
      return Response.json({
        success: false,
        error: `Recipient not found: "${effectiveRecipientIdentifier}". The sender has no established contact by that name or ID, and no character on owner_email=${ownerEmail} matches it.`,
        resolution_paths_tried: ['direct_id', 'fictional_relationships', 'family_members', 'established_contact_cross_account', 'account_exact_name', 'account_partial_name'],
      });
    }

    if (recipient.id === sender_character_id) {
      return Response.json({ success: false, error: 'Sender and recipient are the same character.' });
    }

    // ── INFANT COMMUNICATION AUTHORITY ────────────────────────────────────────
    // Age 0 is a real, established age: an infant under one year old. Infants are
    // physical world participants, never phone conversation participants — in
    // either direction (they cannot answer, reply, or place a call).
    const _isInfantRecord = (c) => {
      if (!c) return false;
      const raw = c.age;
      if (raw === undefined || raw === null || (typeof raw === 'string' && raw.trim() === '')) return false;
      const n = Number(raw);
      return Number.isFinite(n) && n >= 0 && n < 1;
    };
    if (_isInfantRecord(sender)) {
      console.log(`[sendWorldPhoneMessage] BLOCKED sender is an infant: ${sender.name}`);
      return Response.json({ success: false, error: 'sender_is_infant', message: `${sender.name} is a newborn and cannot take part in a phone conversation.` });
    }
    if (_isInfantRecord(recipient)) {
      console.log(`[sendWorldPhoneMessage] BLOCKED recipient is an infant: ${recipient.name}`);
      return Response.json({ success: false, error: 'recipient_is_infant', message: `${recipient.name} is a newborn and cannot take part in a phone conversation.` });
    }

    // ── BOUNDARY CHECK — Test Character Safety Addendum ────────────────────
    // Before the outbound Message write completes, use the existing
    // authoritative classification (is_test_character) on both participants.
    // If one is a disposable test character and the other is an actual
    // (non-test) character, block only this prohibited message write and
    // return. The surrounding operation is not aborted beyond this single
    // write. This is an inline condition within the existing write-owning
    // function — not a new helper, guard, or abstraction.
    const _wpSenderIsTest = sender.is_test_character === true;
    const _wpRecipientIsTest = recipient.is_test_character === true;
    if (_wpSenderIsTest !== _wpRecipientIsTest) {
      console.warn(`[sendWorldPhoneMessage] BLOCKED test-to-real message write: ${sender.name} (test=${_wpSenderIsTest}) → ${recipient.name} (test=${_wpRecipientIsTest})`);
      return Response.json({
        success: false,
        blocked: true,
        reason: 'test_character_isolation_blocked',
        message: `Message blocked: test character isolation prevents writes between disposable test characters and actual characters.`,
      });
    }

    // ── SLEEP AUTHORITY GUARD — RECIPIENT ──────────────────────────────────────
    // Canonical rule: a sleeping/napping/passed_out character cannot generate an
    // immediate World Phone reply. The outbound message IS saved so the sender's
    // text reaches the conversation, but instead of an LLM reply, a sleep notice
    // with the expected wake time is written as the recipient's "response".
    // The recipient's resolved_presence_status is NOT changed.
    const RECIPIENT_SLEEP_STATES = new Set(['sleeping', 'napping', 'passed_out']);
    if (RECIPIENT_SLEEP_STATES.has(recipient.resolved_presence_status)) {
      const wakeRef = recipient.pending_alarm_time || recipient.presence_stay_lock_expires_at || null;
      const wakeNote = wakeRef
        ? `${recipient.name} is ${recipient.resolved_presence_status} and should wake around ${new Date(wakeRef).toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit', hour12: true, timeZone: 'America/New_York' })} Eastern.`
        : `${recipient.name} is currently ${recipient.resolved_presence_status} and can't reply right now.`;

      // Save the outbound message so the sender's text is recorded
      const sharedKey = `world_phone::${[sender_character_id, recipient.id].sort().join('::')}`;
      let outboundConvId = null;
      try {
        const convList = await base44.asServiceRole.entities.Conversation.filter({
          shared_conversation_key: sharedKey, owner_email: ownerEmail,
        }, null, 1).catch(() => []);
        let conv = convList?.[0];
        if (!conv) {
          conv = await base44.asServiceRole.entities.Conversation.create({
            title: `${sender.name} & ${recipient.name}`,
            type: 'direct',
            character_ids: [sender_character_id, recipient.id],
            participant_character_ids: [sender_character_id, recipient.id].sort(),
            shared_conversation_key: sharedKey,
            owner_email: ownerEmail,
            channel: 'world_phone',
            world_contact_mode: 'active_created_to_active_created',
          });
        }
        outboundConvId = conv.id;

        const outboundContent = requested_message || user_instruction_context || '(message)';
        await base44.asServiceRole.entities.Message.create({
          conversation_id: conv.id,
          sender_type: 'character',
          character_id: sender_character_id,
          character_name: sender.name,
          sender_character_id: sender_character_id,
          receiver_character_id: recipient.id,
          participant_character_ids: [sender_character_id, recipient.id].sort(),
          shared_conversation_key: sharedKey,
          content: outboundContent,
          image_url: image_url || null,
          image_description: image_description || null,
          channel: 'world_phone',
          owner_email: ownerEmail,
          timestamp: new Date().toISOString(),
          user_operated: true,
        });

        // Write the sleep notice as the recipient's "response"
        await base44.asServiceRole.entities.Message.create({
          conversation_id: conv.id,
          sender_type: 'character',
          character_id: recipient.id,
          character_name: recipient.name,
          sender_character_id: recipient.id,
          receiver_character_id: sender_character_id,
          participant_character_ids: [sender_character_id, recipient.id].sort(),
          shared_conversation_key: sharedKey,
          content: wakeNote,
          channel: 'world_phone',
          owner_email: ownerEmail,
          timestamp: new Date().toISOString(),
          recovery_signal: true,
          memory_eligible: false,
          relationship_eligible: false,
        });
      } catch (msgErr) {
        console.warn(`[sendWorldPhoneMessage] Recipient sleep-guard message save failed: ${msgErr.message}`);
      }

      return Response.json({
        success: true,
        blocked: true,
        reason: 'recipient_sleep_state',
        sleep_notice: wakeNote,
        recipient_presence_status: recipient.resolved_presence_status,
        message: wakeNote,
        conversation_id: outboundConvId,
        recipient_response: wakeNote,
        recipient_response_type: 'sleep_notice',
      });
    }

    // ── STEP 3: INVOKE CANONICAL CHARACTER CONTEXT — SENDER + RECIPIENT ─────────
    // READ-LAYER UNITY: Both sender and recipient must read from the SAME canonical
    // context pathway used by Chat, Text, and Scene. buildCanonicalCharacterContext
    // is the single source of identity, memory, presence, life events, story events,
    // world-state reconciliation, family graph, and community events.
    //
    // The previous implementation only loaded canonical context for the sender.
    // The recipient response used a lightweight inline identity string, causing the
    // recipient to be "behind" — not knowing about story events, life events, or
    // cross-channel history that occurred through other surfaces. This is the
    // read-layer divergence root cause.
    let canonicalContext = null;
    let canonicalLoaded = false;
    try {
      const ctxRes = await base44.functions.invoke('buildCanonicalCharacterContext', {
        characterId: sender_character_id,
        interactionContext: 'world_contacts',
        topKMemories: 8,
        ownerEmailHint: ownerEmail,
      });
      const ctxData = ctxRes?.data || ctxRes;
      if (ctxData?.systemPrompt) {
        canonicalContext = ctxData;
        canonicalLoaded = true;
        console.log(`[sendWorldPhoneMessage] canonical_context_loaded | sender=${sender.name} | memories=${ctxData.memories?.length || 0} | life_journal=${ctxData.lifeJournalEntries?.length || 0} | location=${sender.resolved_current_location_name || 'unknown'}`);
      }
    } catch (ctxErr) {
      // Non-fatal: fall through with a lightweight inline prompt built from sender fields.
      // This ensures World Phone communication works even when buildCanonicalCharacterContext
      // is called from an automation/function context with no user session.
      console.warn(`[sendWorldPhoneMessage] canonical_context_fallback | sender=${sender.name} | reason=${ctxErr.message}`);
    }

    // ── RECIPIENT CANONICAL CONTEXT — same pathway as Chat/Text/Scene ──────────
    // The recipient generates their reply from the SAME authoritative character
    // context as every other surface. This includes CharacterMemory, LifeEvent,
    // StoryEventMemory, Memory entity, world-state reconciliation, family graph,
    // community events, co-presence, and hard facts. Without this, the recipient
    // would not know about events established through Chat, Scene, or Story Events.
    let recipientCanonicalContext = null;
    let recipientCanonicalLoaded = false;
    try {
      const recipCtxRes = await base44.functions.invoke('buildCanonicalCharacterContext', {
        characterId: recipient.id,
        interactionContext: 'world_contacts',
        topKMemories: 8,
        ownerEmailHint: ownerEmail,
        // The person on the other end of this exchange is the SENDING CHARACTER. The account
        // that operated their World Phone authorized the message; it is not a participant and
        // is never the person the recipient is answering.
        interlocutorCharacterId: sender_character_id,
      });
      const recipCtxData = recipCtxRes?.data || recipCtxRes;
      if (recipCtxData?.systemPrompt) {
        recipientCanonicalContext = recipCtxData;
        recipientCanonicalLoaded = true;
        console.log(`[sendWorldPhoneMessage] recipient_canonical_context_loaded | recipient=${recipient.name} | memories=${recipCtxData.memories?.length || 0} | life_journal=${recipCtxData.lifeJournalEntries?.length || 0} | location=${recipient.resolved_current_location_name || 'unknown'}`);
      }
    } catch (recipCtxErr) {
      // Non-fatal: fall through with a lightweight inline prompt built from recipient fields.
      console.warn(`[sendWorldPhoneMessage] recipient_canonical_context_fallback | recipient=${recipient.name} | reason=${recipCtxErr.message}`);
    }





    // ── STEP 4: PRESENCE VALIDATION ────────────────────────────────────────────
    let presenceValidated = false;
    let userPresenceData = null;

    try {
      const settingsList = await base44.asServiceRole.entities.UserSettings.filter({ owner_email: ownerEmail }, null, 1).catch(() => []);
      const settings = settingsList?.[0] || {};
      const userLocationId = settings.user_current_location_id || null;
      const userLocationName = settings.user_current_location_name || null;
      const userPresenceStatus = settings.user_presence_status || 'away';
      const senderLocationId = sender.resolved_current_location_id || null;
      const senderLocationName = sender.resolved_current_location_name || null;
      const senderStayLock = sender.presence_stay_lock === true;

      userPresenceData = {
        user_location_id: userLocationId,
        user_location_name: userLocationName,
        user_presence_status: userPresenceStatus,
        sender_location_id: senderLocationId,
        sender_location_name: senderLocationName,
        presence_stay_lock: senderStayLock,
        locations_match: !!(senderLocationId && userLocationId && senderLocationId === userLocationId),
      };
      presenceValidated = true;

      console.log(`[sendWorldPhoneMessage] presence_validated | sender=${sender.name} | sender_location=${senderLocationName || 'none'} | user_location=${userLocationName || 'none'} | stay_lock=${senderStayLock} | locations_match=${userPresenceData.locations_match}`);
    } catch (presenceErr) {
      console.warn(`[sendWorldPhoneMessage] presence_validation_warning | sender=${sender.name} | error=${presenceErr.message}`);
      presenceValidated = true;
    }

    // ── PRE-GENERATION GROUNDING: CharacterMemory + Life Threads + Relationship Continuity ──
    // GROUNDING RULE: Memory and life context loaded BEFORE any LLM call.
    // This matches the Chat/Text/Scene pipeline (buildSoapOperaLifeContext equivalent).
    // syncWorldPhoneMemory runs AFTER generation and is NOT a substitute for grounding.

    /**
     * buildWorldPhoneLifeGrounding — inline equivalent of lib/promptContextBuilders.js buildSoapOperaLifeContext.
     * Reuses the same character fields. Cannot import lib/ in Deno backend functions.
     */
    function buildWorldPhoneLifeGrounding(char, recentMems = []) {
      const lines = [];
      const threads = [];

      // Relationship summaries — all relationships, not just romantic
      const rels = char.fictional_relationships || [];
      const relSummaries = rels.slice(0, 6).map(r => {
        const name = r.person_name || r.display_name;
        if (!name) return null;
        // A designation that is not a title is described, never spoken as one.
        const rawRelType = String(r.relationship_type || 'known person').trim();
        const relType = /^unknown connection$/i.test(rawRelType)
          ? 'family — exact connection not established'
          : (/^other$/i.test(rawRelType) ? 'family member' : rawRelType);
        const trust = r.trust_level ? ` | trust: ${Math.round(r.trust_level)}/100` : '';
        const friend = r.friendship_level ? ` | friendship: ${Math.round(r.friendship_level)}/100` : '';
        const romantic = r.romantic_level > 0 ? ` | romantic: ${Math.round(r.romantic_level)}/100` : '';
        const desc = r.description ? ` — ${r.description.substring(0, 120)}` : '';
        const lastInteraction = r.last_interaction_summary ? ` Last: ${r.last_interaction_summary.substring(0, 100)}` : '';
        return `• ${name} (${relType}${trust}${friend}${romantic})${desc}${lastInteraction}`;
      }).filter(Boolean);
      if (relSummaries.length > 0) {
        lines.push(`════════════════════════════════════\nRELATIONSHIP CONTINUITY\nYou KNOW these people. Respond with the familiarity your history warrants.\n════════════════════════════════════\n${relSummaries.join('\n')}`);
      }

      // Romance thread
      const romanticRels = rels.filter(r =>
        r.romantic_level > 40 || r.attraction_level > 50 ||
        ['lover','partner','ex','situationship','complicated','crush'].some(k =>
          (r.relationship_type || '').toLowerCase().includes(k)
        )
      );
      if (romanticRels.length > 0) {
        const r = romanticRels[0];
        const name = r.person_name || r.display_name || 'someone';
        const status = r.current_status || r.relationship_type || 'complicated';
        const tension = r.relational_jealousy > 50 ? ' — jealousy is active' : r.romantic_level > 75 ? ' — deeply invested' : '';
        threads.push(`ROMANCE THREAD: ${name} (${status})${tension}. ${r.last_interaction_summary || ''}`);
      }

      // Family thread
      const familyMembers = char.family_members || [];
      if (familyMembers.length > 0) {
        const closeFam = familyMembers.slice(0, 3).map(f => f.name || f.relationship).filter(Boolean).join(', ');
        threads.push(`FAMILY THREAD: Active family ties — ${closeFam}.`);
      }

      // Housing, health, work, financial, faith, legal, situation, life event, business threads
      if (char.is_homeless) threads.push(`HOUSING THREAD: Currently without stable housing — affects daily planning and emotional security.`);
      else if (char.housing_context === 'temporary_shelter') threads.push(`HOUSING THREAD: Living in temporary shelter — stability not guaranteed.`);
      if (char.health_status && char.health_status.length > 5) threads.push(`HEALTH THREAD: ${char.health_status}`);
      if (char.occupation) {
        const workNote = char.work_details?.stress_level === 'high' ? ' — currently high stress' : char.work_details?.is_new_job ? ' — relatively new to this role' : '';
        threads.push(`WORK THREAD: ${char.occupation}${workNote}.`);
      }
      if ((char.financial_need_value ?? 60) < 40) threads.push(`FINANCIAL THREAD: Under financial pressure right now.`);
      const religion = (char.religion || '').trim();
      if (religion && religion !== 'None' && religion.toLowerCase() !== 'none') {
        const devout = char.belief_level === 'devout' ? ' — deeply devout' : '';
        threads.push(`FAITH/PURPOSE THREAD: ${religion}${devout}.`);
      }
      if (char.criminal_record && char.criminal_record.length > 3 && char.criminal_record.toLowerCase() !== 'none') threads.push(`LEGAL HISTORY THREAD: ${char.criminal_record.substring(0, 100)}.`);
      if (char.current_situation && char.current_situation.length > 10) threads.push(`CURRENT SITUATION: ${char.current_situation.substring(0, 200)}`);
      if (char.current_life_event && char.current_life_event.length > 5) threads.push(`ACTIVE LIFE EVENT: ${String(char.current_life_event).replace(/;\s*father\s+[A-Za-z0-9_-]{6,}/gi, '').substring(0, 200)}`);
      const businesses = char.businesses || [];
      if (businesses.length > 0) threads.push(`BUSINESS THREAD: Owns/runs "${businesses[0].name || 'a business'}".`);

      if (threads.length > 0) {
        lines.push(`════════════════════════════════════\nACTIVE LIFE THREADS — SOAP OPERA CONTEXT\nThese threads color behavior, tone, and what ${char.name} notices.\n════════════════════════════════════\n${threads.join('\n\n')}`);
      }

      // Emotional baggage, loyalty, upset reaction
      const privateLines = [];
      if (char.emotional_baggage && char.emotional_baggage.length > 5) privateLines.push(`EMOTIONAL BAGGAGE: ${char.emotional_baggage.substring(0, 250)}`);
      if (char.loyalty_view && char.loyalty_view.length > 5) privateLines.push(`LOYALTY & TRUST: ${char.loyalty_view.substring(0, 150)}`);
      if (char.upset_reaction && char.upset_reaction.length > 5) privateLines.push(`WHEN UPSET, THEY: ${char.upset_reaction.substring(0, 150)}`);
      if (privateLines.length > 0) lines.push(`════════════════════════════════════\nPRIVATE EMOTIONAL INTERIOR\n════════════════════════════════════\n${privateLines.join('\n')}`);

      // Personality trait flags (behavioral texture)
      const traitFlags = [
        char.trait_oversharer && 'tends to overshare',
        char.trait_dry_humor && 'uses dry humor as deflection',
        char.trait_night_owl && 'naturally alert at night, slower in mornings',
        char.trait_hot_and_cold && 'runs hot and cold emotionally',
        char.trait_flirty && 'naturally flirtatious',
        char.trait_blunt && 'says what they think without filtering',
        char.trait_overcorrects && 'overcorrects after conflict',
        char.trait_competitive && 'has a competitive streak',
        char.trait_stubborn && 'tends to be stubborn',
        char.trait_loyal && 'fiercely loyal',
        char.trait_volatile && 'can be emotionally volatile',
      ].filter(Boolean);
      if (traitFlags.length > 0) lines.push(`════════════════════════════════════\nBEHAVIORAL TEXTURE\n════════════════════════════════════\n${traitFlags.map(t => `• ${t}`).join('\n')}`);

      // Life Journal — recent CharacterMemory (importance >= 4)
      const relevantMems = recentMems.filter(m => m.memory_text && (m.importance_score ?? 0) >= 4).slice(0, 5);
      if (relevantMems.length > 0) {
        lines.push(`════════════════════════════════════\nLIFE JOURNAL — RECENT MEMORY (what happened before this message)\nReal events from ${char.name}'s life. Let them color the moment naturally.\n════════════════════════════════════\n${relevantMems.map(m => `• ${m.memory_text.substring(0, 200)}`).join('\n')}`);
      }

      // Future goals / aspirations
      const goals = (char.future_life_goals || []).slice(0, 2);
      if (goals.length > 0) {
        const goalTexts = goals.map(g => g.goal || g.description || g.title).filter(Boolean);
        if (goalTexts.length > 0) lines.push(`════════════════════════════════════\nWHAT THEY'RE WORKING TOWARD\n════════════════════════════════════\n${goalTexts.map(g => `• ${g.substring(0, 150)}`).join('\n')}`);
      }

      return lines.length > 0 ? '\n\n' + lines.join('\n\n') : '';
    }

    // Needs/state block — matches buildNeedsContextBlock in Chat
    function buildWorldPhoneNeedsBlock(char) {
      const lines = [];
      if ((char.energy_value ?? 75) < 35) lines.push(`LOW ENERGY (${char.energy_value}/100) — exhausted, may be brief or irritable`);
      else if ((char.energy_value ?? 75) < 55) lines.push(`MODERATE ENERGY (${char.energy_value}/100) — not at full capacity`);
      if ((char.hunger_value ?? 70) < 35) lines.push(`HUNGRY (${char.hunger_value}/100) — distracted by physical need`);
      if ((char.social_value ?? 65) < 30) lines.push(`SOCIALLY ISOLATED (${char.social_value}/100) — craving connection`);
      if ((char.mental_value ?? 70) < 30) lines.push(`MENTALLY STRESSED (${char.mental_value}/100) — overwhelmed`);
      const ps = char.resolved_presence_status;
      if (ps === 'sleeping' || ps === 'napping') lines.push(`ASLEEP/NAPPING — responding from a resting state`);
      else if (ps === 'passed_out') lines.push(`PASSED OUT — involuntary physical collapse`);
      else if (ps === 'at_work') lines.push(`CURRENTLY AT WORK — may be brief or distracted`);
      return lines.length > 0 ? `\n\nCURRENT STATE:\n${lines.map(l => `• ${l}`).join('\n')}` : '';
    }

    // Load CharacterMemory BEFORE generation — memory is grounding, not post-gen sync
    let senderMemories = [];
    let recipientMemories = [];
    try {
      [senderMemories, recipientMemories] = await Promise.all([
        base44.asServiceRole.entities.CharacterMemory.filter(
          { character_id: sender_character_id },
          '-created_date',
          12
        ).catch(() => []),
        base44.asServiceRole.entities.CharacterMemory.filter(
          { character_id: recipient.id },
          '-created_date',
          8
        ).catch(() => []),
      ]);
    } catch (memLoadErr) {
      console.warn(`[sendWorldPhoneMessage] CharacterMemory pre-load failed (non-blocking): ${memLoadErr.message}`);
    }

    // Build full life grounding blocks — equivalent to buildSoapOperaLifeContext in Chat/Scene/Text
    const senderGrounding = buildWorldPhoneLifeGrounding(sender, senderMemories);
    const recipientGrounding = buildWorldPhoneLifeGrounding(recipient, recipientMemories);
    const senderNeedsBlock = buildWorldPhoneNeedsBlock(sender);
    const recipientNeedsBlock = buildWorldPhoneNeedsBlock(recipient);

    console.log(
      `[sendWorldPhoneMessage] GROUNDING_LOADED` +
      ` | sender=${sender.name}` +
      ` | sender_memories=${senderMemories.length}` +
      ` | sender_life_threads=${senderGrounding.includes('ACTIVE LIFE THREADS') ? 'YES' : 'NO'}` +
      ` | sender_life_journal=${senderGrounding.includes('LIFE JOURNAL') ? 'YES' : 'NO'}` +
      ` | sender_relationship_continuity=${senderGrounding.includes('RELATIONSHIP CONTINUITY') ? 'YES' : 'NO'}` +
      ` | sender_emotional_interior=${senderGrounding.includes('PRIVATE EMOTIONAL INTERIOR') ? 'YES' : 'NO'}` +
      ` | sender_needs_block=${senderNeedsBlock.length > 0 ? 'YES' : 'NO'}` +
      ` | recipient=${recipient.name}` +
      ` | recipient_memories=${recipientMemories.length}` +
      ` | recipient_life_threads=${recipientGrounding.includes('ACTIVE LIFE THREADS') ? 'YES' : 'NO'}` +
      ` | recipient_life_journal=${recipientGrounding.includes('LIFE JOURNAL') ? 'YES' : 'NO'}`
    );

    // ── GENERATE MESSAGE IN SENDER'S VOICE (text only) ───────────────────────────
    // Now uses full grounding (senderGrounding + senderNeedsBlock) loaded above BEFORE this call.
    // Two modes:
    // A) requested_message has actual content to relay → rewrite it in sender's voice
    // B) requested_message is null (bare intent like "text him") → generate a natural outreach
    let rewrittenMessage = requested_message || '';

    if (!isImageSend) {
      // Relationship context between sender and recipient
      const wpRelContext = (sender.fictional_relationships || []).find(r =>
        r.related_character_id === recipient.id || r.person_name?.toLowerCase() === recipient.name?.toLowerCase()
      );
      const rawWpRelLabel = String(wpRelContext?.relationship_type || wpRelContext?.label_from_source_perspective || 'known contact').trim();
      const wpRelLabel = /^unknown connection$/i.test(rawWpRelLabel)
        ? 'family — exact connection not established'
        : (/^other$/i.test(rawWpRelLabel) ? 'family member' : rawWpRelLabel);
      const wpRelDetail = wpRelContext?.description
        ? ` (${wpRelContext.description.substring(0, 100)})`
        : wpRelContext?.last_interaction_summary
        ? ` (last: ${wpRelContext.last_interaction_summary.substring(0, 80)})`
        : '';

      // Use canonical system prompt as identity base if available
      const senderIdentityBase = canonicalContext?.systemPrompt
        ? canonicalContext.systemPrompt
        : `You are ${sender.name}. ${sender.personality_summary || ''} ${sender.backstory || sender.background_story || ''}`.trim();

      try {
        let llmPrompt;

        if (requested_message) {
          // Mode A: relay actual content — rewrite in sender's voice with full grounding
          llmPrompt = `${senderIdentityBase}${senderGrounding}${senderNeedsBlock}

You need to communicate the following to ${recipient.name} (your ${wpRelLabel}${wpRelDetail}): "${requested_message}"

Write what you would actually TEXT to ${recipient.name}. Express the same meaning in your own natural voice, grounded in your life, your emotional state, and your history with them.
This must be an actual text message — not a command, not a description of what to say, not a prompt fragment.
1–3 sentences max. Casual, authentic. Return ONLY the message text, no quotes, no labels.`;
        } else {
          // Mode B: bare intent (no message content) — generate a natural outreach with full grounding
          const conversationHint = recent_conversation_context
            ? `\n\nRecent conversation context (to understand what needs to be communicated):\n${recent_conversation_context}`
            : '';
          const instructionHint = user_instruction_context
            ? `The user just said: "${user_instruction_context}". This is a confirmation/command, not the message itself.`
            : `The user wants you to reach out to ${recipient.name}.`;
          llmPrompt = `${senderIdentityBase}${senderGrounding}${senderNeedsBlock}
${conversationHint}

${instructionHint}

Based on the conversation context above and your relationship with ${recipient.name} (your ${wpRelLabel}${wpRelDetail}), determine what specific thing needs to be communicated.
If the conversation shows a specific pending request or topic (e.g. photos, an item, a task), that is what the message should be about.
If there is no clear pending topic, write a brief natural check-in grounded in your current life and emotional state.

Write the actual text message you would send to ${recipient.name}. Sound like yourself.
This must be a real message — not a command, not a description, not a meta-instruction.
1–2 sentences max. Return ONLY the message text, no quotes, no labels.`;
        }

        const rewriteRes = await base44.asServiceRole.integrations.Core.InvokeLLM({ prompt: llmPrompt });
        if (typeof rewriteRes === 'string' && rewriteRes.trim().length > 0) {
          rewrittenMessage = rewriteRes.trim();
        } else if (!requested_message) {
          rewrittenMessage = `Hey, just reaching out.`;
        }
      } catch (e) {
        warnings.push(`Message generation failed (non-fatal): ${e.message}`);
        if (!requested_message) {
          rewrittenMessage = `Hey, just checking in.`;
        }
      }
    }

    // ── CANONICAL CONVERSATION KEY ─────────────────────────────────────────────
    const sortedIds = [sender_character_id, recipient.id].sort();
    const canonicalKey = `world_phone::${sortedIds[0]}::${sortedIds[1]}`;
    const participantIds = sortedIds;

    // ── FIND OR CREATE CONVERSATION ────────────────────────────────────────────
    let conversationId = null;

    const [byCanonical, byParticipant] = await Promise.all([
      base44.asServiceRole.entities.Conversation.filter({ shared_conversation_key: canonicalKey }, '-updated_date', 5).catch(() => []),
      base44.asServiceRole.entities.Conversation.filter({ participant_character_ids: [sender_character_id] }, '-updated_date', 100).catch(() => []),
    ]);

    const seenIds = new Set();
    const allCandidates = [...byCanonical, ...byParticipant].filter(c => {
      if (seenIds.has(c.id)) return false;
      seenIds.add(c.id);
      return true;
    });

    // ── 1:1 THREAD GUARD ──────────────────────────────────────────────────────
    // A conversation is eligible as THIS pair's thread only when it belongs to
    // exactly these two characters. Story-event spaces and multi-participant
    // conversations are never adopted — a shared/group conversation adopted as
    // a 1:1 thread is how one pair's messages leak into every other contact's
    // conversation (and how a story-event space got relabeled world_phone).
    const isGroupSpace = (c) =>
      c.channel === 'story_event' ||
      (typeof c.title === 'string' && c.title.startsWith('story_event::'));

    const isThisPairOnly = (c) => {
      if (isGroupSpace(c)) return false;
      const pids = Array.isArray(c.participant_character_ids)
        ? c.participant_character_ids.filter(Boolean)
        : [];
      if (pids.length > 0) {
        return pids.length === 2 && participantIds.every(id => pids.includes(id));
      }
      const cids = Array.isArray(c.character_ids) ? c.character_ids.filter(Boolean) : [];
      return cids.length === 2 && participantIds.every(id => cids.includes(id));
    };

    const existingConvo =
      allCandidates.find(c => c.shared_conversation_key === canonicalKey && isThisPairOnly(c)) ||
      allCandidates.find(c => isThisPairOnly(c));

    if (existingConvo) {
      conversationId = existingConvo.id;
      const needsUpgrade = existingConvo.shared_conversation_key !== canonicalKey ||
        !Array.isArray(existingConvo.participant_character_ids) ||
        !participantIds.every(id => existingConvo.participant_character_ids?.includes(id));
      if (needsUpgrade && isThisPairOnly(existingConvo)) {
        const currentCharIds = Array.isArray(existingConvo.character_ids) ? existingConvo.character_ids : [sender_character_id];
        const mergedCharIds = [...new Set([...currentCharIds, recipient.id])];
        await base44.asServiceRole.entities.Conversation.update(conversationId, {
          shared_conversation_key: canonicalKey,
          participant_character_ids: participantIds,
          character_ids: mergedCharIds,
          channel: 'world_phone',
        }).catch(e => warnings.push(`Legacy conversation upgrade failed (non-fatal): ${e.message}`));
      }
    } else {
      const senderType = sender.character_type || null;
      const recipientType = recipient.character_type || null;
      const bothActiveCreated = senderType === 'active_created_character' && recipientType === 'active_created_character';
      const newConvo = await base44.asServiceRole.entities.Conversation.create({
        title: `world_phone::${participantIds.join('::')}`,
        type: bothActiveCreated ? 'direct' : 'npc',
        character_ids: [sender_character_id, recipient.id],
        participant_character_ids: participantIds,
        shared_conversation_key: canonicalKey,
        owner_email: ownerEmail,
        channel: 'world_phone',
        sync_status: 'pending',
        world_contact_mode: bothActiveCreated ? 'active_created_to_active_created' : 'character_to_character',
        participant_character_types: [senderType, recipientType].filter(Boolean),
      });
      conversationId = newConvo.id;
    }

    const now = new Date().toISOString();

    // ── SAVE THE OUTBOUND MESSAGE ──────────────────────────────────────────────
    const messagePayload = {
      conversation_id: conversationId,
      sender_type: 'character',
      character_id: sender_character_id,
      character_name: sender.name,
      sender_character_id: sender_character_id,
      receiver_character_id: recipient.id,
      participant_character_ids: participantIds,
      shared_conversation_key: canonicalKey,
      content: isImageSend ? '' : rewrittenMessage,
      channel: 'world_phone',
      timestamp: now,
      // Outgoing messages (sent BY Character A) are always read — they are not incoming notifications.
      // Only Character B's incoming reply should be is_read: false to trigger the badge.
      is_read: true,
      typed_by_user: source === 'user_instruction',
      user_operated: source === 'user_instruction',
      source_message_id: current_chat_message_id || null,
      sync_status: 'pending',
      recovery_signal: false,
      memory_eligible: true,
      relationship_eligible: true,
      message_type: message_type || 'text',
      autonomy_marker: autonomy_marker || null,
      // ── STEP 8: generation_context — full routing evidence ───────────────────
      generation_context: {
        // Identity anchors
        sender_character_id,
        recipient_character_id: recipient.id,
        owner_email: ownerEmail,
        // Conversation anchor
        conversation_id: conversationId,
        recipient_in_character_ids: participantIds.includes(recipient.id),
        // Canonical context
        build_canonical_character_context_status: canonicalLoaded ? 'success' : 'failed',
        canonical_context_memory_count: canonicalContext?.memories?.length || 0,
        canonical_context_life_journal_count: canonicalContext?.lifeJournalEntries?.length || 0,
        // ── RECIPIENT CANONICAL CONTEXT — read-layer unity proof ────────────────
        recipient_build_canonical_character_context_status: recipientCanonicalLoaded ? 'success' : 'failed',
        recipient_canonical_context_memory_count: recipientCanonicalContext?.memories?.length || 0,
        recipient_canonical_context_life_journal_count: recipientCanonicalContext?.lifeJournalEntries?.length || 0,
        recipient_canonical_context_used_as_identity_base: !!recipientCanonicalContext?.systemPrompt,
        // The recipient's identity base names the SENDING CHARACTER as the person being
        // spoken to, never the account holder who operated this phone.
        recipient_interlocutor_character_id: sender_character_id,
        recipient_interlocutor_name: sender.name,
        // CharacterMemory / Life Journal — importance_score >= 4
        life_journal_importance_4_plus_count: (canonicalContext?.lifeJournalEntries || []).filter(e => (e.importance_score ?? 0) >= 4).length,
        // ── GROUNDING PROOF: blocks injected before generation ────────────────
        sender_character_memory_count: senderMemories.length,
        sender_life_threads_injected: senderGrounding.includes('ACTIVE LIFE THREADS'),
        sender_life_journal_injected: senderGrounding.includes('LIFE JOURNAL'),
        sender_relationship_continuity_injected: senderGrounding.includes('RELATIONSHIP CONTINUITY'),
        sender_emotional_interior_injected: senderGrounding.includes('PRIVATE EMOTIONAL INTERIOR'),
        sender_behavioral_texture_injected: senderGrounding.includes('BEHAVIORAL TEXTURE'),
        sender_needs_state_injected: senderNeedsBlock.length > 0,
        recipient_character_memory_count: recipientMemories.length,
        recipient_life_threads_injected: recipientGrounding.includes('ACTIVE LIFE THREADS'),
        recipient_life_journal_injected: recipientGrounding.includes('LIFE JOURNAL'),
        recipient_relationship_continuity_injected: recipientGrounding.includes('RELATIONSHIP CONTINUITY'),
        // Location / presence
        sender_resolved_current_location_id: sender.resolved_current_location_id || null,
        sender_resolved_current_location_name: sender.resolved_current_location_name || null,
        user_current_location_id: userPresenceData?.user_location_id || null,
        user_current_location_name: userPresenceData?.user_location_name || null,
        sender_presence_stay_lock: sender.presence_stay_lock === true,
        presence_validated: presenceValidated,
        // Character type
        sender_character_type: sender.character_type || null,
        recipient_character_type: recipient.character_type || null,
        // Recipient resolution
        recipient_resolution_path: recipientResolutionPath,
        // Timestamp
        built_at: now,
      },
    };

    // Add image fields if this is an image send
    if (isImageSend && image_url) {
      messagePayload.image_url = image_url;
      messagePayload.image_description = image_description || undefined;
      // If no description and needs_detailed_visual_analysis=true, mark pending so the LLM context
      // builder knows to wait for / use the inferred description when it arrives.
      messagePayload.image_analysis_status = image_analysis_status || (image_description ? 'complete' : 'pending');
      messagePayload.image_analysis_is_transport_metadata = false;
      // Source tracking — written only to this new message, never to original gallery record
      if (source_media_message_id) messagePayload.source_media_message_id = source_media_message_id;
      if (source_media_url) messagePayload.source_media_url = source_media_url;
      if (source_media_had_prompt !== undefined) messagePayload.source_media_had_prompt = source_media_had_prompt;
      if (source_media_had_generation_context !== undefined) messagePayload.source_media_had_generation_context = source_media_had_generation_context;
    }

    // ── WORLD PHONE BOUNDARY GUARD: reject narrative content before write ─────
    // This is the permanent system-level guard that ensures narrative records
    // can never enter World Phone conversations regardless of caller.
    // isNarrativeTruthy catches boolean true, 1, "1", "true" — all representations.
    assertNotNarrative(messagePayload, 'sendWorldPhoneMessage/outbound');

    const savedMessage = await base44.asServiceRole.entities.Message.create(messagePayload);

    // HARD STOP: if message write failed, return failure — caller must not fake success
    if (!savedMessage?.id) {
      return Response.json({
        success: false,
        error: 'Message write to database failed — character may not claim message was sent.',
        conversation_id: conversationId,
        shared_key: canonicalKey,
      });
    }

    // ── VISUAL ANALYSIS FOR THE RECEIVING CHARACTER ────────────────────────────
    // The established Chat / Text standard, reused here: the actual attachment is analyzed
    // with vision before the character speaks, and the result is stored on THIS message so
    // every later turn reuses it instead of analyzing the same image again.
    // Runs only when the send carries no usable visual description of its own.
    // Never modifies the original gallery record.
    const RECEIVED_TRANSPORT_REJECT = /image sent to|photo shared|sent to [A-Z]|shared with [A-Z]|image attachment|photo attachment|uploaded image/i;
    let recipientImageDescription = null;
    if (isImageSend && typeof image_description === 'string') {
      const givenDescription = image_description.trim();
      if (givenDescription.length > 10 && !RECEIVED_TRANSPORT_REJECT.test(givenDescription)) {
        recipientImageDescription = givenDescription;
      }
    }
    if (isImageSend && image_url && !recipientImageDescription) {
      try {
        console.log(`[sendWorldPhoneMessage] Running visual analysis so the recipient can see msg=${savedMessage.id}`);
        const analysisRes = await base44.integrations.Core.InvokeLLM({
          prompt: `Provide a rich, detailed visual description of this image.
Include ALL of the following that are visible:
- People shown: apparent age range, gender presentation, clothing details, expressions, poses
- Objects visible: food, drinks, furniture, decorations, vehicles, any notable items
- Setting and environment: indoor/outdoor, type of location (restaurant, home, park, etc.)
- Lighting and atmosphere: warm/cool, time of day, mood
- Relationship or context clues: are people together? What are they doing?
- Any text, signs, or notable details visible

Be specific, factual, and thorough. Minimum 3-5 sentences.
Do NOT speculate beyond what is literally visible.
Return ONLY the description text, nothing else.`,
          file_urls: [image_url],
        });
        const inferred = (typeof analysisRes === 'string' ? analysisRes : '').trim();
        
        // CRITICAL: Reject transport metadata — only accept real visual descriptions
        const TRANSPORT_REJECT = /image sent to|photo shared|sent to [A-Z]|shared with [A-Z]|image attachment/i;
        if (TRANSPORT_REJECT.test(inferred)) {
          console.error(`[sendWorldPhoneMessage] LLM returned transport metadata: "${inferred}"`);
          await base44.asServiceRole.entities.Message.update(savedMessage.id, {
            image_analysis_status: 'failed',
            image_analysis_error: 'LLM returned transport metadata, not visual description',
            image_analysis_is_transport_metadata: true,
          }).catch(() => {});
        } else if (inferred && inferred.length > 40) {
          // The recipient now has the actual contents of the photo for this reply.
          recipientImageDescription = inferred;
          // Store as inferred_image_description — signals it came from post-send visual analysis
          await base44.asServiceRole.entities.Message.update(savedMessage.id, {
            inferred_image_description: inferred,
            image_analysis_status: 'complete',
            image_analysis_source: 'media_gallery_send_visual_analysis',
            image_analysis_is_inferred: true,
            image_analysis_is_transport_metadata: false,
            source_media_had_prompt: false,
          }).catch(e => console.warn(`[sendWorldPhoneMessage] Failed to store visual analysis: ${e.message}`));
          console.log(`[sendWorldPhoneMessage] Detailed visual analysis stored on msg=${savedMessage.id} len=${inferred.length}`);
        } else {
          await base44.asServiceRole.entities.Message.update(savedMessage.id, {
            image_analysis_status: 'failed',
            image_analysis_error: 'Visual analysis returned insufficient detail',
          }).catch(() => {});
        }
      } catch (analysisErr) {
        console.warn(`[sendWorldPhoneMessage] Detailed visual analysis failed (non-fatal): ${analysisErr.message}`);
        await base44.asServiceRole.entities.Message.update(savedMessage.id, {
          image_analysis_status: 'failed',
          image_analysis_error: analysisErr.message,
        }).catch(() => {});
      }
    }

    // ── READ-BACK VERIFICATION for image sends ──────────────────────────────────
    // After create, read the record back to confirm image_url was persisted.
    // This catches silent field-drop issues (e.g. entity schema not accepting image_url).
    let savedImageUrl = savedMessage.image_url || null;
    let savedMessageType = savedMessage.message_type || null;
    if (isImageSend) {
      try {
        const readBack = await base44.asServiceRole.entities.Message.filter({ id: savedMessage.id }, null, 1).catch(() => []);
        const rb = readBack?.[0];
        if (rb) {
          savedImageUrl = rb.image_url || null;
          savedMessageType = rb.message_type || null;
          console.log(`[sendWorldPhoneMessage] READ-BACK | msg=${savedMessage.id} | image_url=${savedImageUrl ? 'PRESENT' : 'MISSING'} | message_type=${savedMessageType}`);
          if (!savedImageUrl) {
            console.error(`[sendWorldPhoneMessage] IMAGE_URL_NOT_PERSISTED | msg=${savedMessage.id} | payload_had_image_url=${!!image_url}`);
          }
        }
      } catch (rbErr) {
        warnings.push(`Read-back verification failed (non-fatal): ${rbErr.message}`);
      }
    }

    // Update conversation preview
    const previewText = isImageSend
      ? '📷 Photo'
      : rewrittenMessage.substring(0, 100);
    
    await base44.asServiceRole.entities.Conversation.update(conversationId, {
      last_message_preview: previewText,
      last_message_date: now,
    }).catch(e => warnings.push(`Conversation preview update failed (non-fatal): ${e.message}`));

    // ── GENERATE CHARACTER B's REAL RESPONSE ───────────────────────────────────
    // CRITICAL: Character B responds using their own LLM pipeline with FULL grounding.
    // recipientGrounding (buildWorldPhoneLifeGrounding) was loaded before generation above.

    // ── SLEEP AUTHORITY GUARD — RECIPIENT ───────────────────────────────────
    // If the recipient is sleeping/napping/passed_out, do NOT generate an
    // immediate reply. Return a sleep notice instead. The outbound message
    // from the sender is already saved — it will be seen when the recipient wakes.
    // Canonical rule: "Sleeping or napping character should NOT send an immediate
    // normal reply. System should return/send a sleep notice."
    if (SLEEP_STATES.has(recipient.resolved_presence_status)) {
      const recipientWakeRef = recipient.pending_alarm_time || recipient.presence_stay_lock_expires_at || null;
      const recipientWakeNote = recipientWakeRef
        ? `${recipient.name} is ${recipient.resolved_presence_status} and should wake around ${new Date(recipientWakeRef).toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit', hour12: true, timeZone: 'America/New_York' })} Eastern.`
        : `${recipient.name} is currently ${recipient.resolved_presence_status} and can't reply right now.`;
      console.log(`[sendWorldPhoneMessage] RECIPIENT_SLEEP_GUARD | recipient=${recipient.name} | status=${recipient.resolved_presence_status} — no immediate reply, sleep notice returned`);
      return Response.json({
        success: true,
        message_id: savedMessage.id,
        conversation_id: conversationId,
        shared_conversation_key: canonicalKey,
        sender_character_id,
        receiver_character_id: recipient.id,
        channel: 'world_phone',
        recipient_sleeping: true,
        sleep_notice: recipientWakeNote,
        proof: {
          message_id: savedMessage.id,
          recipient_response_message_id: null,
          recipient_response_generated: false,
          recipient_sleep_notice: recipientWakeNote,
          conversation_id: conversationId,
          shared_conversation_key: canonicalKey,
          participant_character_ids: participantIds,
          recipient_resolution_path: recipientResolutionPath,
          message_type: message_type || 'text',
          image_url_saved: isImageSend ? (savedImageUrl === image_url) : false,
          image_url_readback: savedImageUrl || null,
          message_type_readback: savedMessageType || null,
          source,
          warnings: warnings.length > 0 ? warnings : null,
        },
      });
    }

    let recipientResponse = null;
    let recipientResponseMessageId = null;

    try {
      // Load recent conversation history
      const recentHistory = await base44.asServiceRole.entities.Message.filter(
        { conversation_id: conversationId },
        'created_date',
        10
      ).catch(() => []);

      // ── IMAGE UNDERSTANDING — THE ESTABLISHED CHAT / TEXT STANDARD ──────────
      // A photo is never reduced to the sender's caption. Every image in this exchange is
      // described to the recipient from its stored visual analysis — the same fields the
      // Chat and Text pages read — so the newest photo is understood now, and earlier
      // photos stay understood in later turns without being analyzed again.
      const conversationLog = [
        ...recentHistory.filter(m => m.id !== savedMessage.id).slice(-8).map(m => {
          const speakerName = m.sender_character_id === recipient.id ? recipient.name : sender.name;
          if (!m.image_url) return `${speakerName}: ${m.content}`;
          const storedImageDescription = [m.user_edited_description, m.visual_analysis_description, m.inferred_image_description, m.image_description]
            .map(v => (typeof v === 'string' ? v.trim() : ''))
            .find(v => v.length > 10 && !RECEIVED_TRANSPORT_REJECT.test(v)) || null;
          const caption = (m.content || '').trim();
          return `${speakerName}: ${caption ? `${caption} ` : ''}[sent a photo — what it shows: ${storedImageDescription || 'you could not make out what it shows'}]`;
        }),
        isImageSend
          ? `${sender.name}: ${rewrittenMessage ? `${rewrittenMessage} ` : ''}[sent a photo — what it shows: ${recipientImageDescription || 'you could not make out what it shows'}]`
          : `${sender.name}: ${rewrittenMessage}`,
      ].join('\n');

      // The photo the recipient is answering, stated as what they can actually see in it.
      const receivedImageBlock = !isImageSend ? '' : recipientImageDescription
        ? `

════════════════════════════════════
PHOTO FROM ${sender.name.toUpperCase()} — WHAT YOU CAN SEE IN IT
════════════════════════════════════
Visual description: ${recipientImageDescription}

• ${sender.name} sent you this photo — not the user. Reply to ${sender.name}.
• This is what you can actually see in it. React the way you naturally would, in your own voice and personality: comment on it, tease, worry, joke, compliment, criticize, or ask about a particular detail.
• A flat acknowledgment that you received a picture is not a reply. Say something that only makes sense because you looked at it.
• If ${sender.name} asks what you see, what someone is wearing, who is beside them, what the room or vehicle looks like, or how something looks — answer with the actual details above, not a general impression of the picture.
• Stay strictly inside what the description shows. Never invent a detail it does not contain, and never supply a cause, explanation or backstory for what is visible: what you can see is not the same as why it happened or what it means.
• You recognize someone in the photo only if you already know them. Anyone you do not know stays a stranger — describe them or ask who they are, and never supply a name, history or relationship you were not given.
• A place is familiar only if you already know it. Never guess its name, address or owner from a photo.
• You were not there. You were sent a photo — you did not witness or take part in what it shows.
• A short reply is fine. Do not narrate a description unless that is what you would really say.`
        : `

════════════════════════════════════
PHOTO FROM ${sender.name.toUpperCase()} — COULD NOT BE MADE OUT
════════════════════════════════════
${sender.name} sent you a photo, but its contents could not be made out. You may acknowledge the picture and say you cannot tell what it shows. Never describe or invent what is in it.`;

      // A photo already in the thread stays discussable in later turns, from its own line.
      const threadImageRule = (!isImageSend && recentHistory.some(m => m.image_url))
        ? `

PHOTOS ALREADY IN THIS THREAD: a line marked [sent a photo — what it shows: …] is a photo you actually received and can still see. If ${sender.name} asks what you see, what someone is wearing, who is with them or how something looks, answer from those visible details rather than a general impression, and stay strictly inside them.`
        : '';

      // ── RECIPIENT IDENTITY: canonical systemPrompt (same as Chat/Text/Scene) ──
      // The canonical systemPrompt already includes CharacterMemory (Life Journal),
      // Memory entity, LifeEvent awareness, StoryEventMemory, world-state
      // reconciliation, family graph, community events, co-presence, hard facts,
      // relationship context, and behavioral texture. The lightweight inline
      // fallback is used only when buildCanonicalCharacterContext is unavailable.
      //
      // recipientGrounding (buildWorldPhoneLifeGrounding) is intentionally NOT
      // appended here because the canonical systemPrompt already includes all
      // that information in a more complete form. Appending it would double-inject.
      // recipientNeedsBlock is retained as lightweight phone-specific supplement.
      const recipientIdentityBase = recipientCanonicalContext?.systemPrompt
        ? recipientCanonicalContext.systemPrompt
        : (() => {
            try {
              return `You are ${recipient.name}. ${recipient.personality_summary || ''} ${recipient.backstory || recipient.background_story || ''}`.trim();
            } catch { return `You are ${recipient.name}.`; }
          })();

      const rawReply = await base44.asServiceRole.integrations.Core.InvokeLLM({
        prompt: `${recipientIdentityBase}${recipientNeedsBlock}

      ${sender.name} just texted you. This is a World Phone / text message exchange between you and ${sender.name}.
${sender.name} is the person communicating with you — not the account holder, not an operator, not anyone else.
Do NOT start with your name. Do NOT say "I'm an AI". Respond naturally as you would in a real text.
Keep it to 1-3 sentences max. Stay grounded in your life, your current situation, and your relationship history with ${sender.name}.

Conversation:
${conversationLog}
${receivedImageBlock}${threadImageRule}

Reply as ${recipient.name} — casual, authentic, in your voice:`,
      });

      const replyText = (typeof rawReply === 'string' ? rawReply : '').trim();

      // ── VICK CHARACTER BOUNDARY — FULL ENFORCEMENT ──────────────────────────
      // Applied when Vick is the RECIPIENT responding to another character.
      // Uses the same comprehensive detection + rewrite + reject pipeline as the
      // frontend WorldContactsPopup path — identical standards, no weaker fallback.
      //
      // IDENTIFICATION: all five reliable signals (mirrors isVickServicio in lib)
      const isVickRecipient =
        recipient.character_type === 'npc_world_service' ||
        recipient.is_world_service === true ||
        recipient.diagnostic_only === true ||
        (recipient.name && recipient.name.toLowerCase().includes('vick servicio')) ||
        (recipient.display_name && recipient.display_name.toLowerCase().includes('vick servicio')) ||
        (recipient.primary_name && recipient.primary_name.toLowerCase().includes('vick servicio'));

      // Also apply when Vick is the SENDER responding on behalf of himself
      // (this function generates Character B's reply — Vick may be Character B)
      const isVickSender =
        sender.character_type === 'npc_world_service' ||
        sender.is_world_service === true ||
        sender.diagnostic_only === true ||
        (sender.name && sender.name.toLowerCase().includes('vick servicio'));

      // This is always a character-to-character channel (World Phone).
      // The boundary applies in both directions.
      const vickInvolved = isVickRecipient || isVickSender;

      let finalReplyText = replyText;
      if (finalReplyText && vickInvolved) {
        // ── FULL PIPELINE: detect → rewrite → re-scan → reject if still contaminated ──
        const VICK_BOUNDARY_PATTERNS_BACKEND = [
          /\bthe\s+app\b/i, /\bBase44\b/i, /\bthis\s+application\b/i, /\bthe\s+platform\b/i,
          /\brun(?:ning)?\s+(?:a\s+)?diagnostic/i, /\bdiagnostic\s+result/i, /\baudit(?:ing|ed)?\s+(?:your|the|their)/i,
          /\bran\s+(?:a\s+)?(?:diagnostic|audit|repair|check)/i,
          /\bAccount\s+Help\b/i, /\bAccount\s+Help\s+(?:&|and)\s+Repair\b/i,
          /\bdeleted\s+files?\b/i, /\bfile\s+headers?\b/i, /\bcharacter\s+files?\b/i,
          /\bmemory\s+files?\b/i, /\bmemory\s+records?\b/i,
          /\bdatabase(?:\s+entries?|\s+records?|\s+files?|\s+data)?\b/i,
          /\bstored\s+(?:data|records?|files?)\b/i, /\bhidden\s+(?:data|records?|files?)\b/i,
          /\bmetadata\b/i, /\binternal\s+(?:ID|identifier|record|data|system)\b/i,
          /\bschema\b/i, /\bdata\s+(?:field|record|entry|table|schema|store|file)\b/i,
          /\bmemory\s+system\b/i, /\bmemory\s+architecture\b/i, /\bmemory\s+bank\b/i,
          /\bmemory\s+entries?\b/i, /\bmemory\s+wipe\b/i,
          /\bAI\s+(?:memory|system|instruction|data)\b/i, /\bsystem\s+prompt\b/i,
          /\bcharacter\s+(?:profile|record|data|storage|file)\b/i,
          /\brelationship\s+system\b/i, /\bjournal\s+system\b/i,
          /\bbackend\b/i, /\bfrontend\b/i, /\bAPI\b/i,
          /\bfunction(?:s)?\s+(?:ran|run|called|failed|returned|working|broken)\b/i,
          /\bsource\s+code\b/i, /\bthe\s+logs?\b/i,
          /\berror\s+(?:log|message|code|state)\b/i,
          /\buser\s+settings?\b/i, /\bapp\s+settings?\b/i,
          /\bscrubbed\s+(?:from|out\s+of)\s+(?:the\s+)?(?:records?|database|system|files?)\b/i,
          /\bpurged\s+from\s+(?:the\s+)?(?:records?|system|database)\b/i,
          /\berased\s+from\s+(?:the\s+)?(?:records?|system|database)\b/i,
        ];

        // ── SAFE REWRITES (backend mirror of lib/vickCharacterBoundary.js) ──────
        // Each replacement describes only what a real person could physically observe.
        // After rewrite the full text is re-scanned — surviving forbidden terms = reject.
        const SAFE_REWRITES_BACKEND = [
          [/\bdeleted\s+files?\b/gi, 'something that should have been there but wasn\'t'],
          [/\bfile\s+headers?\b/gi, 'old papers I came across'],
          [/\bdatabase(?:\s+entries?|\s+records?|\s+files?|\s+data)?\b/gi, 'what I found when I looked into it'],
          [/\bstored\s+(?:data|records?|files?)\b/gi, 'what\'s been documented'],
          [/\bcharacter\s+profile\b/gi, 'what people say about them'],
          [/\bcharacter\s+record\b/gi, 'what I know about them'],
          [/\bcharacter\s+data\b/gi, 'what I\'ve gathered'],
          [/\bcharacter\s+files?\b/gi, 'what I found on them'],
          [/\bmemory\s+records?\b/gi, 'what they say they remember'],
          [/\bmemory\s+files?\b/gi, 'what they\'ve told people'],
          [/\bmemory\s+wipe\b/gi, 'someone deliberately made them forget'],
          [/\bmemory\s+(?:system|architecture|bank|entries?|store)\b/gi, 'how they carry things with them'],
          [/\bran\s+a\s+diagnostic\b/gi, 'looked into it myself'],
          [/\brunning\s+(?:a\s+)?diagnostic/gi, 'looking into it'],
          [/\bdiagnostic\s+results?\b/gi, 'what I found'],
          [/\bdiagnostic\s+tools?\b/gi, 'my own judgment'],
          [/\baudit(?:ed|ing)?\s+(?:your|the|their)/gi, 'went through'],
          [/\bAccount\s+Help\s+(?:&|and)\s+Repair\b/gi, 'the work I do'],
          [/\bthe\s+logs?\b/gi, 'a trail of what happened'],
          [/\berror\s+log\b/gi, 'a list of things that went wrong'],
          [/\bthe\s+(?:error|exception)\s+(?:shows?|says?|indicates?)\b/gi, 'from what I could piece together'],
          [/\bmetadata\b/gi, 'small details that don\'t add up'],
          [/\binternal\s+(?:ID|identifier)\b/gi, 'a name I found in the paperwork'],
          [/\binternal\s+(?:record|data|system|files?)\b/gi, 'something that wasn\'t meant to be seen'],
          [/\bhidden\s+(?:data|records?|files?|information)\b/gi, 'information people were kept from'],
          [/\bscrubbed\s+(?:from|out\s+of)\s+(?:the\s+)?(?:records?|database|system|files?)\b/gi, 'made to disappear entirely'],
          [/\bpurged\s+from\s+(?:the\s+)?(?:records?|system|database)\b/gi, 'removed from the picture'],
          [/\berased\s+from\s+(?:the\s+)?(?:records?|system|database)\b/gi, 'wiped from the story'],
          [/\brelationship\s+system\b/gi, 'how two people relate to each other'],
          [/\bjournal\s+system\b/gi, 'the running history between people'],
          [/\bthe\s+app\b/gi, 'around here'],
          [/\bBase44\b/gi, 'this place'],
          [/\bthe\s+platform\b/gi, 'how things operate here'],
          [/\bbackend\b/gi, 'what goes on behind the scenes'],
          [/\bfrontend\b/gi, 'what\'s visible to everyone'],
          [/\bsource\s+code\b/gi, 'how things were originally set up'],
          [/\bAI\s+(?:memory|system|instruction|data)\b/gi, 'how I think through things'],
          [/\bsystem\s+prompt\b/gi, 'how I was shaped to think'],
          [/\buser\s+settings?\b/gi, 'the choices someone made'],
          [/\bAPI\b/gi, 'the link between things'],
          [/\bschema\b/gi, 'the structure things follow'],
        ];

        const detectBackend = (text) =>
          VICK_BOUNDARY_PATTERNS_BACKEND.some(p => p.test(text));

        if (detectBackend(finalReplyText)) {
          // Attempt rewrite
          let rewritten = finalReplyText;
          for (const [pat, sub] of SAFE_REWRITES_BACKEND) rewritten = rewritten.replace(pat, sub);

          if (detectBackend(rewritten)) {
            // Still contaminated after rewrite — suppress entirely
            console.error(
              `[sendWorldPhoneMessage] Vick boundary SUPPRESSED — contaminated even after rewrite` +
              ` | recipient=${recipient.name} | sender=${sender.name}`
            );
            finalReplyText = null; // null = do NOT save this message
          } else {
            finalReplyText = rewritten;
            console.log(`[sendWorldPhoneMessage] Vick boundary rewrite succeeded | recipient=${recipient.name}`);
          }
        }
      }

      if (finalReplyText && finalReplyText.length > 2 && !finalReplyText.startsWith('{')) {
        recipientResponse = finalReplyText;
        const responseTimestamp = new Date(Date.now() + 2000).toISOString();
        const recipientMsgPayload = {
          conversation_id: conversationId,
          sender_type: 'character',
          character_id: recipient.id,
          character_name: recipient.name,
          sender_character_id: recipient.id,
          receiver_character_id: sender_character_id,
          participant_character_ids: participantIds,
          shared_conversation_key: canonicalKey,
          content: recipientResponse,
          channel: 'world_phone',
          timestamp: responseTimestamp,
          is_read: false,
          reply_to_message_id: savedMessage.id,
          source_message_id: savedMessage.id,
          sync_status: 'pending',
          recovery_signal: false,
          memory_eligible: true,
          relationship_eligible: true,
        };
        // WORLD PHONE BOUNDARY GUARD: recipient response must never be narrative
        assertNotNarrative(recipientMsgPayload, 'sendWorldPhoneMessage/recipient_response');
        const recipientMsg = await base44.asServiceRole.entities.Message.create(recipientMsgPayload);
        if (recipientMsg?.id) {
          recipientResponseMessageId = recipientMsg.id;
          await base44.asServiceRole.entities.Conversation.update(conversationId, {
            last_message_preview: recipientResponse.substring(0, 100),
            last_message_date: responseTimestamp,
          }).catch(() => {});
          console.log(`[sendWorldPhoneMessage] ✅ Recipient response saved | msg=${recipientMsg.id} | from=${recipient.name}`);
        }
      }
    } catch (respErr) {
      warnings.push(`Recipient response generation failed (non-fatal): ${respErr.message}`);
      console.warn(`[sendWorldPhoneMessage] Recipient response error: ${respErr.message}`);
    }

    // ── BILATERAL SYNC: memory + relationship for BOTH characters ──────────────
    // Only write if we have a real exchange (both messages exist).
    // fullExchangeContent is built AFTER boundary enforcement — never from a rejected reply.
    // If recipientResponse is null (boundary suppressed it), memory sync only records
    // the sender's outbound message, not the suppressed reply.
    // The photo is remembered by what it actually showed, through the existing memory sync.
    const memoryContent = isImageSend
      ? (recipientImageDescription ? `sent a photo: ${recipientImageDescription}` : 'sent a photo')
      : rewrittenMessage;
    const fullExchangeContent = (recipientResponse && recipientResponseMessageId)
      ? `${sender.name}: ${memoryContent} | ${recipient.name}: "${recipientResponse}"`
      : `${sender.name}: ${memoryContent}`;

    // ── ORDINARY CHARACTER WORLD PHONE EXCHANGE → RELATIONSHIP PROGRESSION ─────
    // An ordinary conversation between two characters is what moves how each of them feels
    // about the other. Each evaluates for themselves through the one existing progression
    // pathway, whichever account owns them. Autonomous beats and overdue continuations run
    // that progression themselves, so they are never judged a second time here.
    if (!autonomy_marker && recipientResponse && recipientResponseMessageId) {
      base44.functions.invoke('progressSceneRelationships', {
        character_ids: [sender_character_id, recipient.id],
        summary: `${sender.name} wrote to ${recipient.name} on World Phone: "${(memoryContent || '').slice(0, 200)}". ${recipient.name} answered: "${recipientResponse.slice(0, 200)}".`,
        location_name: null,
        source: 'world_phone',
        // The exchange is authorized by the message that completes it — the reply just written,
        // which is this conversation's current interaction.
        message_id: recipientResponseMessageId,
        event_id: recipientResponseMessageId,
      }).catch(err => {
        warnings.push(`Relationship progression failed (non-fatal): ${err.message}`);
      });
    }

    base44.functions.invoke('syncWorldPhoneMemory', {
      senderCharacterId: sender_character_id,
      receiverCharacterId: recipient.id,
      messageContent: fullExchangeContent,
      context: 'world_phone',
      conversationId: conversationId,
      receiverMessageId: recipientResponseMessageId || null,
    }).catch(err => {
      warnings.push(`Bilateral sync failed (non-fatal): ${err.message}`);
      console.warn(`[sendWorldPhoneMessage] Bilateral sync error: ${err.message}`);
    });

    console.log(`[sendWorldPhoneMessage] ✅ msg=${savedMessage.id} | conv=${conversationId} | key=${canonicalKey} | source=${source} | type=${message_type || 'text'} | image=${isImageSend ? image_url : 'none'} | recipient_response=${recipientResponseMessageId || 'none'}`);

    return Response.json({
      success: true,
      message_id: savedMessage.id,
      conversation_id: conversationId,
      shared_conversation_key: canonicalKey,
      sender_character_id,
      receiver_character_id: recipient.id,
      channel: 'world_phone',
      image_url_saved: isImageSend ? !!image_url : false,
      proof: {
        message_id: savedMessage.id,
        recipient_response_message_id: recipientResponseMessageId,
        recipient_response_text: recipientResponse,
        conversation_id: conversationId,
        shared_conversation_key: canonicalKey,
        participant_character_ids: participantIds,
        recipient_response_generated: !!recipientResponseMessageId,
        recipient_resolution_path: recipientResolutionPath,
        message_type: message_type || 'text',
        image_url_saved: isImageSend ? (savedImageUrl === image_url) : false,
        image_url_readback: savedImageUrl || null,
        message_type_readback: savedMessageType || null,
        source,
        warnings: warnings.length > 0 ? warnings : null,
      },
    });

  } catch (error) {
    console.error('[sendWorldPhoneMessage]', error.message);

    // ── A SERVICIO HYBRID INVESTIGATES ITS OWN FAILED COMMUNICATION ───────────
    // This is an operational failure the character personally encountered, so it goes to the
    // operational entry point of the existing investigative engine — not to a diagnostic
    // function that has to fail first. Non-blocking: the failure is still reported as a failure.
    const eligible = failureSender && (
      failureSender.servicio_hybrid === true
      || failureSender.is_world_service === true
      || failureSender.diagnostic_only === true
      || failureSender.character_type === 'npc_world_service'
    );
    if (eligible) {
      base44.functions.invoke('servicioOperationalFailure', {
        character_id: failureSender.id,
        operation: 'Character World Phone send',
        error: error.message,
        kind: 'communication_failure',
        source_surface: 'Character World Phone',
        subject: `Character World Phone send failed for ${failureSender.name}`,
      }).catch((err) => console.warn('[sendWorldPhoneMessage] operational investigation failed:', err?.message));
    }

    return Response.json({ success: false, error: error.message }, { status: 500 });
  }
});