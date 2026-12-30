import { ThemeProvider } from "next-themes"
import NativeShell from "@/components/native/NativeShell"
import { Toaster } from "@/components/ui/toaster"
import { QueryClientProvider } from '@tanstack/react-query'
import { queryClientInstance } from '@/lib/query-client'
import { BrowserRouter as Router, Route, Routes, useLocation, useParams, useSearchParams, Navigate } from 'react-router-dom';

import { lazy, Suspense, useEffect, useState } from 'react';
import PageNotFound from './lib/PageNotFound';
import { AuthProvider, useAuth } from '@/lib/AuthContext';
import { ActiveCharacterProvider } from '@/lib/ActiveCharacterContext';
import PlayAsCharacterBanner from '@/components/chat/PlayAsCharacterBanner';
import UserNotRegisteredError from '@/components/UserNotRegisteredError';
import { useRoutePreservation } from '@/lib/useRoutePreservation';
import { useForegroundSessionTracking } from '@/hooks/useForegroundSessionTracking';

import Onboarding from './pages/Onboarding';
import CommunityEventsDemo from './pages/CommunityEventsDemo';
import OnboardingGuard from './components/OnboardingGuard';
import Home from './pages/Home';
import Text from './pages/Text';
import HolidayPopup from '@/components/holidays/HolidayPopup';
import GroupChat from './pages/GroupChat';
import Groups from './pages/Groups';
import CreateCharacter from './pages/CreateCharacter.jsx';

import CharacterProfile from './pages/CharacterProfile';
import DiagnosticChecklist from './pages/DiagnosticChecklist';
import AdminVerification from './pages/AdminVerification';
import VickDiagnosticProof from './pages/VickDiagnosticProof';
import EditDefaultCharacter from './pages/EditDefaultCharacter';
import EditCharacterStory from './pages/EditCharacterStory';
import EditCharacterPhotos from './pages/EditCharacterPhotos';
import EditCharacterEmotions from './pages/EditCharacterEmotions';
import EditCharacterRelationships from './pages/EditCharacterRelationships';
import EditCharacterProfile from './pages/EditCharacterProfile';
import EditCharacterNeeds from './pages/EditCharacterNeeds';
import MyProfile from './pages/MyProfile';
import Travel from './pages/Travel';
import GatheringRoom from './pages/GatheringRoom';

import Moments from './pages/Moments';
import MemoryReelCreator from './pages/MemoryReelCreator';
import MediaGallery from './pages/MediaGallery';
import Locations from './pages/Locations';
import TheWeekly from './pages/TheWeekly';
import Television from './pages/Television';
import Music from './pages/Music';
import NovelReader from './pages/NovelReader';
import DesignStudio from './pages/DesignStudio';
import SettingsErrorBoundary from '@/components/SettingsErrorBoundary';
import SettingsProfile from './pages/settings/SettingsProfile';
import SettingsCharacters from './pages/settings/SettingsCharacters';
import SettingsVoice from './pages/settings/SettingsVoice';
import SettingsChat from './pages/settings/SettingsChat';
import SettingsWorld from './pages/settings/SettingsWorld';
import SettingsFinance from './pages/settings/SettingsFinance';
import SettingsStorage from './pages/settings/SettingsStorage';
import SettingsHelp from './pages/settings/SettingsHelp';
import SettingsSystem from './pages/settings/SettingsSystem';


import Finance from './pages/Finance';
import EditCharacterTraits from './pages/EditCharacterTraits';
import ImageGenerationDiagnostics from './pages/ImageGenerationDiagnostics';
import SchoolContaminationProof from './pages/SchoolContaminationProof';
import MultiCharacterProof from './pages/MultiCharacterProof';
import EditCharacterReligion from './pages/EditCharacterReligion';
import EditCharacterPublicRelations from './pages/EditCharacterPublicRelations';
import AchievementUnlockModal from './components/achievements/AchievementUnlockModal';
import AvatarMilestonePrompt from './components/character/AvatarMilestonePrompt';
import FirstCharacterOnboardingModal from './components/character/FirstCharacterOnboardingModal';
import StoryEventReadyWatcher from './components/moments/StoryEventReadyWatcher';
import AvatarHydrationProvider from '@/components/common/AvatarHydrationProvider';
import { LocationEditProvider } from '@/components/location/LocationEditConflictManager';
import { ForegroundPriorityProvider } from '@/lib/ForegroundPriorityContext';
import { RadioPlayerProvider } from '@/lib/RadioPlayerContext';
import { base44 } from '@/api/base44Client';

// The heaviest pages load on demand, so the first screen does not carry their code.
// Route paths and component contracts are unchanged.
const Chat = lazy(() => import('./pages/Chat'));
const Settings = lazy(() => import('./pages/Settings'));
const Scene = lazy(() => import('./pages/Scene'));

const RouteFallback = () => (
  <div className="fixed inset-0 flex items-center justify-center bg-background">
    <div className="w-8 h-8 border-4 border-primary/20 border-t-primary rounded-full animate-spin"></div>
  </div>
);

/**
 * ChatChannelMount
 *
 * Mounts the Chat shell in direct mode for /chat/:characterId.
 * If the legacy ?type=phone param is present, redirects to /text/:characterId
 * so old bookmarks/links still work without keeping the param as primary identity.
 */
function ChatChannelMount() {
  const { characterId } = useParams();
  const [searchParams] = useSearchParams();
  // Backward-compatible redirect: ?type=phone → /text/:characterId
  if (searchParams.get('type') === 'phone') {
    return <Navigate to={`/text/${characterId}`} replace />;
  }
  return <Chat key={`${characterId}:direct`} />;
}

/**
 * TextChannelMount
 *
 * Mounts the Chat shell in phone/text mode for /text/:characterId.
 * key={characterId:phone} guarantees a separate React instance from /chat/:characterId.
 * Passes chatTypeOverride="phone" so Chat reads it without needing ?type=phone in the URL.
 */
function TextChannelMount() {
  const { characterId } = useParams();
  return <Text key={`${characterId}:phone`} chatTypeOverride="phone" />;
}

/**
 * SceneRouteMount
 *
 * A scene transition navigates to /scene carrying the new scene's own identity — its
 * location, its cast, and whether the user is present or watching. Keying the page by
 * that identity starts the destination scene as a scene of its own (its location,
 * participants and transcript) instead of leaving the completed scene's state on screen.
 */
function SceneRouteMount() {
  const [searchParams] = useSearchParams();
  const identity = [
    searchParams.get("locationId") || "",
    searchParams.get("characterIds") || "",
    searchParams.get("observe") || "",
    searchParams.get("unitId") || "",
    searchParams.get("started") || "",
  ].join(":");
  return <Scene key={identity} />;
}

const AuthenticatedApp = ({ holidaysEnabled }) => {
  const { isLoadingAuth, isLoadingPublicSettings, authError, navigateToLogin } = useAuth();

  // Preserve current route across orientation changes and remounts (read-only — no navigate)
  useRoutePreservation();

  // Track foreground session state for background function gating
  useForegroundSessionTracking();

  // PRIORITY ARCHITECTURE: ensureUserVGCTowers removed from App startup.
  // Infrastructure maintenance does not belong in the startup sequence.
  // VGC Towers existence is verified lazily when a location requiring them is first needed.
  // Correct priority class: Priority 6 — Scheduled maintenance (server-side automation).

  if (isLoadingPublicSettings || isLoadingAuth) {
    return (
      <div className="fixed inset-0 flex items-center justify-center bg-background">
        <div className="w-8 h-8 border-4 border-primary/20 border-t-primary rounded-full animate-spin"></div>
      </div>
    );
  }

  if (authError) {
    if (authError.type === 'user_not_registered') {
      return <UserNotRegisteredError />;
    } else if (authError.type === 'auth_required') {
      navigateToLogin();
      return null;
    }
  }

  return (
    <NativeShell>
    <Suspense fallback={<RouteFallback />}>
    <Routes>
      <Route path="/" element={<Onboarding />} />
      <Route path="/home" element={<OnboardingGuard><Home /></OnboardingGuard>} />
      <Route path="/onboarding" element={<Onboarding />} />
      <Route path="/community-events-demo" element={<CommunityEventsDemo />} />
      <Route path="/chat/:characterId" element={<ChatChannelMount />} />
      <Route path="/text/:characterId" element={<TextChannelMount />} />
      <Route path="/groups" element={<Groups />} />
      <Route path="/group-chat" element={<GroupChat />} />
      <Route path="/create" element={<CreateCharacter />} />
      <Route path="/settings" element={<SettingsErrorBoundary pageTitle="Settings"><Settings /></SettingsErrorBoundary>} />
      <Route path="/settings/profile" element={<SettingsErrorBoundary pageTitle="Profile & Avatar"><SettingsProfile /></SettingsErrorBoundary>} />
      <Route path="/settings/characters" element={<SettingsErrorBoundary pageTitle="Characters"><SettingsCharacters /></SettingsErrorBoundary>} />
      <Route path="/settings/voice" element={<SettingsErrorBoundary pageTitle="Voice & Audio"><SettingsVoice /></SettingsErrorBoundary>} />
      <Route path="/settings/chat" element={<SettingsErrorBoundary pageTitle="Chat & Responses"><SettingsChat /></SettingsErrorBoundary>} />
      <Route path="/settings/world" element={<SettingsErrorBoundary pageTitle="World & Time"><SettingsWorld /></SettingsErrorBoundary>} />
      <Route path="/settings/finance" element={<SettingsErrorBoundary pageTitle="Finance & Accounts"><SettingsFinance /></SettingsErrorBoundary>} />
      <Route path="/settings/storage" element={<SettingsErrorBoundary pageTitle="Storage & Backup"><SettingsStorage /></SettingsErrorBoundary>} />
      <Route path="/settings/help" element={<SettingsErrorBoundary pageTitle="Help & Repair"><SettingsHelp /></SettingsErrorBoundary>} />
      <Route path="/settings/system" element={<SettingsErrorBoundary pageTitle="System Tools"><SettingsSystem /></SettingsErrorBoundary>} />
      <Route path="/profile/:characterId" element={<CharacterProfile />} />
      <Route path="/edit-default" element={<EditDefaultCharacter />} />
      <Route path="/edit-character-story" element={<SettingsErrorBoundary pageTitle="Edit Character Stories"><EditCharacterStory /></SettingsErrorBoundary>} />
      <Route path="/edit-character-photos" element={<SettingsErrorBoundary pageTitle="Edit Character Photos"><EditCharacterPhotos /></SettingsErrorBoundary>} />
      <Route path="/edit-character-emotions" element={<SettingsErrorBoundary pageTitle="Edit Character Emotions"><EditCharacterEmotions /></SettingsErrorBoundary>} />
      <Route path="/moments" element={<Moments />} />
      <Route path="/memory-reel" element={<MemoryReelCreator />} />
      <Route path="/media-gallery" element={<MediaGallery />} />
      <Route path="/locations" element={<SettingsErrorBoundary pageTitle="Location References"><Locations /></SettingsErrorBoundary>} />
      <Route path="/the-weekly" element={<TheWeekly />} />
      <Route path="/television" element={<Television />} />
      <Route path="/music" element={<Music />} />
      <Route path="/design-studio" element={<DesignStudio />} />
      <Route path="/novel/:novelId" element={<NovelReader />} />


      <Route path="/edit-character-relationships" element={<SettingsErrorBoundary pageTitle="Edit Relationship Levels"><EditCharacterRelationships /></SettingsErrorBoundary>} />
      <Route path="/edit-character-traits" element={<SettingsErrorBoundary pageTitle="Edit Traits & Quirks"><EditCharacterTraits /></SettingsErrorBoundary>} />
      <Route path="/edit-character-religion" element={<SettingsErrorBoundary pageTitle="Edit Religion"><EditCharacterReligion /></SettingsErrorBoundary>} />
      <Route path="/edit-character-public-relations" element={<SettingsErrorBoundary pageTitle="Edit Public Relations"><EditCharacterPublicRelations /></SettingsErrorBoundary>} />
      <Route path="/edit-character-profile" element={<SettingsErrorBoundary pageTitle="Edit Occupation & Education"><EditCharacterProfile /></SettingsErrorBoundary>} />
      <Route path="/edit-character-needs" element={<SettingsErrorBoundary pageTitle="Edit Character Needs"><EditCharacterNeeds /></SettingsErrorBoundary>} />
      <Route path="/my-profile" element={<MyProfile />} />
      <Route path="/finance" element={<SettingsErrorBoundary pageTitle="Finance & Accounts"><Finance /></SettingsErrorBoundary>} />
      <Route path="/diagnostic" element={<DiagnosticChecklist />} />
      <Route path="/admin-verification" element={<AdminVerification />} />
      <Route path="/vick-diagnostic-proof" element={<VickDiagnosticProof />} />
      <Route path="/travel" element={<Travel />} />
      <Route path="/gathering-room/:roomId" element={<GatheringRoom />} />
      <Route path="/scene" element={<SceneRouteMount />} />
      <Route path="/image-diagnostics" element={<ImageGenerationDiagnostics />} />
      <Route path="/school-contamination-proof" element={<SchoolContaminationProof />} />
      <Route path="/multi-character-proof" element={<MultiCharacterProof />} />
      <Route path="*" element={<PageNotFound />} />
    </Routes>
    </Suspense>
    </NativeShell>
  );
};

function App() {
  const [holidaysEnabled, setHolidaysEnabled] = useState(false);

  // Check if holidays are enabled — session-gated to prevent 429 on every mount
  useEffect(() => {
    const sessionKey = 'holiday_setting_checked';
    if (sessionStorage.getItem(sessionKey)) return;

    const checkHolidaysSetting = async () => {
      try {
        const me = await base44.auth.me().catch(() => null);
        if (!me?.email) return;
        const settingsList = await base44.entities.UserSettings.filter({ owner_email: me.email });
        if (settingsList[0]) {
          setHolidaysEnabled(settingsList[0].holiday_observation_enabled !== false);
        }
        sessionStorage.setItem(sessionKey, '1');
      } catch (error) {
        const is429 = error?.message?.includes('429') || error?.status === 429;
        if (!is429) console.warn('Failed to check holiday setting:', error?.message);
        // Don't set session key on failure — allow retry next navigation
      }
    };
    checkHolidaysSetting();
  }, []);

  // Every account must actually end up with its Servicio hybrid and its VGC Recovery Yard.
  // The signup workflow does this at account creation; this call is the guarantee that it is
  // FINISHED for the account that is signed in, even if that trigger never fired. It is
  // idempotent and creates nothing when the account already has its Servicio. A call that
  // does not come back complete is retried on the next load instead of being accepted.
  useEffect(() => {
    let cancelled = false;

    const ensureServicio = async () => {
      const me = await base44.auth.me().catch(() => null);
      if (!me?.email) return;

      // Scoped to the account whose provisioning was actually verified: a completed check for
      // one account never suppresses the check for another in the same browser session.
      const key = `servicio_provisioning:${me.id || me.email}`;
      if (sessionStorage.getItem(key) === 'complete') return;

      // A pending or failed attempt is never treated as done. It is retried within this same
      // session, and the account stays marked incomplete until provisioning actually finishes.
      for (let attempt = 0; attempt < 3 && !cancelled; attempt += 1) {
        const res = await base44.functions.invoke('ensureVickServicio', {}).catch(() => null);
        if (res?.data?.provisioned === true) {
          sessionStorage.setItem(key, 'complete');
          // Account initialization: once the account exists with its provisioning, the
          // Dashboard fields are populated from the authoritative settings rather than
          // waiting for the account holder to open and save Settings.
          base44.functions.invoke('syncUserAccountFields', {}).catch(() => {});
          return;
        }
        sessionStorage.setItem(key, 'incomplete');
        await new Promise((resolve) => setTimeout(resolve, 8000));
      }
    };

    ensureServicio();
    return () => { cancelled = true; };
  }, []);



  return (
    <ThemeProvider attribute="class" defaultTheme="system" enableSystem disableTransitionOnChange>
    <AuthProvider>
        <ActiveCharacterProvider>
          <LocationEditProvider>
            <QueryClientProvider client={queryClientInstance}>
              <Router>
                <ForegroundPriorityProvider>
                <RadioPlayerProvider>
                <PlayAsCharacterBanner />
                <AvatarMilestonePrompt />
                <FirstCharacterOnboardingModal />
                <StoryEventReadyWatcher />
                <AvatarHydrationProvider>
                  <AuthenticatedApp holidaysEnabled={holidaysEnabled} />
                </AvatarHydrationProvider>
                </RadioPlayerProvider>
                </ForegroundPriorityProvider>
              </Router>
            <HolidayPopup isEnabled={holidaysEnabled} />
            <AchievementUnlockModal />
            <Toaster />
            </QueryClientProvider>
          </LocationEditProvider>
        </ActiveCharacterProvider>
    </AuthProvider>
    </ThemeProvider>
  )
}

export default App