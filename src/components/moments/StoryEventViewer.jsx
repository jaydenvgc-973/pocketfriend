import { useState, useEffect, useMemo, useRef } from 'react';
import { base44 } from '@/api/base44Client';
import { Star, MapPin, Users, Heart, Image, ChevronDown, Loader2, Send, RefreshCw, X, Check, Shield, CheckCircle2, AlertCircle, XCircle, Pencil, Trash2, Globe, Eye } from 'lucide-react';
import { format } from 'date-fns';
import StoryEventEditor from './StoryEventEditor';
import PublicImpactModal from './PublicImpactModal';
import GenerationProgressModal from './GenerationProgressModal';
import StoryEventOutcomePrompt from './StoryEventOutcomePrompt';

const REGEN_REASONS = [
  { id: 'flawed', label: 'Image is flawed', icon: '⚠️' },
  { id: 'does_not_look_like_them', label: "Doesn't look like them", icon: '👤' },
  { id: 'location_incorrect', label: 'Location is incorrect', icon: '📍' },
];

export default function StoryEventViewer({ eventId }) {
  const [event, setEvent] = useState(null);
  const [memories, setMemories] = useState([]);
  const [images, setImages] = useState([]);
  const [loading, setLoading] = useState(true);
  const [expanded, setExpanded] = useState(true);

  // Send modal state
  const [showSendModal, setShowSendModal] = useState(false);
  const [sendImage, setSendImage] = useState(null);
  const [characters, setCharacters] = useState([]);
  const [selectedRecipientIds, setSelectedRecipientIds] = useState(new Set());
  const [sending, setSending] = useState(false);
  const [sendSent, setSendSent] = useState(false);
  const [sendError, setSendError] = useState(null);

  // Unified regenerate modal state (reasons + identity selection combined)
  const [showRegenModal, setShowRegenModal] = useState(false);
  const [regenImage, setRegenImage] = useState(null);
  const [regenReasons, setRegenReasons] = useState(new Set());
  const [regenVisibleIds, setRegenVisibleIds] = useState(new Set());
  const [regenError, setRegenError] = useState(null);
  const [regenerating, setRegenerating] = useState(false);

  // Stuck generation cancel/reset state
  const [isCancellingGeneration, setIsCancellingGeneration] = useState(false);
  const [cancelError, setCancelError] = useState(null);

  // Generation progress inspection + non-destructive retry
  const [showProgressModal, setShowProgressModal] = useState(false);
  const [eventRetryingRemaining, setEventRetryingRemaining] = useState(false);

  // Missing-image generation state (per moment type)
  const [generatingMissing, setGeneratingMissing] = useState({}); // { [moment_type]: true }
  const [missingGenError, setMissingGenError] = useState(null);

  // Impact verification state
  const [impactLoading, setImpactLoading] = useState(false);
  const [impactResult, setImpactResult] = useState(null);
  const [impactError, setImpactError] = useState(null);

  // Full identity roster for char-select modal (User + all character types)
  const [identityRoster, setIdentityRoster] = useState([]);
  const [currentUser, setCurrentUser] = useState(null);
  // Set of event participant IDs for badge display only
  const [eventParticipantIds, setEventParticipantIds] = useState(new Set());
  // Participant IDs already looked up for this event, so nothing is retrieved twice
  const resolvedParticipantIdsRef = useRef(new Set());

  // Edit / Regenerate / Delete event state (separate from image regen)
  const [showEditModal, setShowEditModal] = useState(false);
  const [showDeleteConfirm, setShowDeleteConfirm] = useState(false);
  const [eventRegenerating, setEventRegenerating] = useState(false);
  const [eventDeleting, setEventDeleting] = useState(false);
  const [isReloading, setIsReloading] = useState(false);
  const [actionError, setActionError] = useState(null);
  const [showPublicImpact, setShowPublicImpact] = useState(false);

  // Load current user + full character roster (all types, no participant filtering)
  useEffect(() => {
    let cancelled = false;
    (async () => {
      // Load user
      let user = null;
      try {
        user = await base44.auth.me();
        if (!cancelled && user) setCurrentUser(user);
      } catch (_) {}

      if (!user?.email) return;

      // Load full character roster + user settings for avatar
      try {
        const [allChars, settingsList] = await Promise.all([
          base44.entities.Character.filter(
            { owner_email: user.email, status: 'active' }, 'name', 200
          ),
          base44.entities.UserSettings.filter({ owner_email: user.email }, null, 1).catch(() => []),
        ]);
        if (!cancelled) {
          setCharacters(allChars);
          const userSettings = settingsList?.[0] || null;
          // Avatar + world name live on the USER entity, not UserSettings
          const userAvatarUrl = user?.generated_avatar_urls?.[0] || user?.avatar_url || null;
          const userDisplayName = user?.world_name || userSettings?.fictional_world_name || user?.full_name || 'You';
          // Build identity roster: User first, then all characters
          const roster = [];
          if (user) {
            roster.push({
              id: `user_${user.id || user.email}`,
              name: userDisplayName,
              display_name: userDisplayName,
              character_type: 'user',
              _isUser: true,
              avatar_url: userAvatarUrl,
            });
          }
          for (const c of allChars) {
            roster.push({ ...c, _isUser: false });
          }
          setIdentityRoster(roster);
        }
      } catch (_) {}
    })();
    return () => { cancelled = true; };
  }, []);

  // ── STORY EVENT PARTICIPANTS NOT IN THIS ACCOUNT'S LIST ─────────────────────
  // The event already carries its participants' character IDs. The account's own list
  // above is kept exactly as it is; only the participants it does not already contain are
  // read here, each by its own character ID — another account's whole roster is never
  // retrieved. They are shown with their current authoritative avatar and selected through
  // the same mechanism, so the existing regeneration pipeline receives their ID, avatar and
  // appearance data exactly as it does for anyone else. Works when reopening a completed
  // event; nothing depends on the Scenes page.
  useEffect(() => {
    const participantIds = [...new Set([
      ...(event?.participant_character_ids || []),
      ...(event?.focus_character_ids || []),
    ])].filter((id) => typeof id === 'string' && id && !id.startsWith('user_'));

    if (participantIds.length === 0 || identityRoster.length === 0) return;

    const known = new Set(identityRoster.map((r) => r.id));
    const missing = participantIds.filter((id) => !known.has(id) && !resolvedParticipantIdsRef.current.has(id));
    if (missing.length === 0) return;
    missing.forEach((id) => resolvedParticipantIdsRef.current.add(id));

    let cancelled = false;
    (async () => {
      const res = await base44.entities.Character.filter({ id: { $in: missing } }).catch(() => []);
      const items = (Array.isArray(res) ? res : (res?.items || []))
        .filter((c) => c?.id && !['deleted', 'soft_deleted', 'merged'].includes(c.status));
      if (cancelled || items.length === 0) return;
      setIdentityRoster((prev) => {
        const seen = new Set(prev.map((r) => r.id));
        const added = items
          .filter((c) => !seen.has(c.id))
          .map((c) => ({ ...c, _isUser: false, _isEventParticipant: true }));
        return added.length > 0 ? [...prev, ...added] : prev;
      });
    })();

    return () => { cancelled = true; };
  }, [event?.participant_character_ids, event?.focus_character_ids, identityRoster]);

  useEffect(() => {
    if (!eventId) return;

    // A different event carries a different participant set: look its participants up fresh.
    resolvedParticipantIdsRef.current = new Set();

    const load = async () => {
      setLoading(true);
      try {
        // Subscribe to changes for real-time updates
        const unsub = base44.entities.StoryEvent.subscribe((evt) => {
          if (evt.id === eventId && evt.type === 'update') {
            setEvent(evt.data);
            if (evt.data.status === 'complete' || evt.data.status === 'failed') {
              // Load related data
              loadRelated(eventId);
            }
          }
        });

        // Initial load — must succeed for re-opening after panel close
        let loaded = false;
        try {
          const records = await base44.entities.StoryEvent.filter({ id: eventId }, null, 1);
          if (records[0]) {
            setEvent(records[0]);
            loaded = true;
            if (records[0].status === 'complete' || records[0].status === 'failed') {
                await loadRelated(eventId);
              }
              await computeEventParticipantIds(records[0]);
          }
        } catch (fetchErr) {
          console.warn('[StoryEventViewer] Initial fetch failed, retrying:', fetchErr.message);
          // Retry once — sometimes filter needs a moment after creation
          try {
            const retryRecords = await base44.entities.StoryEvent.filter({ id: eventId }, null, 1);
            if (retryRecords[0]) {
              setEvent(retryRecords[0]);
              loaded = true;
              if (retryRecords[0].status === 'complete' || retryRecords[0].status === 'failed') {
                await loadRelated(eventId);
              }
              await computeEventParticipantIds(retryRecords[0]);
            }
          } catch (_) {}
        }

        if (!loaded) {
          console.warn('[StoryEventViewer] Could not load event:', eventId);
        }

        setLoading(false);
        return unsub;
      } catch (_) {
        setLoading(false);
      }
    };

    const loadRelated = async (eid) => {
      try {
        const [mems, imgs] = await Promise.all([
          base44.entities.StoryEventMemory.filter({ story_event_id: eid }, null, 50).catch(() => []),
          base44.entities.StoryEventImage.filter({ story_event_id: eid }, null, 10).catch(() => []),
        ]);
        setMemories(mems);
        setImages(imgs.sort((a, b) => (a.order ?? 0) - (b.order ?? 0)));
      } catch (_) {}
    };

    const cleanup = load();
    return () => { cleanup.then(fn => fn && fn()); };
  }, [eventId]);

  const groupedChars = useMemo(() => {
    return {
      active: characters.filter(c => c.character_type === 'active_created_character'),
      family: characters.filter(c => c.character_type === 'npc_family_member'),
      npc: characters.filter(c => c.character_type === 'npc_fictitious'),
      service: characters.filter(c => c.character_type === 'npc_world_service'),
    };
  }, [characters]);

  if (loading) {
    return (
      <div className="flex items-center justify-center py-6">
        <Loader2 className="w-4 h-4 animate-spin text-muted-foreground" />
      </div>
    );
  }

  if (!event) {
    return <p className="text-xs text-muted-foreground italic py-2">Event data unavailable.</p>;
  }

  // Detect stuck generating: status is 'generating' AND created_date > 10 minutes ago
  const isStuckGenerating = (() => {
    if (event.status !== 'generating') return false;
    const created = event.created_date || event.updated_date;
    if (!created) return false;
    const ageMs = Date.now() - new Date(created).getTime();
    return ageMs > 10 * 60 * 1000; // 10 minutes
  })();

  // NON-DESTRUCTIVE STOP: does not set status='failed', does not delete
  // generated images, does not clear narrative, does not remove effects.
  // The event stays in its current status (typically 'generating') with
  // all successfully produced work preserved. The backend function, if
  // still running, will complete on its own. The user can click Review
  // Progress to see what was completed, or Retry Remaining to continue.
  const handleCancelGeneration = async () => {
    setIsCancellingGeneration(true);
    setCancelError(null);
    try {
      // Just reload the event to show the current persisted state.
      // Do NOT write status='failed' — that would prevent idempotent
      // re-entry and force the user to regenerate from scratch.
      const records = await base44.entities.StoryEvent.filter({ id: eventId }, null, 1);
      if (records[0]) {
        setEvent(records[0]);
        if (records[0].status === 'complete' || records[0].status === 'failed') {
          const [mems, imgs] = await Promise.all([
            base44.entities.StoryEventMemory.filter({ story_event_id: eventId }, null, 50).catch(() => []),
            base44.entities.StoryEventImage.filter({ story_event_id: eventId }, null, 10).catch(() => []),
          ]);
          setMemories(mems);
          setImages(imgs.sort((a, b) => (a.order ?? 0) - (b.order ?? 0)));
        }
      }
    } catch (err) {
      setCancelError(err?.message || 'Failed to reload. Try again.');
    } finally {
      setIsCancellingGeneration(false);
    }
  };

  // NON-DESTRUCTIVE RETRY: calls generateStoryEvent directly without
  // calling regenerateStoryEvent (which deletes old content). The
  // backend's idempotent re-entry logic skips completed work (narrative,
  // memories, images that already exist) and only retries genuinely
  // missing pieces. If the event was previously marked 'failed' (from
  // the old destructive Stop), reset to 'generating' so the backend
  // function can re-enter.
  const handleRetryRemaining = async () => {
    setEventRetryingRemaining(true);
    setActionError(null);
    try {
      if (event?.status === 'failed') {
        await base44.entities.StoryEvent.update(eventId, {
          status: 'generating',
          generation_error: null,
        });
      }
      await base44.functions.invoke('generateStoryEvent', { event_id: eventId });
      setEvent(prev => ({ ...prev, status: 'generating' }));
      setShowProgressModal(false);
    } catch (err) {
      setActionError(err?.message || 'Retry failed');
    } finally {
      setEventRetryingRemaining(false);
    }
  };

  // ── EDIT / REGENERATE / DELETE EVENT HANDLERS ─────────────────────────────
  const handleEventRegenerate = async () => {
    setEventRegenerating(true);
    setActionError(null);
    try {
      // Step 1: Clean up old generated content + reset status to 'generating'
      const regenRes = await base44.functions.invoke('regenerateStoryEvent', { event_id: eventId });
      if (!regenRes?.data?.success) {
        throw new Error(regenRes?.data?.error || 'Failed to reset event for regeneration');
      }
      // Step 2: Re-trigger generation with the (possibly edited) event data
      await base44.functions.invoke('generateStoryEvent', { event_id: eventId });
      // Update local state — subscription handles real-time updates
      setEvent(prev => ({ ...prev, status: 'generating', generated_narrative: null, emotional_outcomes: null, relationship_changes: null, generation_error: null }));
      setMemories([]);
      setImages([]);
    } catch (err) {
      setActionError(err?.message || 'Regeneration failed');
    } finally {
      setEventRegenerating(false);
    }
  };

  const handleEventDelete = async () => {
    setEventDeleting(true);
    setActionError(null);
    try {
      const res = await base44.functions.invoke('deleteStoryEvent', { event_id: eventId });
      if (!res?.data?.success) {
        throw new Error(res?.data?.error || 'Failed to delete event');
      }
      setEvent(null);
      setShowDeleteConfirm(false);
    } catch (err) {
      setActionError(err?.message || 'Deletion failed');
    } finally {
      setEventDeleting(false);
    }
  };

  const handleEventEditSave = async () => {
    const records = await base44.entities.StoryEvent.filter({ id: eventId }, null, 1);
    if (records[0]) setEvent(records[0]);
    setShowEditModal(false);
  };

  // Reload — re-fetch the event from the DB to check if generation completed
  const handleReloadEvent = async () => {
    setIsReloading(true);
    setActionError(null);
    try {
      const records = await base44.entities.StoryEvent.filter({ id: eventId }, null, 1);
      if (records[0]) {
        setEvent(records[0]);
        if (records[0].status === 'complete' || records[0].status === 'failed') {
          const [mems, imgs] = await Promise.all([
            base44.entities.StoryEventMemory.filter({ story_event_id: eventId }, null, 50).catch(() => []),
            base44.entities.StoryEventImage.filter({ story_event_id: eventId }, null, 10).catch(() => []),
          ]);
          setMemories(mems);
          setImages(imgs.sort((a, b) => (a.order ?? 0) - (b.order ?? 0)));
        }
      }
    } catch (err) {
      setActionError(err?.message || 'Failed to reload event');
    } finally {
      setIsReloading(false);
    }
  };

  const isGenerating = event.status === 'generating';
  const isComplete = event.status === 'complete';
  const isFailed = event.status === 'failed';

  const focusNames = event.focus_character_names || [];
  const participantNames = event.participant_character_names || [];
  const userParticipantName = event.user_participant?.display_name || null;
  // Total visible participant count includes the user when they are a selected participant
  const totalParticipantCount = participantNames.length + (userParticipantName ? 1 : 0);
  const nonFocusParticipants = participantNames.filter(n => !focusNames.includes(n));
  const venueDisplay = event.venue_name || 'No venue';
  const timeDisplay = event.all_day
    ? 'All day'
    : `${event.start_time || '?'}${event.end_time ? ` – ${event.end_time}` : ''}`;

  const imageByMoment = {};
  images.forEach(img => { imageByMoment[img.moment_type] = img; });

  // ── SEND HANDLER ──────────────────────────────────────────────────────────
  const openSendModal = (img) => {
    setSendImage(img);
    setSelectedRecipientIds(new Set());
    setSendSent(false);
    setSendError(null);
    setShowSendModal(true);
  };

  const handleSend = async () => {
    if (!sendImage || selectedRecipientIds.size === 0) return;
    setSending(true);
    setSendError(null);
    try {
      for (const charId of selectedRecipientIds) {
        const char = characters.find(c => c.id === charId);
        if (!char) continue;

        // Find or create direct conversation
        let convoId = null;
        try {
          const convos = await base44.entities.Conversation.filter(
            { type: 'direct', character_ids: [charId] },
            '-last_message_date', 10
          );
          const directConvo = convos.find(c => {
            const ids = Array.isArray(c.character_ids) ? c.character_ids : [];
            return ids.length === 1 && ids[0] === charId && !c.shared_conversation_key;
          });
          if (directConvo) convoId = directConvo.id;
        } catch (_) {}

        if (!convoId) {
          const newConvo = await base44.entities.Conversation.create({
            title: `direct with ${char.name || char.display_name}`,
            type: 'direct',
            character_ids: [charId],
          });
          convoId = newConvo.id;
        }

        await base44.entities.Message.create({
          conversation_id: convoId,
          sender_type: 'user',
          content: `📸 Story Event: ${event.title} — ${sendImage.moment_type?.replace('_', ' ') || 'moment'}`,
          image_url: sendImage.image_url,
          image_description: sendImage.description || sendImage.prompt,
          image_analysis_status: 'complete',
          generation_context: {
            source: 'story_event_send',
            story_event_id: eventId,
            event_title: event.title,
            event_date: event.event_date,
            moment_type: sendImage.moment_type,
            venue_name: venueDisplay,
            participant_character_ids: event.participant_character_ids || [],
          },
          timestamp: new Date().toISOString(),
        });
      }
      setSendSent(true);
      setTimeout(() => { setShowSendModal(false); setSendImage(null); }, 1200);
    } catch (err) {
      setSendError(err.message || 'Send failed');
    } finally {
      setSending(false);
    }
  };

  const toggleRecipient = (id) => {
    const next = new Set(selectedRecipientIds);
    next.has(id) ? next.delete(id) : next.add(id);
    setSelectedRecipientIds(next);
  };

  // ── UNIFIED REGENERATE HANDLER (reasons + identity selection) ─────────────
  const openRegenModal = (img) => {
    setRegenImage(img);
    setRegenReasons(new Set());
    setRegenError(null);
    // Pre-select existing visible characters if stored
    const existing = img.visible_character_ids || [];
    setRegenVisibleIds(new Set(existing));
    setShowRegenModal(true);
  };

  const toggleRegenReason = (reasonId) => {
    setRegenError(null);
    setRegenReasons(prev => {
      const next = new Set(prev);
      next.has(reasonId) ? next.delete(reasonId) : next.add(reasonId);
      return next;
    });
  };

  const toggleRegenIdentity = (id) => {
    setRegenError(null);
    setRegenVisibleIds(prev => {
      const next = new Set(prev);
      next.has(id) ? next.delete(id) : next.add(id);
      return next;
    });
  };

  const handleRegenerate = async () => {
    if (!regenImage || regenReasons.size === 0) return;

    // If "doesn't look like them" is selected, identities are required
    const needsLikeness = regenReasons.has('does_not_look_like_them');
    if (needsLikeness && regenVisibleIds.size === 0) {
      setRegenError('Select at least one identity for "Doesn\'t look like them" regeneration.');
      return;
    }

    setRegenerating(true);
    setRegenError(null);
    try {
      const res = await base44.functions.invoke('regenerateStoryEventImageWithCharacters', {
        story_event_id: eventId,
        image_id: regenImage.id,
        visible_character_ids: regenVisibleIds.size > 0 ? [...regenVisibleIds] : [],
        reasons: [...regenReasons],
      });
      if (res?.data?.success) {
        const imgs = await base44.entities.StoryEventImage.filter(
          { story_event_id: eventId }, null, 10
        ).catch(() => []);
        setImages(imgs.sort((a, b) => (a.order ?? 0) - (b.order ?? 0)));
        setShowRegenModal(false);
        setRegenImage(null);
      } else {
        // Show clear error — especially for reference_lookup_failed
        const detail = res?.data?.detail || res?.data?.error || 'Regeneration failed';
        setRegenError(detail);
      }
    } catch (err) {
      // Extract error from Axios response if available
      const detail = err?.response?.data?.detail || err?.response?.data?.error || err?.message || 'Regeneration failed';
      setRegenError(detail);
    } finally { setRegenerating(false); }
  };

  // ── MISSING IMAGE GENERATION (for moments with no StoryEventImage record) ──
  // Uses generateMissingStoryEventImage backend function — same production pipeline
  // as generateStoryEvent (Name Reference Key, identity lock, diversity law) but
  // targets a SINGLE missing moment without touching the parent Story Event status
  // or rerunning continuity effects.
  const handleGenerateMissingImage = async (momentType) => {
    setGeneratingMissing(prev => ({ ...prev, [momentType]: true }));
    setMissingGenError(null);
    try {
      const res = await base44.functions.invoke('generateMissingStoryEventImage', {
        story_event_id: eventId,
        moment_type: momentType,
      });
      if (res?.data?.success) {
        // Reload images to show the newly created image record
        const imgs = await base44.entities.StoryEventImage.filter(
          { story_event_id: eventId }, null, 10
        ).catch(() => []);
        setImages(imgs.sort((a, b) => (a.order ?? 0) - (b.order ?? 0)));
      } else {
        setMissingGenError(res?.data?.error || 'Failed to generate missing image');
      }
    } catch (err) {
      const detail = err?.response?.data?.detail || err?.response?.data?.error || err?.message || 'Failed to generate missing image';
      setMissingGenError(detail);
    } finally {
      setGeneratingMissing(prev => ({ ...prev, [momentType]: false }));
    }
  };

  const computeEventParticipantIds = (evt) => {
    const allIds = [...new Set([
      ...(evt.participant_character_ids || []),
      ...(evt.focus_character_ids || []),
    ])];
    setEventParticipantIds(new Set(allIds));
  };

  // ── IMPACT VERIFICATION ──────────────────────────────────────────────────
  const handleVerifyImpact = async () => {
    setImpactLoading(true);
    setImpactError(null);
    setImpactResult(null);
    try {
      const res = await base44.functions.invoke('backfillStoryEventImpact', { event_id: eventId });
      setImpactResult(res?.data);
    } catch (err) {
      setImpactError(err.message || 'Verification failed');
    } finally {
      setImpactLoading(false);
    }
  };

  const recordStatusIcon = (statusObj) => {
    if (!statusObj) return <AlertCircle className="w-3.5 h-3.5 text-muted-foreground" />;
    const s = statusObj.status || '';
    if (s === 'verified') return <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400" />;
    if (s === 'created') return <CheckCircle2 className="w-3.5 h-3.5 text-primary" />;
    if (s === 'query_failed') return <XCircle className="w-3.5 h-3.5 text-destructive" />;
    if (s === 'missing') return <AlertCircle className="w-3.5 h-3.5 text-amber-400" />;
    if (s === 'unverified' || s === 'inferred_present') return <AlertCircle className="w-3.5 h-3.5 text-slate-500" />;
    return <AlertCircle className="w-3.5 h-3.5 text-muted-foreground" />;
  };

  const statusLabel = (statusObj) => {
    if (!statusObj) return '—';
    const s = statusObj.status || '';
    const labels = {
      verified: 'verified',
      created: 'created',
      query_failed: 'query failed',
      missing: 'missing',
      unverified: 'unverified',
      inferred_present: 'inferred',
    };
    return labels[s] || s;
  };

  const overallBadge = (overall) => {
    const badges = {
      coherent: 'bg-emerald-500/20 text-emerald-400 border-emerald-500/30',
      repaired_partial: 'bg-amber-500/20 text-amber-400 border-amber-500/30',
      partial: 'bg-orange-500/20 text-orange-400 border-orange-500/30',
      missing_timeline: 'bg-red-500/20 text-red-400 border-red-500/30',
      conflict: 'bg-red-500/20 text-red-400 border-red-500/30',
      blocked: 'bg-slate-500/20 text-slate-400 border-slate-500/30',
    };
    return badges[overall] || 'bg-muted text-muted-foreground border-border';
  };

  // Pre-compute for JSX safety — complex optional-chaining conditions confuse the parser
  const hasCreatedRecords = impactResult && (
    (impactResult.created_records?.life_events?.length > 0) ||
    (impactResult.created_records?.memories?.length > 0) ||
    (impactResult.created_records?.character_memories?.length > 0) ||
    (impactResult.created_records?.character_memories_array?.length > 0) ||
    (impactResult.created_records?.event_participations?.length > 0) ||
    (impactResult.created_records?.location_history?.length > 0)
  );

  const createdCounts = impactResult?.created_records ? {
    lifeEvents: impactResult.created_records.life_events?.length || 0,
    memories: impactResult.created_records.memories?.length || 0,
    charMems: impactResult.created_records.character_memories?.length || 0,
    charMemArrays: impactResult.created_records.character_memories_array?.length || 0,
    eventParts: impactResult.created_records.event_participations?.length || 0,
    locHistory: impactResult.created_records.location_history?.length || 0,
  } : null;

  return (
    <div className="bg-card/80 border border-border rounded-xl overflow-hidden">
      {/* Header */}
      <div className="px-4 py-3 border-b border-border flex items-center justify-between">
        <div className="flex items-center gap-2">
          <Star className="w-4 h-4 text-primary" />
          <div>
            <h3 className="text-sm font-semibold text-foreground">{event.title}</h3>
            <div className="flex items-center gap-2 text-[10px] text-muted-foreground mt-0.5">
              <span>{event.event_date}</span>
              <span>·</span>
              <span>{timeDisplay}</span>
              <span>·</span>
              <span className="capitalize">{isGenerating ? 'Generating…' : isFailed ? 'Failed' : 'Complete'}</span>
            </div>
          </div>
        </div>
        <div className="flex items-center gap-1">
          {/* Edit is always available — even during generating */}
          <button
            onClick={() => { setShowEditModal(true); setActionError(null); }}
            className="p-1.5 rounded-lg text-muted-foreground hover:text-primary hover:bg-primary/10 transition-colors"
            title="Edit event details"
          >
            <Pencil className="w-3.5 h-3.5" />
          </button>
          {(isComplete || isFailed) && (
            <button
              onClick={handleEventRegenerate}
              disabled={eventRegenerating}
              className="p-1.5 rounded-lg text-muted-foreground hover:text-primary hover:bg-primary/10 transition-colors disabled:opacity-50"
              title="Regenerate story from scratch"
            >
              {eventRegenerating ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <RefreshCw className="w-3.5 h-3.5" />}
            </button>
          )}
          {/* Delete is always available — even during generating */}
          <button
            onClick={() => { setShowDeleteConfirm(true); setActionError(null); }}
            disabled={eventDeleting}
            className="p-1.5 rounded-lg text-muted-foreground hover:text-destructive hover:bg-destructive/10 transition-colors disabled:opacity-50"
            title="Delete event permanently"
          >
            {eventDeleting ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Trash2 className="w-3.5 h-3.5" />}
          </button>
          <button onClick={() => setExpanded(!expanded)} className="text-muted-foreground hover:text-foreground">
            <ChevronDown className={`w-4 h-4 transition-transform ${expanded ? 'rotate-180' : ''}`} />
          </button>
        </div>
      </div>

      {expanded && (
        <div className="p-4 space-y-4">
          {/* Generating state */}
          {isGenerating && (
            <div className="space-y-3">
              <div className="flex items-center gap-3 py-2">
                <Loader2 className="w-5 h-5 animate-spin text-primary flex-shrink-0" />
                <div>
                  <p className="text-sm font-medium text-foreground">Generating your story…</p>
                  <p className="text-xs text-muted-foreground">Narrative, memories, and images are being created.</p>
                </div>
              </div>
              {isStuckGenerating && (
                <div className="p-3 rounded-lg bg-amber-500/10 border border-amber-500/20">
                  <p className="text-xs text-amber-400 font-medium">Generation seems to be taking longer than expected.</p>
                </div>
              )}
              {cancelError && <p className="text-xs text-destructive">{cancelError}</p>}
              {actionError && <p className="text-xs text-destructive">{actionError}</p>}
              {/* Action controls — always available during generating */}
              <div className="flex flex-wrap gap-2 pt-1">
                <button
                  onClick={() => { setShowProgressModal(true); setActionError(null); }}
                  disabled={eventRegenerating || isCancellingGeneration || isReloading}
                  className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-secondary/60 border border-border text-foreground text-xs font-medium hover:bg-secondary transition-colors disabled:opacity-50"
                  title="See what has been generated so far — non-destructive"
                >
                  <Eye className="w-3 h-3" />
                  Review Progress
                </button>
                <button
                  onClick={handleRetryRemaining}
                  disabled={eventRetryingRemaining || eventRegenerating || isCancellingGeneration || isReloading}
                  className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-primary/10 border border-primary/30 text-primary text-xs font-medium hover:bg-primary/20 transition-colors disabled:opacity-50"
                  title="Continue only the unfinished portion — completed work is preserved"
                >
                  {eventRetryingRemaining ? <Loader2 className="w-3 h-3 animate-spin" /> : <RefreshCw className="w-3 h-3" />}
                  {eventRetryingRemaining ? 'Retrying…' : 'Retry Remaining'}
                </button>
                <button
                  onClick={handleReloadEvent}
                  disabled={isReloading || eventRegenerating || isCancellingGeneration}
                  className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-secondary/60 border border-border text-foreground text-xs font-medium hover:bg-secondary transition-colors disabled:opacity-50"
                  title="Check if generation completed"
                >
                  {isReloading ? <Loader2 className="w-3 h-3 animate-spin" /> : <RefreshCw className="w-3 h-3" />}
                  Reload
                </button>
                <button
                  onClick={handleCancelGeneration}
                  disabled={isCancellingGeneration || eventRegenerating || isReloading}
                  className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-amber-500/10 border border-amber-500/30 text-amber-400 text-xs font-medium hover:bg-amber-500/20 transition-colors disabled:opacity-50"
                  title="Stop waiting — your work is preserved. Use Review Progress to see what completed."
                >
                  {isCancellingGeneration ? <Loader2 className="w-3 h-3 animate-spin" /> : <X className="w-3 h-3" />}
                  {isCancellingGeneration ? 'Stopping…' : 'Stop'}
                </button>
                <button
                  onClick={handleEventRegenerate}
                  disabled={eventRegenerating || isCancellingGeneration || isReloading}
                  className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-orange-500/10 border border-orange-500/30 text-orange-400 text-xs font-medium hover:bg-orange-500/20 transition-colors disabled:opacity-50"
                  title="Delete all generated content and regenerate from scratch"
                >
                  {eventRegenerating ? <Loader2 className="w-3 h-3 animate-spin" /> : <RefreshCw className="w-3 h-3" />}
                  {eventRegenerating ? 'Regenerating…' : 'Regenerate from Scratch'}
                </button>
                <button
                  onClick={() => { setShowDeleteConfirm(true); setActionError(null); }}
                  disabled={eventDeleting || isCancellingGeneration || eventRegenerating}
                  className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-destructive/10 border border-destructive/30 text-destructive text-xs font-medium hover:bg-destructive/20 transition-colors disabled:opacity-50"
                  title="Delete event permanently"
                >
                  <Trash2 className="w-3 h-3" />
                  Delete
                </button>
              </div>
            </div>
          )}

          {/* Failed state */}
          {isFailed && (
            <div className="space-y-3">
              <div className="p-3 rounded-lg bg-destructive/10 border border-destructive/20">
                <p className="text-xs text-destructive font-medium">Generation failed</p>
                {event.generation_error && <p className="text-[10px] text-destructive/70 mt-1">{event.generation_error}</p>}
              </div>
              <div className="flex flex-wrap gap-2">
                <button
                  onClick={() => { setShowProgressModal(true); setActionError(null); }}
                  disabled={eventRegenerating}
                  className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-secondary/60 border border-border text-foreground text-xs font-medium hover:bg-secondary transition-colors disabled:opacity-50"
                  title="See what has been generated so far — non-destructive"
                >
                  <Eye className="w-3 h-3" />
                  Review Progress
                </button>
                <button
                  onClick={handleRetryRemaining}
                  disabled={eventRetryingRemaining || eventRegenerating}
                  className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-primary/10 border border-primary/30 text-primary text-xs font-medium hover:bg-primary/20 transition-colors disabled:opacity-50"
                  title="Continue only the unfinished portion — completed work is preserved"
                >
                  {eventRetryingRemaining ? <Loader2 className="w-3 h-3 animate-spin" /> : <RefreshCw className="w-3 h-3" />}
                  {eventRetryingRemaining ? 'Retrying…' : 'Retry Remaining'}
                </button>
                <button
                  onClick={handleEventRegenerate}
                  disabled={eventRegenerating}
                  className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-orange-500/10 border border-orange-500/30 text-orange-400 text-xs font-medium hover:bg-orange-500/20 transition-colors disabled:opacity-50"
                  title="Delete all generated content and regenerate from scratch"
                >
                  {eventRegenerating ? <Loader2 className="w-3 h-3 animate-spin" /> : <RefreshCw className="w-3 h-3" />}
                  {eventRegenerating ? 'Regenerating…' : 'Regenerate from Scratch'}
                </button>
                <button
                  onClick={() => { setShowDeleteConfirm(true); setActionError(null); }}
                  disabled={eventDeleting}
                  className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-destructive/10 border border-destructive/30 text-destructive text-xs font-medium hover:bg-destructive/20 transition-colors disabled:opacity-50"
                  title="Delete event permanently"
                >
                  <Trash2 className="w-3 h-3" />
                  Delete
                </button>
              </div>
            </div>
          )}

          {/* Complete state */}
          {isComplete && (
            <>
              {/* Venue + Participants */}
              <div className="flex flex-wrap gap-3 text-xs">
                <span className="flex items-center gap-1 text-muted-foreground">
                  <MapPin className="w-3 h-3" /> {venueDisplay}
                </span>
                <span className="flex items-center gap-1 text-muted-foreground">
                  <Users className="w-3 h-3" /> {totalParticipantCount} participant{totalParticipantCount !== 1 ? 's' : ''}
                </span>
                {focusNames.length > 0 && (
                  <span className="flex items-center gap-1 text-primary">
                    <Star className="w-3 h-3 fill-primary" /> Focus: {focusNames.join(', ')}
                  </span>
                )}
              </div>

              {/* Public Impact designation */}
              <div className="flex justify-end">
                <button
                  onClick={() => setShowPublicImpact(true)}
                  className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-primary/10 border border-primary/30 text-primary text-xs font-medium hover:bg-primary/20 transition-colors"
                >
                  <Globe className="w-3.5 h-3.5" />
                  Affects Public Relations
                </button>
              </div>

              {/* Narrative */}
              {event.generated_narrative && (
                <div>
                  <p className="text-[10px] font-bold uppercase tracking-wider text-muted-foreground mb-2">Story</p>
                  <div className="text-xs text-foreground/85 leading-relaxed whitespace-pre-line bg-secondary/30 rounded-lg p-3 max-h-80 overflow-y-auto">
                    {event.generated_narrative}
                  </div>
                </div>
              )}

              {/* Official outcome — offered only when the story actually completed one */}
              <StoryEventOutcomePrompt event={event} />

              {/* Images — always render all 3 moment slots for complete events */}
              <div>
                <p className="text-[10px] font-bold uppercase tracking-wider text-muted-foreground mb-2">
                  <Image className="w-3 h-3 inline mr-1" /> Moments Captured
                </p>
                <div className="space-y-3">
                  {['opening', 'key_moment', 'closing'].map(moment => {
                    const img = imageByMoment[moment];
                    const hasImage = !!img?.image_url;
                    const hasRecord = !!img;
                    const isFailedImg = hasRecord && !hasImage;
                    const isMissingImg = !hasRecord;
                    const isGeneratingMissing = !!generatingMissing[moment];

                    // Derive meaningful moment description from event context
                    const momentLabel = moment.replace('_', ' ');
                    const momentContextDesc = moment === 'opening'
                      ? `Opening scene at ${venueDisplay}${participantNames.length > 0 ? ` — ${participantNames.slice(0, 3).join(', ')}` : ''}`
                      : moment === 'key_moment'
                      ? `Key moment at ${venueDisplay}${focusNames.length > 0 ? ` — ${focusNames.join(', ')}` : participantNames.length > 0 ? ` — ${participantNames.slice(0, 2).join(', ')}` : ''}`
                      : `Closing scene at ${venueDisplay}${participantNames.length > 0 ? ` — ${participantNames.slice(0, 2).join(', ')}` : ''}`;

                    return (
                      <div key={moment} className="rounded-lg overflow-hidden border border-border bg-secondary/20">
                        {/* Image area — 3 states: successful, failed, missing */}
                        {hasImage ? (
                          <img src={img.image_url} alt={img.description || momentContextDesc} className="w-full aspect-[4/3] object-cover" />
                        ) : isGeneratingMissing ? (
                          <div className="aspect-[4/3] flex flex-col items-center justify-center gap-2 bg-primary/5">
                            <Loader2 className="w-6 h-6 animate-spin text-primary/60" />
                            <span className="text-[9px] text-primary/70">Generating {momentLabel}…</span>
                          </div>
                        ) : (
                          <div className={`aspect-[4/3] flex flex-col items-center justify-center gap-1 ${isFailedImg ? 'bg-destructive/10' : 'bg-secondary/50'}`}>
                            {isFailedImg ? (
                              <>
                                <AlertCircle className="w-6 h-6 text-destructive/50" />
                                <span className="text-[9px] text-destructive/70">Image failed to generate</span>
                              </>
                            ) : (
                              <>
                                <Image className="w-6 h-6 text-muted-foreground/40" />
                                <span className="text-[9px] text-muted-foreground/70 capitalize">{momentLabel} not yet generated</span>
                              </>
                            )}
                          </div>
                        )}
                        {/* Controls — ALWAYS rendered for every moment slot */}
                        <div className="px-3 py-2 flex items-center justify-between">
                          <div className="min-w-0">
                            <span className="text-[10px] font-medium text-foreground capitalize">{momentLabel}</span>
                            {hasImage && img.description ? (
                              <p className="text-[9px] text-muted-foreground mt-0.5 line-clamp-1">{img.description}</p>
                            ) : (
                              <p className="text-[9px] text-muted-foreground/70 mt-0.5 line-clamp-2">{momentContextDesc}</p>
                            )}
                          </div>
                          <div className="flex items-center gap-1 flex-shrink-0">
                            <button
                              onClick={() => isMissingImg ? handleGenerateMissingImage(moment) : openRegenModal(img)}
                              disabled={isGeneratingMissing}
                              className="p-1.5 rounded-lg bg-secondary/60 text-muted-foreground hover:text-foreground transition-colors disabled:opacity-40 disabled:cursor-not-allowed"
                              title={isMissingImg ? "Generate this missing image" : "Regenerate image"}
                            >
                              {isGeneratingMissing ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <RefreshCw className="w-3.5 h-3.5" />}
                            </button>
                            <button
                              onClick={() => openSendModal(img)}
                              disabled={!hasImage}
                              className="p-1.5 rounded-lg bg-primary/20 text-primary hover:bg-primary/30 transition-colors disabled:opacity-40 disabled:cursor-not-allowed"
                              title={hasImage ? "Send to character" : "Generate image before sending"}
                            >
                              <Send className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        </div>
                      </div>
                    );
                  })}
                </div>
                {missingGenError && (
                  <p className="text-[10px] text-destructive mt-2">{missingGenError}</p>
                )}
              </div>

              {/* Emotional Outcomes */}
              {event.emotional_outcomes?.length > 0 && (
                <div>
                  <p className="text-[10px] font-bold uppercase tracking-wider text-muted-foreground mb-2">
                    <Heart className="w-3 h-3 inline mr-1" /> Emotional Impact
                  </p>
                  <div className="space-y-1">
                    {event.emotional_outcomes.map((eo, i) => (
                      <div key={i} className="flex items-center gap-2 text-xs">
                        <span className="font-medium text-foreground">{eo.character_name}</span>
                        <span className="text-muted-foreground">→</span>
                        <span className="capitalize font-medium text-primary">{eo.emotion}</span>
                        <span className="text-[9px] text-muted-foreground">({eo.intensity})</span>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {/* Relationship Changes */}
              {event.relationship_changes?.length > 0 && (
                <div>
                  <p className="text-[10px] font-bold uppercase tracking-wider text-muted-foreground mb-2">Relationship Shifts</p>
                  <div className="space-y-1">
                    {event.relationship_changes.map((rc, i) => (
                      <div key={i} className="flex items-center gap-1.5 text-xs">
                        <span className="font-medium text-foreground">{rc.source_name}</span>
                        <span className="text-muted-foreground">→</span>
                        <span className="font-medium text-foreground">{rc.target_name}</span>
                        <span className="text-muted-foreground">:</span>
                        <span className={`capitalize ${rc.change === 'increased' ? 'text-emerald-400' : 'text-rose-400'}`}>
                          {rc.change} {rc.dimension}
                        </span>
                        <span className="text-[9px] text-muted-foreground">(+{rc.amount})</span>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {/* Memories */}
              {memories.length > 0 && (
                <div>
                  <p className="text-[10px] font-bold uppercase tracking-wider text-muted-foreground mb-2">Memories Created</p>
                  <div className="space-y-2">
                    {memories.map((mem, i) => (
                      <div key={i} className="p-2 rounded-lg bg-secondary/40 border border-border">
                        <div className="flex items-center gap-2 mb-1">
                          <span className="text-[10px] font-medium text-foreground">{mem.character_name}</span>
                          <span className={`text-[9px] px-1.5 py-0.5 rounded-full ${
                            mem.importance_score >= 7 ? 'bg-primary/20 text-primary' :
                            mem.importance_score >= 5 ? 'bg-amber-500/20 text-amber-400' :
                            'bg-muted text-muted-foreground'
                          }`}>
                            ★{mem.importance_score}
                          </span>
                        </div>
                        <p className="text-[10px] text-muted-foreground leading-relaxed">{mem.memory_text}</p>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {/* ── IMPACT PROOF SECTION ──────────────────────────────────── */}
              <div className="border-t border-border pt-3">
                <button
                  onClick={handleVerifyImpact}
                  disabled={impactLoading}
                  className="w-full flex items-center justify-center gap-2 py-2 rounded-lg bg-primary/10 border border-primary/30 text-primary text-xs font-medium hover:bg-primary/20 transition-colors disabled:opacity-50"
                >
                  {impactLoading
                    ? <><Loader2 className="w-3 h-3 animate-spin" /> Verifying impact records…</>
                    : <><Shield className="w-3 h-3" /> Verify & Backfill Impact Records</>
                  }
                </button>

                {impactError && (
                  <p className="text-xs text-destructive mt-2">{impactError}</p>
                )}

                {impactResult && (
                  <div className="mt-3 space-y-2">
                    {/* Summary bar with event-level overall status */}
                    <div className={`p-2 rounded-lg border flex items-center gap-2 ${overallBadge(impactResult.event_overall)}`}>
                     <Shield className="w-3 h-3" />
                     <span className="text-[10px] font-medium">
                       {impactResult.participant_count} participants · {impactResult.story_event_images} images · {impactResult.media_gallery_images} gallery images
                     </span>
                     <span className="text-[9px] px-1.5 py-0.5 rounded-full border border-current opacity-70 ml-auto">
                       {impactResult.event_overall?.replace(/_/g, ' ') || 'unknown'}
                     </span>
                    </div>

                    {/* Unverified systems warning */}
                    {impactResult.unverified_systems?.length > 0 && (
                     <div className="p-2 rounded-lg bg-amber-500/10 border border-amber-500/20">
                       <p className="text-[10px] font-bold text-amber-400 uppercase tracking-wider mb-1">Unverified Systems</p>
                       <div className="text-[9px] text-amber-300 flex flex-wrap gap-x-3 gap-y-0.5">
                         {impactResult.unverified_systems.map((sys, i) => (
                           <span key={i}>{sys.system}: {sys.statuses.join(', ')}</span>
                         ))}
                       </div>
                     </div>
                    )}

                    {/* Created records summary */}
                    {hasCreatedRecords && (
                     <div className="p-2 rounded-lg bg-primary/10 border border-primary/20">
                       <p className="text-[10px] font-bold text-primary uppercase tracking-wider mb-1">Records Created in This Run</p>
                       <div className="text-[9px] text-muted-foreground flex flex-wrap gap-x-3 gap-y-0.5">
                         {createdCounts.lifeEvents > 0 && <span>LifeEvents: {createdCounts.lifeEvents}</span>}
                         {createdCounts.memories > 0 && <span>Memories: {createdCounts.memories}</span>}
                         {createdCounts.charMems > 0 && <span>CharacterMemories: {createdCounts.charMems}</span>}
                         {createdCounts.charMemArrays > 0 && <span>Char.Memories: {createdCounts.charMemArrays}</span>}
                         {createdCounts.eventParts > 0 && <span>EventParts: {createdCounts.eventParts}</span>}
                         {createdCounts.locHistory > 0 && <span>LocationHistory: {createdCounts.locHistory}</span>}
                       </div>
                     </div>
                    )}

                    {/* Per-participant table — ALL systems, honest status */}
                    <div className="overflow-x-auto">
                      <table className="w-full text-[8px]">
                        <thead>
                          <tr className="border-b border-border">
                            <th className="text-left py-1.5 px-0.5 text-muted-foreground font-medium">Character</th>
                            <th className="text-center py-1.5 px-0.5 text-muted-foreground font-medium">SEMem</th>
                            <th className="text-center py-1.5 px-0.5 text-muted-foreground font-medium">LifeEv</th>
                            <th className="text-center py-1.5 px-0.5 text-muted-foreground font-medium">Memory</th>
                            <th className="text-center py-1.5 px-0.5 text-muted-foreground font-medium">CharMem</th>
                            <th className="text-center py-1.5 px-0.5 text-muted-foreground font-medium">Ch.Mems</th>
                            <th className="text-center py-1.5 px-0.5 text-muted-foreground font-medium">EvPart</th>
                            <th className="text-center py-1.5 px-0.5 text-muted-foreground font-medium">LocHist</th>
                            <th className="text-center py-1.5 px-0.5 text-muted-foreground font-medium">Overall</th>
                          </tr>
                        </thead>
                        <tbody>
                          {(impactResult.participants || []).map((p, i) => (
                            <tr key={i} className="border-b border-border/40 hover:bg-secondary/30">
                              <td className="py-1.5 px-0.5">
                                <div className="flex items-center gap-1">
                                  <span className="font-medium text-foreground text-[8px] truncate max-w-[60px]" title={p.character_name}>{p.character_name}</span>
                                  {p.is_focus && <span className="text-[6px] px-1 py-0.5 rounded bg-primary/20 text-primary">★</span>}
                                </div>
                              </td>
                              <td className="text-center py-1.5 px-0.5">{recordStatusIcon(p.story_event_memory)}</td>
                              <td className="text-center py-1.5 px-0.5">{recordStatusIcon(p.life_event)}</td>
                              <td className="text-center py-1.5 px-0.5">{recordStatusIcon(p.memory)}</td>
                              <td className="text-center py-1.5 px-0.5">{recordStatusIcon(p.character_memory)}</td>
                              <td className="text-center py-1.5 px-0.5">{recordStatusIcon(p.char_memories_array)}</td>
                              <td className="text-center py-1.5 px-0.5">{recordStatusIcon(p.event_participation)}</td>
                              <td className="text-center py-1.5 px-0.5">{recordStatusIcon(p.location_history)}</td>
                              <td className="text-center py-1.5 px-0.5">
                                <span className={`text-[7px] px-1 py-0.5 rounded-full border ${overallBadge(p.overall)}`}>
                                  {p.overall?.replace(/_/g, ' ') || '?'}
                                </span>
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>

                    {/* Legend */}
                    <div className="flex items-center gap-3 text-[8px] text-muted-foreground px-1 flex-wrap">
                      <span className="flex items-center gap-1"><CheckCircle2 className="w-3 h-3 text-emerald-400" /> verified</span>
                      <span className="flex items-center gap-1"><CheckCircle2 className="w-3 h-3 text-primary" /> created</span>
                      <span className="flex items-center gap-1"><XCircle className="w-3 h-3 text-destructive" /> query failed</span>
                      <span className="flex items-center gap-1"><AlertCircle className="w-3 h-3 text-amber-400" /> missing</span>
                      <span className="flex items-center gap-1"><AlertCircle className="w-3 h-3 text-slate-500" /> unverified</span>
                    </div>
                  </div>
                )}
              </div>
            </>
          )}
        </div>
      )}

      {/* ── SEND MODAL ────────────────────────────────────────────────────── */}
      {showSendModal && sendImage && (
        <div className="fixed inset-0 bg-black/60 z-50 flex items-end justify-center pb-24 pt-4 px-4" onClick={() => setShowSendModal(false)}>
          <div className="w-full max-w-sm bg-card border border-border rounded-3xl overflow-hidden" onClick={e => e.stopPropagation()}>
            <div className="flex items-center justify-between px-5 py-4 border-b border-border">
              <h3 className="text-sm font-semibold text-foreground">Send Image To</h3>
              <button onClick={() => setShowSendModal(false)} className="p-1 hover:bg-secondary rounded-lg"><X className="w-4 h-4 text-muted-foreground" /></button>
            </div>
            <div className="p-4 max-h-64 overflow-y-auto space-y-1">
              {[
                { group: 'Active Characters', chars: groupedChars.active },
                { group: 'Family', chars: groupedChars.family },
                { group: 'NPCs', chars: groupedChars.npc },
                { group: 'Services', chars: groupedChars.service },
              ].filter(g => g.chars.length > 0).map(({ group, chars }) => (
                <div key={group}>
                  <p className="text-[10px] font-semibold text-muted-foreground uppercase px-1 py-1">{group}</p>
                  {chars.map(c => (
                    <label key={c.id} className="flex items-center gap-2 px-2 py-2 hover:bg-secondary/40 rounded-lg cursor-pointer">
                      <input type="checkbox" checked={selectedRecipientIds.has(c.id)} onChange={() => toggleRecipient(c.id)} className="w-4 h-4" />
                      <span className="text-sm text-foreground">{c.name || c.display_name}</span>
                    </label>
                  ))}
                </div>
              ))}
            </div>
            <div className="flex-shrink-0 border-t border-border p-4 flex flex-col gap-2">
              {sendError && <p className="text-xs text-destructive">{sendError}</p>}
              <div className="flex gap-2">
                <button onClick={() => setShowSendModal(false)} className="flex-1 py-2 rounded-xl bg-secondary text-secondary-foreground text-sm">Cancel</button>
                <button onClick={handleSend} disabled={sending || sendSent || selectedRecipientIds.size === 0}
                  className="flex-1 py-2 rounded-xl bg-primary text-primary-foreground text-sm font-medium disabled:opacity-50">
                  {sendSent ? '✓ Sent!' : sending ? 'Sending…' : 'Send'}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* ── ACTION ERROR ─────────────────────────────────────────────────────── */}
      {actionError && (
        <div className="px-4 py-2 text-xs text-destructive bg-destructive/10 border-t border-destructive/20">
          {actionError}
        </div>
      )}

      {/* ── DELETE CONFIRMATION ───────────────────────────────────────────────── */}
      {showDeleteConfirm && (
        <div className="fixed inset-0 bg-black/60 z-50 flex items-end justify-center pb-24 pt-4 px-4" onClick={() => setShowDeleteConfirm(false)}>
          <div className="w-full max-w-sm bg-card border border-border rounded-3xl overflow-hidden" onClick={e => e.stopPropagation()}>
            <div className="flex items-center justify-between px-5 py-4 border-b border-border">
              <h3 className="text-sm font-semibold text-foreground">Delete Story Event</h3>
              <button onClick={() => setShowDeleteConfirm(false)} className="p-1 hover:bg-secondary rounded-lg"><X className="w-4 h-4 text-muted-foreground" /></button>
            </div>
            <div className="p-4">
              <p className="text-xs text-muted-foreground">
                This will permanently delete "{event?.title}" and all associated memories, images, life events, and participation records. This cannot be undone.
              </p>
            </div>
            <div className="flex gap-2 border-t border-border p-4">
              <button onClick={() => setShowDeleteConfirm(false)} className="flex-1 py-2 rounded-xl bg-secondary text-secondary-foreground text-sm">Cancel</button>
              <button onClick={handleEventDelete} disabled={eventDeleting}
                className="flex-1 py-2 rounded-xl bg-destructive text-destructive-foreground text-sm font-medium disabled:opacity-50 flex items-center justify-center gap-2">
                {eventDeleting ? <><Loader2 className="w-4 h-4 animate-spin" /> Deleting…</> : 'Delete Permanently'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ── EDIT MODAL ─────────────────────────────────────────────────────────── */}
      {showEditModal && event && (
        <StoryEventEditor
          event={event}
          characters={characters}
          currentUser={currentUser}
          onSaved={handleEventEditSave}
          onCancel={() => setShowEditModal(false)}
        />
      )}

      {/* ── UNIFIED REGENERATE MODAL (reasons + identity selection) ───────────── */}
      {showRegenModal && regenImage && (
        <div className="fixed inset-0 bg-black/60 z-50 flex items-end justify-center pb-24 pt-4 px-4" onClick={() => setShowRegenModal(false)}>
          <div className="w-full max-w-sm bg-card border border-border rounded-3xl overflow-hidden" onClick={e => e.stopPropagation()}>
            <div className="flex items-center justify-between px-5 py-4 border-b border-border">
              <h3 className="text-sm font-semibold text-foreground">Regenerate Image</h3>
              <button onClick={() => setShowRegenModal(false)} className="p-1 hover:bg-secondary rounded-lg"><X className="w-4 h-4 text-muted-foreground" /></button>
            </div>
            
            {/* ── 1. REASONS ──────────────────────────────────────────────── */}
            <div className="p-4 space-y-2">
              <p className="text-xs text-muted-foreground">Why regenerate this {regenImage.moment_type?.replace('_', ' ') || 'moment'} image? Select all that apply:</p>
              {REGEN_REASONS.map(r => {
                const isSelected = regenReasons.has(r.id);
                return (
                  <button key={r.id} onClick={() => toggleRegenReason(r.id)}
                    className={`w-full flex items-center gap-3 px-4 py-3 rounded-2xl border transition-all text-left ${
                      isSelected ? 'border-primary bg-primary/10 text-primary' : 'border-border bg-secondary/40 text-foreground hover:border-primary/40'
                    }`}>
                    <span className="text-lg">{r.icon}</span>
                    <span className="text-sm font-medium">{r.label}</span>
                    {isSelected && <Check className="w-4 h-4 ml-auto text-primary" />}
                  </button>
                );
              })}

              {/* ── 2. IDENTITY SELECTION ──────────────────────────────────── */}
              <div className="border-t border-border pt-3 mt-3">
                <p className="text-xs text-muted-foreground mb-2">
                  Select which identities appear in the regenerated image. Selected identities' reference photos and appearance data will be used.
                </p>
                {regenReasons.has('does_not_look_like_them') && regenVisibleIds.size === 0 && (
                  <p className="text-[10px] text-destructive mb-2 px-2 py-1.5 rounded-lg bg-destructive/10 border border-destructive/20">
                    "Doesn't look like them" requires at least one selected identity.
                  </p>
                )}
                <div className="space-y-1 max-h-48 overflow-y-auto">
                  {identityRoster.map((char) => {
                    const isParticipant = char._isUser
                      ? false
                      : eventParticipantIds.has(char.id);
                    const isFocus = char._isUser ? false : (event.focus_character_ids || []).includes(char.id);
                    const isSelected = regenVisibleIds.has(char.id);
                    const charTypeLabel = char._isUser
                      ? 'User'
                      : {
                          active_created_character: 'Active',
                          npc_family_member: 'Family',
                          npc_fictitious: 'NPC',
                          npc_world_service: 'Service',
                        }[char.character_type] || 'Other';
                    const avatarUrl = char.avatar_url || char.image_avatar_url || null;

                    return (
                      <button key={char.id} onClick={() => toggleRegenIdentity(char.id)}
                        className={`w-full flex items-center gap-3 px-3 py-2.5 rounded-2xl border transition-all text-left ${
                          isSelected ? 'border-primary bg-primary/10 text-primary' : 'border-border bg-secondary/40 text-foreground hover:border-primary/40'
                        }`}>
                        <div className="w-8 h-8 rounded-full overflow-hidden shrink-0 bg-secondary border border-border">
                          {avatarUrl ? (
                            <img src={avatarUrl} alt="" className="w-full h-full object-cover" />
                          ) : (
                            <div className="w-full h-full flex items-center justify-center text-[10px] font-medium text-muted-foreground">
                              {(char.name || char.display_name || '?')[0]}
                            </div>
                          )}
                        </div>
                        <div className="flex-1 min-w-0">
                          <span className="text-sm font-medium truncate block">{char.name || char.display_name}</span>
                          <div className="flex items-center gap-1.5">
                            <span className="text-[9px] text-muted-foreground">{charTypeLabel}</span>
                            {isParticipant && (
                              <span className="text-[8px] px-1.5 py-0.5 rounded-full bg-emerald-500/20 text-emerald-400 border border-emerald-500/30 shrink-0">Event Participant</span>
                            )}
                          </div>
                        </div>
                        {isFocus && <span className="text-[8px] px-1.5 py-0.5 rounded-full bg-primary/20 text-primary shrink-0">★</span>}
                        {isSelected && <Check className="w-4 h-4 shrink-0 text-primary" />}
                      </button>
                    );
                  })}
                </div>
              </div>
            </div>

            {/* ── FOOTER ──────────────────────────────────────────────── */}
            <div className="flex-shrink-0 border-t border-border p-4 flex flex-col gap-2">
              {regenError && <p className="text-xs text-destructive">{regenError}</p>}
              <div className="flex gap-2">
                <button onClick={() => setShowRegenModal(false)} className="flex-1 py-2 rounded-xl bg-secondary text-secondary-foreground text-sm">Cancel</button>
                <button onClick={handleRegenerate} disabled={regenReasons.size === 0 || regenerating}
                  className="flex-1 py-2 rounded-xl bg-primary text-primary-foreground text-sm font-medium disabled:opacity-50 flex items-center justify-center gap-2">
                  {regenerating ? <><Loader2 className="w-4 h-4 animate-spin" /> Generating…</> : 'Regenerate'}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* ── PUBLIC IMPACT MODAL ──────────────────────────────────────────────── */}
      {showPublicImpact && event && (
        <PublicImpactModal event={event} onClose={() => setShowPublicImpact(false)} />
      )}

      {/* ── GENERATION PROGRESS MODAL ─────────────────────────────────────────── */}
      {showProgressModal && event && (
        <GenerationProgressModal
          eventId={eventId}
          event={event}
          memories={memories}
          images={images}
          onRetryRemaining={handleRetryRemaining}
          retryingRemaining={eventRetryingRemaining}
          onClose={() => setShowProgressModal(false)}
        />
      )}
    </div>
  );
}