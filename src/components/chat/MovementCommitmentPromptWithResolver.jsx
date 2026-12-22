/**
 * MovementCommitmentPromptWithResolver
 *
 * Wrapper component that:
 * 1. Receives raw destination text from message
 * 2. Fetches saved locations (owner_email scoped)
 * 3. Calls conversational entity resolver to match destination
 * 4. Renders MovementCommitmentPrompt with resolved location ID
 * 5. Passes real destination_location_id to backend
 */

import React, { useState, useEffect, useMemo } from 'react';
import { base44 } from '@/api/base44Client';
import { resolveMovementDestination } from '@/lib/conversationalEntityResolver';
import MovementCommitmentPrompt from '@/components/chat/MovementCommitmentPrompt';

export default function MovementCommitmentPromptWithResolver({
  rawDestination,
  characterName,
  characterId,
  currentCharacter,
  etaMinutes,
  scheduledTime,
  activityEndTime,
  commitmentTimeKind,
  recentMessages,
  conversationId,
  messageId,
  onConfirm,
  onCancel,
}) {
  const [resolving, setResolving] = useState(true);
  const [resolutionResult, setResolutionResult] = useState(null);
  const [error, setError] = useState(null);

  useEffect(() => {
    const doResolve = async () => {
      try {
        setResolving(true);
        setError(null);

        // Use owner_email from the already-loaded character object — no user fetch needed
        // Legacy characters may not have owner_email — fall back to user-scoped query
        const ownerEmail = currentCharacter?.owner_email;

        // Fetch saved locations — use owner_email filter if available, otherwise get all user-visible locations
        const locationFilter = ownerEmail ? { owner_email: ownerEmail } : {};
        const locations = await base44.entities.LocationReference.filter(
          locationFilter, null, 200
        );

        // Call the resolver using the already-loaded character — no Character re-fetch
        const result = await resolveMovementDestination({
          destinationText: rawDestination,
          savedLocations: locations,
          characters: [currentCharacter],  // use the canonical active character, not a re-fetched list
          recentMessages,
          currentCharacter,
        });

        // Log the resolution for proof
        console.log('[MOVEMENT_COMMITMENT] Destination resolution:', {
          raw_text: rawDestination,
          resolved_location_id: result?.location_id || null,
          resolved_location_name: result?.location_name || null,
          confidence: result?.confidence || 0,
          reason: result?.reason || 'unresolvable',
          resolved_from_anchor: result?.resolved_from_anchor || null,
        });

        setResolutionResult(result);
        setResolving(false);
      } catch (err) {
        console.error('[MOVEMENT_COMMITMENT] Resolution error:', err.message);
        setError(err.message);
        setResolving(false);
      }
    };

    doResolve();
  }, [rawDestination, recentMessages, currentCharacter]);

  // The relocation is created ONLY when the user presses "Yes, Schedule It" in the
  // prompt below. The resolver prefill is NOT an auto-commitment: it only suggests a
  // destination. "Not Now" must create nothing, and exactly one relocation is created
  // per user confirmation. Auto-confirming from resolver confidence made the modal
  // decorative and bypassed the user's choice — removed.

  // Early returns AFTER all hooks
  if (resolving) {
    return (
      <div className="mb-4 p-4 rounded-lg bg-secondary/40 border border-border animate-pulse">
        <p className="text-xs text-muted-foreground">Resolving destination...</p>
      </div>
    );
  }

  // If resolution had a critical error (not just uncertainty), hide the card
  if (error) return null;

  // Always render the prompt — destination resolver uncertainty does NOT block the flow
  // User picker and ETA editor are always available
  return (
    <MovementCommitmentPrompt
      characterName={characterName}
      characterId={characterId}
      currentCharacter={currentCharacter}
      destination={resolutionResult?.location_name || rawDestination || ''}
      destinationLocationId={resolutionResult?.location_id || null}
      etaMinutes={etaMinutes}
      scheduledTime={scheduledTime}
      activityEndTime={activityEndTime || null}
      commitmentTimeKind={commitmentTimeKind || null}
      conversationId={conversationId}
      messageId={messageId}
      onConfirm={onConfirm}
      onCancel={onCancel}
    />
  );
}