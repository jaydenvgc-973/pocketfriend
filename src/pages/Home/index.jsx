import React, { useEffect, useState, useRef } from "react";
import { base44 } from "@/api/base44Client";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { useUserSettings } from "@/hooks/useUserSettings";
import { useNavigate, Link } from "react-router-dom";
import { Plus, Users, Settings, Wrench, RefreshCw } from "lucide-react";
import { Button } from "@/components/ui/button";
import { motion, AnimatePresence } from "framer-motion";
import CharacterCard from "@/components/home/CharacterCard";
import UserCard from "@/components/home/UserCard";
import EntertainmentQuickAccess from "@/components/home/EntertainmentQuickAccess";
import DeleteCharacterDialog from "@/components/home/DeleteCharacterDialog";
import CharacterInteractionSimulator from "@/components/home/CharacterInteractionSimulator";
import BottomNav from "@/components/BottomNav";
import PullToRefresh from "@/components/native/PullToRefresh";
import DailyAchievementReminder from "@/components/home/DailyAchievementReminder";
import TroubleshootingPanelHome from "@/components/home/TroubleshootingPanelHome";
import IncarcerationReleaseModal from "@/components/home/IncarcerationReleaseModal";
import GraduationEventModal from "@/components/home/GraduationEventModal";

import InviteOutModal from "@/components/home/InviteOutModal";
import NPCContactPanel from "@/components/home/NPCContactPanel";
import ServiceOperatorSection from "@/components/home/ServiceOperatorSection";
import HomeSectionHeading from "@/components/home/HomeSectionHeading";
import CollapsibleSimulateInteraction from "@/components/home/CollapsibleSimulateInteraction";
import CommunityEventsStrip from "@/components/home/CommunityEventsStrip.jsx";
import WeeklyPublicationCard from "@/components/home/WeeklyPublicationCard.jsx";
import OwnerJobApplications from "@/components/home/OwnerJobApplications.jsx";
import { getCharactersForHomepage } from "@/lib/characterEditableListResolver";
import { isDeletionCompleted } from "@/lib/characterDeletionState";
import { useOwnedCharacters } from "@/hooks/useOwnedCharacters";
import { usePageContext } from "@/hooks/usePageContext";
import { lfcRead, lfcWrite } from "@/lib/localFirstCache.js";
import { useStableLocationReferences } from "@/hooks/useStableLocationReferences";
import { useHomeConversations } from "@/hooks/useHomeConversations";
import { useHomeUnreadCounts } from "@/hooks/useHomeUnreadCounts";
import { useHomeInvitations } from "@/hooks/useHomeInvitations";

export default function Home() {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const [pendingDelete, setPendingDelete] = useState(null);
  const [showTroubleshooting, setShowTroubleshooting] = useState(false);
  const [isSyncing, setIsSyncing] = useState(false);
  const [invitations, setInvitations] = useState(null);
  // Guards "Carry on without me" so a second tap cannot teleport twice.
  const [carryOnBusy, setCarryOnBusy] = useState(false);
  const [pendingReleases, setPendingReleases] = useState([]);
  const [graduationEvents, setGraduationEvents] = useState([]);

  // Resolve user FIRST — useUserSettings receives the email override to eliminate
  // the cold-cache waterfall where settings wait for a second user query resolution.
  const { data: currentUser = null } = useQuery({
    queryKey: ["user"],
    queryFn: () => base44.auth.me(),
    staleTime: 5 * 60 * 1000,
    refetchOnWindowFocus: false
  });

  // Refresh character data on every Home navigation so stale cards don't persist.
  // invalidateQueries marks the cached data stale and triggers a background refetch —
  // the existing cache renders immediately, fresh data replaces it when the fetch
  // resolves. This is a one-time fetch on navigation, not polling.
  useEffect(() => {
    if (!currentUser?.email) return;
    queryClient.invalidateQueries({ queryKey: ["characters", currentUser.email] });
  }, [currentUser?.email, queryClient]);

  // Pass currentUser?.email so useUserSettings can load settings in parallel with
  // the user query, not sequentially after it. On warm cache this is a no-op.
  // On cold cache this eliminates the blank balance delay.
  const { settings: userSettings, isLoading: isSettingsLoading, isError: isSettingsError } = useUserSettings(currentUser?.email || null);
  // Keep settings as array-compatible for legacy references (onClose invite modal)
  const settings = userSettings?.id ? [userSettings] : [];

  // home_anchor_character_ids: stable IDs of continuity anchor characters (e.g. Ethan, Melody).
  // CRITICAL: Only pass anchors AFTER settings has finished loading.
  // Passing [] while settings is still loading causes the bootstrap guard to run its
  // first recovery pass without anchor knowledge, self-lock recoveryFiredRef, and then
  // ignore anchors permanently even after settings loads with real IDs.
  const anchorCharacterIds = !isSettingsLoading && userSettings?.home_anchor_character_ids?.length ?
  userSettings.home_anchor_character_ids :
  [];

  const {
    allCharacters,
    rlsCharacters: characters,
    isInitialLoading,
    isInitialLoading: isLoading,
    isRefreshing,
    isFinancialLoading,
    financialIndex
  } = useOwnedCharacters(currentUser, userSettings?.default_character_id || null, anchorCharacterIds);

  // Shared stable location hook — deletion-safe LKG, single source of truth
  const { locationsData, isLoading: isLocationsLoading, isError: isLocationsError } = useStableLocationReferences(currentUser?.email);

  // Real-time: invalidate locations when a LocationReference is created or deleted.
  // IMPORTANT: automations write Character records, not LocationReference records — so
  // this subscriber fires only when the user explicitly adds/removes a location.
  // UPDATE events are intentionally excluded: name/zone edits don't affect the dropdown list.
  // DEBOUNCE: 5 minutes — location structure changes are infrequent user actions.
  // This prevents automation-triggered LocationReference writes (e.g. temporary housing
  // creation) from firing a fetchAllLocationsForUser call on every automation tick.
  const locationInvalidateTimerRef = useRef(null);
  useEffect(() => {
    const unsubscribe = base44.entities.LocationReference.subscribe((event) => {
      // Only react to structural changes (create/delete), not field updates
      if (event.type !== "create" && event.type !== "delete") return;
      if (locationInvalidateTimerRef.current) return; // already scheduled — skip
      locationInvalidateTimerRef.current = setTimeout(() => {
        locationInvalidateTimerRef.current = null;
        queryClient.invalidateQueries({ queryKey: ["locationReferences", currentUser?.email] });
      }, 5 * 60 * 1000); // 5 min debounce — structural location changes are rare user actions
    });
    return () => {
      unsubscribe();
      if (locationInvalidateTimerRef.current) {
        clearTimeout(locationInvalidateTimerRef.current);
        locationInvalidateTimerRef.current = null;
      }
    };
  }, [currentUser?.email, queryClient]);

  // Build location map — ready when loading completes, regardless of whether result is empty.
  // CRITICAL FIX: never gate on locationsData.length > 0 — an account with zero locations
  // is a valid state and must still render the homepage. Gating on length causes infinite spinner.
  const isLocationMapReady = !isLocationsLoading;
  const locationMap = isLocationMapReady ? Object.fromEntries((locationsData || []).map((l) => [l.id, l])) : {};



  // PRIORITY ARCHITECTURE: completeStuckTravelUserScoped, checkAndTriggerInvites,
  // and checkLifecycleEvents are NOT startup requirements. They are maintenance,
  // repair, and enrichment tasks that do not belong in Home startup.
  // They have been removed from this mount sequence per the priority correction plan.
  // - completeStuckTravelUserScoped → Priority 6: triggered by Travel page or scheduled automation
  // - checkAndTriggerInvites → Priority 7: idle processing, triggered after user is settled
  // - checkLifecycleEvents → Priority 6: server-side automation owns this, not the client

  // Real-time character cache sync has been moved into useOwnedCharacters.js.
  // It is now active on every page that mounts the hook (Home, Travel, Map),
  // not only when Home is mounted. No duplicate subscription here.

  const deleteMutation = useMutation({
    mutationFn: async ({ id, cause, closeness }) => {
      const activeOthers = characters.filter((c) => c.id !== id && c.status !== "deleted");
      const departed = characters.find((c) => c.id === id);
      if (departed) {
        await Promise.all(activeOthers.map((c) =>
        base44.entities.Character.update(c.id, {
          departed_characters: [
          ...(c.departed_characters || []),
          { name: departed.name, cause, relationship_closeness: closeness }]

        })
        ));
      }
      return base44.entities.Character.delete(id);
    },
    onSuccess: (_, { id }) => {
      setPendingDelete(null);
      // Surgical cache remove — avoids full 300-record re-fetch just for a delete
      queryClient.setQueryData(["characters", currentUser?.email], (prev) => {
        if (!Array.isArray(prev)) return prev;
        return prev.filter((c) => c.id !== id);
      });
    }
  });

  const moveAwayMutation = useMutation({
    mutationFn: async (id) => {
      const activeOthers = characters.filter((c) => c.id !== id && c.status !== "deleted" && c.status !== "moved_away");
      const mover = characters.find((c) => c.id === id);
      if (mover) {
        await Promise.all(activeOthers.map((c) =>
        base44.entities.Character.update(c.id, {
          departed_characters: [
          ...(c.departed_characters || []),
          { name: mover.name, cause: "moved_away", relationship_closeness: "acquaintance" }]

        })
        ));
      }
      return base44.entities.Character.update(id, { status: "moved_away" });
    },
    onSuccess: (_, id) => {
      // Surgical cache patch — mark moved_away without re-fetching
      queryClient.setQueryData(["characters", currentUser?.email], (prev) => {
        if (!Array.isArray(prev)) return prev;
        return prev.map((c) => c.id === id ? { ...c, status: "moved_away" } : c);
      });
    }
  });

  const moveBackMutation = useMutation({
    mutationFn: async (id) => {
      return base44.entities.Character.update(id, { status: "active" });
    },
    onSuccess: (_, id) => {
      // Surgical cache patch — restore active without re-fetching
      queryClient.setQueryData(["characters", currentUser?.email], (prev) => {
        if (!Array.isArray(prev)) return prev;
        return prev.map((c) => c.id === id ? { ...c, status: "active" } : c);
      });
    }
  });

  useEffect(() => {
    if (!isLoading && !currentUser?.email) {
      navigate("/");
    }
  }, [isLoading, currentUser?.email, navigate]);

  // REFRESH / RE-SYNC: discard all stale homepage state and force authoritative re-read.
  // This is a synchronization action only — no mutations, no type changes, no repairs.
  // Rules:
  //   - character records (location, presence, needs, sleep, work, school, travel) are re-fetched from DB
  //   - location references are re-fetched
  //   - travel sessions are re-fetched
  //   - conversations + unread counts are re-fetched
  //   - old cached state is discarded before re-fetch (removeQueries), not merged with stale data
  // Cached data must never be the authority source — this forces a clean read.
  const handleRefreshSync = async () => {
    if (isSyncing || !currentUser?.email) return;
    setIsSyncing(true);
    try {
      const email = currentUser.email;
      // Remove stale caches so old location/presence/sleep/travel data cannot win over the re-fetch
      queryClient.removeQueries({ queryKey: ["characters", email] });
      queryClient.removeQueries({ queryKey: ["locationReferences", email] });
      queryClient.removeQueries({ queryKey: ["travelSessions", email] });
      queryClient.removeQueries({ queryKey: ["homeConversations", email] });
      queryClient.removeQueries({ queryKey: ["homeUnread", email] });
      // Force immediate authoritative refetch of all authority sources
      await Promise.all([
      queryClient.refetchQueries({ queryKey: ["characters", email] }),
      queryClient.refetchQueries({ queryKey: ["locationReferences", email] }),
      queryClient.refetchQueries({ queryKey: ["travelSessions", email] })]
      );
    } finally {
      setIsSyncing(false);
    }
  };

  // Register page context so simulationGate knows home is active (no specific character/location)
  usePageContext({ page: 'home' });

  // SHARED CONVERSATION + UNREAD LAYER
  // ONE Conversation.filter for all characters (not per-card).
  // ONE batched Message.filter pass for all conversations (not per-card).
  // CharacterCard receives its pre-computed badge counts as props — zero independent queries.
  const { allConversations: homeConversations, getConversationsForCharacter } = useHomeConversations(currentUser?.email);
  const { getUnreadForCharacter } = useHomeUnreadCounts(currentUser?.email, homeConversations);

  // Restore character-initiated invitations on the homepage.
  // Characters invite the user without being prompted first.
  const settingsLoaded = !isSettingsLoading && !isSettingsError && userSettings?.id;
  useHomeInvitations({ settingsLoaded, userSettings, setInvitations });

  // Auto-sanitize stale default_character_id:
  // If UserSettings.default_character_id points to a character not in the loaded list,
  // clear it silently — once per session — so it doesn't keep triggering recovery checks.
  const staleDefaultClearedRef = useRef(false);
  useEffect(() => {
    const defaultId = userSettings?.default_character_id;
    if (!defaultId || staleDefaultClearedRef.current) return;
    if (!userSettings?.id || allCharacters.length === 0) return;
    const exists = allCharacters.some((c) => c.id === defaultId);
    if (!exists) {
      staleDefaultClearedRef.current = true;
      console.log(`[Home] Stale default_character_id=${defaultId} — clearing from UserSettings`);
      base44.entities.UserSettings.update(userSettings.id, { default_character_id: null }).catch(() => {});
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [userSettings?.default_character_id, userSettings?.id, allCharacters.length]);

  const defaultChar = allCharacters.find((c) => c.is_default);
  const customChars = allCharacters.filter((c) => !c.is_default && c.status !== "deleted" && c.status !== "soft_deleted" && c.status !== "merged");

  // Use unified resolver to get homepage-eligible characters from the full merged pool
  const { activeCharacters } = getCharactersForHomepage(customChars, currentUser?.id, currentUser?.email);

  // HOMEPAGE CARD ELIGIBILITY — STRICT RULE, NO FALLBACKS:
  // Standard homepage cards are generated only from records whose canonical
  // character_type is exactly "active_created_character". No other type is eligible.
  // Profile data, memories, relationships, finance records, or contact links do not
  // confer homepage eligibility. Vick uses VickServiceCard exclusively and does not
  // pass through this filter.
  const activeCustomChars = activeCharacters.
  filter((c) =>
  c.character_type === "active_created_character" && (
  c.status === "active" || !c.status) &&
  !c.exclude_from_homepage
  ).
  sort((a, b) => {
    const aAnchorIdx = anchorCharacterIds.indexOf(a.id);
    const bAnchorIdx = anchorCharacterIds.indexOf(b.id);
    // Both are anchors — sort by their declared priority order
    if (aAnchorIdx !== -1 && bAnchorIdx !== -1) return aAnchorIdx - bAnchorIdx;
    // Only a is an anchor — a comes first
    if (aAnchorIdx !== -1) return -1;
    // Only b is an anchor — b comes first
    if (bAnchorIdx !== -1) return 1;
    // Neither is an anchor — alphabetical
    const nameA = (a.display_name || a.name || '').toLowerCase();
    const nameB = (b.display_name || b.name || '').toLowerCase();
    return nameA.localeCompare(nameB);
  });
  const movedAwayChars = customChars.filter((c) => c.status === "moved_away" && c.character_type === "active_created_character");
  // Deceased characters awaiting record deletion stay reachable from here so their
  // profile (cause of death, deletion timing) remains accessible during the window.
  const deceasedChars = customChars.filter((c) => c.status === "deceased");
  const canCreate = true;
  const canMoveBack = movedAwayChars.length > 0;
  const showPerformanceWarning = activeCustomChars.length >= 7;

  const verifiedActiveCustomChars = activeCustomChars;

  // PRIORITY ARCHITECTURE: Financial integrity audit removed from Home startup.
  // This was a Priority 8 violation — diagnostics do not belong in the Home render pipeline.
  // Financial data integrity is verified at the CharacterCard level (console.error only)
  // when the data is actually needed for display, not proactively at page mount.

  return (
    <PullToRefresh onRefresh={() => queryClient.invalidateQueries()}>
    <div className="min-h-screen bg-background">
      <AnimatePresence>
        {pendingDelete &&
          <DeleteCharacterDialog
            character={pendingDelete}
            onConfirm={({ cause, closeness }) => deleteMutation.mutate({ id: pendingDelete.id, cause, closeness })}
            onCancel={() => setPendingDelete(null)} />

          }
      </AnimatePresence>
      <div className="sticky top-0 z-10 bg-background/80 backdrop-blur-xl border-b border-border px-4 py-3 my-1 mx-auto">
        <div className="max-w-lg mx-auto">
          {/* The header never widens the page: the title gives way (truncating) and the
                           controls keep their own space, so every control stays reachable on a phone. */}
          <div className="flex items-center justify-between gap-2 mb-3">
            <h1 className="min-w-0 truncate text-xl font-bold text-foreground">DigiSideLife</h1>
            <div className="flex items-center gap-1.5 flex-shrink-0">
              <Link to="/groups">
                <Button variant="ghost" size="icon" className="rounded-full text-muted-foreground hover:text-foreground">
                  <Users className="w-5 h-5" />
                </Button>
              </Link>
              <button
                  onClick={handleRefreshSync}
                  disabled={isSyncing}
                  className="p-2 rounded-xl bg-secondary text-muted-foreground hover:text-foreground transition-colors disabled:opacity-50"
                  title="Re-sync — discard stale cache and reload authoritative character state">
                
                <RefreshCw className={`w-4 h-4 ${isSyncing ? "animate-spin" : ""}`} />
              </button>
              <button
                  onClick={() => setShowTroubleshooting(true)}
                  className="p-2 rounded-xl bg-secondary text-muted-foreground hover:text-foreground transition-colors"
                  title="Troubleshoot Home page">
                
                <Wrench className="w-4 h-4" />
              </button>
              <Link to="/settings">
                <Button variant="ghost" size="icon" className="rounded-full text-muted-foreground hover:text-foreground">
                  <Settings className="w-5 h-5" />
                </Button>
              </Link>
            </div>
          </div>
        </div>
      </div>

      {isInitialLoading && allCharacters.length === 0 &&
        <div className="max-w-lg mx-auto px-6 py-6 flex items-center justify-center min-h-[200px]">
          <div className="w-8 h-8 border-4 border-primary/20 border-t-primary rounded-full animate-spin"></div>
        </div>
        }

      {(!isInitialLoading || allCharacters.length > 0) &&
        <div className="max-w-lg mx-auto px-6 py-6 pb-32 space-y-6">

          {currentUser &&
          <UserCard
            user={currentUser}
            settings={userSettings || {}}
            settingsId={userSettings?.id}
            settingsLoading={isSettingsLoading}
            settingsError={isSettingsError}
            locations={locationsData}
            isLocationsLoading={isLocationsLoading}
            isLocationsError={isLocationsError} />

          }

          {/* Entertainment is reachable without a scene, a trip or a chosen character. */}
          <EntertainmentQuickAccess />

          {/* ── YOUR WORLD ─────────────────────────────────────────────────── */}
          <HomeSectionHeading title="Your World" />
          {currentUser &&
          <CommunityEventsStrip
            currentUser={currentUser}
            characters={[
            ...(defaultChar ? [defaultChar] : []),
            ...activeCustomChars]
            }
            allCharacters={allCharacters} />

          }

          <WeeklyPublicationCard />

          {/* ── YOUR CONNECTIONS ───────────────────────────────────────────── */}
          <HomeSectionHeading title="Your Connections" />

          {defaultChar &&
          <div>
              <p className="text-xs font-medium text-muted-foreground uppercase tracking-wider mb-3">Your character</p>
              <CharacterCard character={defaultChar} locationMap={locationMap} locationData={{}} financialRecord={financialIndex[defaultChar.id] || null} isFinancialLoading={isFinancialLoading} unreadCounts={getUnreadForCharacter(defaultChar.id)} />
            </div>
          }

          {/* The existing Simulate Interaction tool, folded away until it is wanted. */}
          {(defaultChar && activeCustomChars.length >= 1) || activeCustomChars.length >= 2 ?
          <CollapsibleSimulateInteraction>
            <CharacterInteractionSimulator
              currentUser={currentUser}
              userSettings={userSettings}
              characters={[
              ...(defaultChar ? [defaultChar] : []),
              ...activeCustomChars,
              ...allCharacters.filter((c) =>
              ['npc_fictitious', 'npc_family_member', 'npc_regular', 'npc_world_service'].includes(c.character_type) &&
              c.status === 'active' &&
              !c.diagnostic_only &&
              !c.exclude_from_roster
              )]
              } />
          </CollapsibleSimulateInteraction> : null}
          
          {/* Every established Service Operator this account has — one card each. */}
          {currentUser?.email &&
          <ServiceOperatorSection ownerEmail={currentUser.email} locationMap={locationMap} />
          }

          {/* Applications for the businesses this account hires for — the same records
              the Location page and Scenes decide on. */}
          {currentUser?.email && <OwnerJobApplications ownerEmail={currentUser.email} />}

          <div>
            {showPerformanceWarning &&
            <div className="mb-3 p-3 rounded-lg bg-amber-500/10 border border-amber-500/30">
                <p className="text-xs font-medium text-amber-600 mb-1">⚠️ Performance Notice</p>
                <p className="text-xs text-amber-600/80">You have {activeCustomChars.length} custom characters. The app may slow down with many active characters. Performance depends on your device.</p>
              </div>
            }
            <div className="flex items-center justify-between mb-3">
              <p className="text-xs font-medium text-muted-foreground uppercase tracking-wider">Custom characters ({verifiedActiveCustomChars.length})</p>
              {canCreate &&
              <Link to="/create">
                  <motion.button whileTap={{ scale: 0.95 }} className="flex items-center gap-1.5 text-xs text-primary font-medium">
                    <Plus className="w-3.5 h-3.5" /> Create
                  </motion.button>
                </Link>
              }
            </div>
            {activeCustomChars.length === 0 && movedAwayChars.length === 0 && deceasedChars.length === 0 ?
            <Link to="/create">
                <motion.div whileTap={{ scale: 0.98 }} className="border-2 border-dashed border-border rounded-2xl p-8 flex flex-col items-center justify-center text-center cursor-pointer hover:border-primary/30 transition-colors">
                  <div className="w-12 h-12 rounded-full bg-primary/10 flex items-center justify-center mb-3">
                    <Plus className="w-5 h-5 text-primary" />
                  </div>
                  <p className="text-sm font-medium text-foreground">Create a character</p>
                  <p className="text-xs text-muted-foreground mt-1">Build someone with their own story</p>
                </motion.div>
              </Link> :

            <div className="grid gap-3">
                {verifiedActiveCustomChars.map((c) =>
              <CharacterCard key={c.id} character={c}
              onDelete={(id) => setPendingDelete(characters.find((ch) => ch.id === id))}
              onMoveAway={(id) => moveAwayMutation.mutate(id)}
              locationMap={locationMap}
              locationData={{}}
              financialRecord={financialIndex[c.id] || null}
              isFinancialLoading={isFinancialLoading}
              unreadCounts={getUnreadForCharacter(c.id)} />

              )}
                {movedAwayChars.map((c) =>
              <CharacterCard key={c.id} character={c} onMoveAway={() => moveBackMutation.mutate(c.id)} locationMap={locationMap} locationData={{}} financialRecord={financialIndex[c.id] || null} isFinancialLoading={isFinancialLoading} unreadCounts={getUnreadForCharacter(c.id)} />
              )}
                {deceasedChars.map((c) =>
              <Link key={c.id} to={`/profile/${c.id}`} className="flex items-center justify-between gap-3 px-4 py-3 rounded-2xl border border-border bg-card">
                    <span className="text-sm text-foreground truncate">{c.display_name || c.name}</span>
                    <span className="text-[11px] text-muted-foreground text-right flex-shrink-0">
                      Deceased{isDeletionCompleted(c) ?
                  " · record removed" :
                  c.death_deletion_scheduled_at ?
                  ` · deletion due ${new Date(c.death_deletion_scheduled_at).toLocaleString("en-US", { timeZone: "America/New_York", month: "short", day: "numeric", hour: "numeric", minute: "2-digit", hour12: true })} Eastern` :
                  ""}
                    </span>
                  </Link>
              )}
                <Link to="/create">
                  <motion.div whileTap={{ scale: 0.98 }} className="border-2 border-dashed border-border rounded-2xl p-6 flex items-center justify-center cursor-pointer hover:border-primary/30 transition-colors">
                    <Plus className="w-4 h-4 text-muted-foreground mr-2" />
                    <span className="text-sm text-muted-foreground">Add another</span>
                  </motion.div>
                </Link>
                <div className="mt-2">
                  <NPCContactPanel />
                </div>
              </div>
            }
          </div>
        </div>
        }

      <DailyAchievementReminder />

      {/* Lifecycle event popups — session-gated, idempotent */}
      {graduationEvents.length > 0 &&
        <GraduationEventModal
          events={graduationEvents}
          onDismiss={() => setGraduationEvents([])} />

        }
      {pendingReleases.length > 0 && graduationEvents.length === 0 &&
        <IncarcerationReleaseModal
          releases={pendingReleases}
          onDismiss={() => setPendingReleases([])} />

        }

      <TroubleshootingPanelHome
          isOpen={showTroubleshooting}
          onClose={() => setShowTroubleshooting(false)}
          ownerEmail={currentUser?.email} />
      
      {/* Carry on without me: the character continues their own plan alone. They move to the
                       invited place only if they are not already there, through the established
                       updateCharacterLocation writer (which owns every movement restriction). The User's
                       location, page and scene state are never touched. */}
      {invitations &&
        <InviteOutModal
          invitations={invitations}
          onAccept={async (invite) => {
            // Gathering Room invitation: enter through the established entry function,
            // then open the actual Gathering Room — never the Scenes page.
            if (invite.isGatheringRoom) {
              const clearInvite = () => {
                const remaining = invitations.filter((i) => i.characterId !== invite.characterId);
                setInvitations(remaining.length > 0 ? remaining : null);
                if (settings[0]?.id) {
                  base44.entities.UserSettings.update(settings[0].id, {
                    pending_character_invites: remaining
                  }).catch(() => {});
                }
                return remaining;
              };
              try {
                await base44.functions.invoke('admitToGatheringRoom', {
                  gathering_room_id: invite.gatheringRoomId,
                  character_ids: [invite.characterId]
                });
              } catch (err) {
                const data = err?.response?.data || err?.data || {};
                if (data.error === 'already_in_room') {
                  clearInvite();
                  navigate(`/gathering-room/${invite.gatheringRoomId}`);
                  return;
                }
                alert(data.message || data.error || `Could not enter ${invite.locationName}.`);
                return;
              }
              clearInvite();
              navigate(`/gathering-room/${invite.gatheringRoomId}`);
              return;
            }

            base44.functions.invoke('recordCharacterInviteAccepted', {
              characterId: invite.characterId,
              locationId: invite.locationId,
              inviteType: invite.inviteType
            }).catch(() => {});

            const remaining = invitations.filter((i) => i.characterId !== invite.characterId);
            setInvitations(remaining.length > 0 ? remaining : null);

            const charIds = invite.characterIds ? invite.characterIds.join(",") : invite.characterId;
            navigate(`/scene?locationId=${invite.locationId}&characterIds=${charIds}`);
          }}
          onMaybeLater={(inv) => {
            // Character goes anyway — user just isn't joining
            // Maybe later / Decline never authorize Gathering Room entry.
            if (!inv.isGatheringRoom) {
              base44.functions.invoke('recordCharacterInviteDeclined', {
                characterId: inv.characterId,
                locationId: inv.locationId
              }).catch(() => {});
            }
            const remaining = invitations.filter((i) => i.characterId !== inv.characterId);
            setInvitations(remaining.length > 0 ? remaining : null);
          }}
          onCarryOn={async (inv) => {
            if (carryOnBusy) return;
            setCarryOnBusy(true);
            try {
              // Gathering Room invitation: this selection authorizes this one entry.
              // The character becomes a real participant through the existing entry
              // function; the user is not admitted and stays exactly where they are.
              if (inv.isGatheringRoom) {
                // Already inside the room: this selection only resolves the invitation.
                // The character is left exactly as they are — never removed, re-added or
                // reset — so no entry call is made for them.
                if (!inv.characterAlreadyPresent) {
                  try {
                    await base44.functions.invoke('admitToGatheringRoom', {
                      gathering_room_id: inv.gatheringRoomId,
                      character_ids: [inv.characterId],
                      character_only: true
                    });
                  } catch (err) {
                    const data = err?.response?.data || err?.data || {};
                    throw new Error(data.message || data.error || err?.message || 'the entry was not confirmed');
                  }
                }
                const remaining = invitations.filter((i) => i.characterId !== inv.characterId);
                setInvitations(remaining.length > 0 ? remaining : null);
                if (settings[0]?.id) {
                  await base44.entities.UserSettings.update(settings[0].id, {
                    pending_character_invites: remaining
                  }).catch(() => {});
                  queryClient.invalidateQueries({ queryKey: ["userSettings"] });
                }
                queryClient.invalidateQueries({ queryKey: ["gatheringRooms"] });
                queryClient.invalidateQueries({ queryKey: ["myActiveGatheringRoomSession"] });
                // The character's authoritative location changed through the entry
                // function — refresh the roster the same way Travel entry does.
                queryClient.invalidateQueries({ queryKey: ["characters", currentUser?.email] });
                return;
              }

              const char = allCharacters.find((c) => c.id === inv.characterId);
              const alreadyThere = char && (
              char.resolved_current_location_id === inv.locationId ||
              !char.resolved_current_location_id && char.resolved_current_location_name === inv.locationName);

              if (!alreadyThere) {
                const res = await base44.functions.invoke("updateCharacterLocation", {
                  characterId: inv.characterId,
                  locationId: inv.locationId,
                  locationName: inv.locationName,
                  presenceStatus: "visiting",
                  locationType: "visit",
                  sourceReason: "invite_carry_on_without_user"
                });
                const result = res?.data || res;
                if (result?.success === false) {
                  throw new Error(result?.reason || result?.error || "Move was not confirmed");
                }
              }
              // Resolve through the existing invitation lifecycle so it does not reappear.
              const remaining = invitations.filter((i) => i.characterId !== inv.characterId);
              setInvitations(remaining.length > 0 ? remaining : null);
              if (settings[0]?.id) {
                await base44.entities.UserSettings.update(settings[0].id, {
                  pending_character_invites: remaining
                }).catch(() => {});
                queryClient.invalidateQueries({ queryKey: ["userSettings"] });
              }
            } catch (err) {
              alert(`Could not let ${inv.characterName} carry on: ${err?.message || "the move was not confirmed"}.`);
            } finally {
              setCarryOnBusy(false);
            }
          }}
          busy={carryOnBusy}
          onDecline={(inv) => {
            // Character still goes — user declined the invite but the character had their own plan
            // Maybe later / Decline never authorize Gathering Room entry.
            if (!inv.isGatheringRoom) {
              base44.functions.invoke('recordCharacterInviteDeclined', {
                characterId: inv.characterId,
                locationId: inv.locationId
              }).catch(() => {});
            }
            const remaining = invitations.filter((i) => i.characterId !== inv.characterId);
            setInvitations(remaining.length > 0 ? remaining : null);
          }}
          onClose={() => {
            if (settings[0]?.id) {
              base44.entities.UserSettings.update(settings[0].id, {
                pending_character_invites: []
              }).catch(() => {});
            }
            setInvitations(null);
          }} />

        }
      <BottomNav />
    </div>
    </PullToRefresh>);

}