import React, { useState, useEffect } from "react";
import { useUserSettings } from "@/hooks/useUserSettings";
import { base44 } from "@/api/base44Client";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { Link } from "react-router-dom";
import { ArrowLeft, Trash2, RotateCcw, BookOpen, Camera, Heart, BarChart2, User, Briefcase, LogOut, Check, MapPin, Sparkles, Church, DollarSign, Search, GitMerge, Wrench, Globe } from "lucide-react";

const ADMIN_EMAIL = 'murqart@gmail.com';
import { Switch } from "@/components/ui/switch";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Button } from "@/components/ui/button";
import BottomNav from "@/components/BottomNav";
import AdminConsole from "@/components/admin/AdminConsole";
import GatewayHousePanel from "@/components/admin/GatewayHousePanel";
import CharacterAvatar from "@/components/chat/CharacterAvatar";
import DeleteCharacterDialog from "@/components/home/DeleteCharacterDialog";
import UserPhotoUploader from "@/components/user/UserPhotoUploader";
import CommonQuestions from "@/components/settings/CommonQuestions";
import StorageBackup from "@/components/settings/StorageBackup";
import VoiceAudioSettings from "@/components/settings/VoiceAudioSettings";
import VoiceSettings from "@/components/character/VoiceSettings";
import ManageCharacterList from "@/components/settings/ManageCharacterList";
import SettingsTextFields from "@/components/settings/SettingsTextFields";
import DiagnosticReportViewer from "@/components/settings/DiagnosticReportViewer";
import SuggestedDuplicatesModal from "@/components/settings/SuggestedDuplicatesModal";
import GenericLocationFixer from "@/components/settings/GenericLocationFixer";
import SettingsTroubleshootingPanel from "@/components/settings/SettingsTroubleshootingPanel";
import EditCharacterType from "@/components/settings/EditCharacterType";
import NarrativeDiagnosticPanel from "@/components/settings/NarrativeDiagnosticPanel";
import SupportAssistant from "@/components/settings/SupportAssistant.jsx";
import AdminIssueReportViewer from "@/components/settings/AdminIssueReportViewer";
import HomeAnchorsEditor from "@/components/settings/HomeAnchorsEditor";
import RecoverySignalGlossary from "@/components/settings/RecoverySignalGlossary";
import SectionIsolate from "@/components/sections/SectionIsolate";
import TimeZoneField from "@/components/settings/TimeZoneField";
import SleepDebtCleanupPanel from "@/components/settings/SleepDebtCleanupPanel";
import { getCharactersForSettingsList } from "@/lib/characterEditableListResolver";
import { usePageContext } from "@/hooks/usePageContext";

export default function Settings() {
  usePageContext({ page: 'settings' });

  // Opens at the top on every navigation to this page. Mount-only — interaction and
  // content updates while the user stays here never reset the position.
  useEffect(() => { window.scrollTo(0, 0); }, []);

  const queryClient = useQueryClient();
  const [pendingDelete, setPendingDelete] = useState(null);
  const [isDeletingAccount, setIsDeletingAccount] = useState(false);
  const [showDeleteAccountConfirm, setShowDeleteAccountConfirm] = useState(false);
  const [charVoiceForms, setCharVoiceForms] = useState({});
  const [savingCharIds, setSavingCharIds] = useState(new Set());
  const [showDiagnostic, setShowDiagnostic] = useState(false);
  const [showSettingsTroubleshooting, setShowSettingsTroubleshooting] = useState(false);
  const [showSuggestedDupes, setShowSuggestedDupes] = useState(false);
  const [suggestedDupes, setSuggestedDupes] = useState([]);
  const [isDupeScanLoading, setIsDupeScanLoading] = useState(false);
  const [dupeScanError, setDupeScanError] = useState(null);
  const [dupeScanTrace, setDupeScanTrace] = useState(null);

  const { settings: loadedSettings, isLoading: isLoadingSettings, updateSettings } = useUserSettings();
  // UserSettings resolves as null until the cached or fetched record arrives (and a
  // cold cache yields null). This page and its child panels read settings fields
  // directly during that window, so a null value threw while rendering and the
  // error boundary replaced the whole page. Render against an empty object instead —
  // behavior is identical once the real record arrives.
  const settings = loadedSettings || {};

  const { data: user = {} } = useQuery({
    queryKey: ["user"],
    queryFn: () => base44.auth.me(),
  });

  // Fetch regular characters (active_created_character, family_npc, moved_away, etc.) via RLS-filtered query
  const { data: regularCharacters = [] } = useQuery({
    queryKey: ["characters", user?.email],
    queryFn: async () => {
      if (!user?.email) return [];
      return base44.entities.Character.filter({ owner_email: user.email }, "-created_date", 300);
    },
    enabled: !!user?.email,
  });

  // Fetch NPC characters via service-role backend function (bypasses RLS)
  // Includes npc_fictitious, npc_family_member, npc_regular
  const { data: npcCharactersData = [] } = useQuery({
    queryKey: ["npc-characters", user?.id],
    queryFn: async () => {
      if (!user?.id) return [];
      const res = await base44.functions.invoke('fetchNPCsForUser', {});
      // This query key is SHARED with useOwnedCharacters, whose canonical cached value
      // is an object: { npcs, sharedLocationEmployees, sharedLocationVisitors }.
      // Returning an array here made the cached shape depend on which page mounted
      // first — coming from Home left an object in the cache and spreading it threw
      // "not iterable", replacing the entire page. Write the same canonical shape.
      return res?.data || { npcs: [] };
    },
    enabled: !!user?.id,
    staleTime: 2 * 60 * 1000,
    gcTime: 15 * 60 * 1000,
    retry: 3,
    retryDelay: (attempt) => Math.min(1000 * 2 ** attempt, 8000),
    placeholderData: (prev) => prev,
  });

  // The shared cache may hold the canonical object or the legacy array shape.
  // Normalize both before spreading — a truthy non-array is what threw here.
  const npcFictitiousFromBackend = Array.isArray(npcCharactersData)
    ? npcCharactersData
    : (npcCharactersData?.npcs || []);

  // Merge: regular characters + npc_fictitious from backend, deduplicated
  const allCharacters = (() => {
    const seen = new Set();
    return [...regularCharacters, ...npcFictitiousFromBackend].filter(c => {
      if (seen.has(c.id)) return false;
      seen.add(c.id);
      return true;
    });
  })();

  // Use resolver for proper ordering and filtering
  const characters = getCharactersForSettingsList(allCharacters, user?.id, user?.email, user);

  // Manage Characters also receives untyped records — including test characters created
  // before the toggle existed. A missing or unrecognized type never hides an existing
  // character from its "Untyped / Test Characters" section.
  const manageCharacters = [
    ...characters,
    ...allCharacters.filter((c) =>
      !['active_created_character', 'npc_fictitious', 'npc_family_member', 'npc_regular', 'npc_world_service'].includes(c.character_type) &&
      !characters.some((known) => known.id === c.id)
    ),
  ];

  const isAdmin = user?.email === ADMIN_EMAIL;

  const handleDeleteAccount = async () => {
    setIsDeletingAccount(true);
    try {
      await base44.functions.invoke('deleteAccount', {});
      base44.auth.logout();
    } catch (err) {
      setIsDeletingAccount(false);
      setShowDeleteAccountConfirm(false);
      alert('Failed to delete account. Please try again.');
    }
  };

  const mutation = { mutate: updateSettings, isPending: false };

  const deleteMutation = useMutation({
    mutationFn: async ({ id, cause, closeness }) => {
      const activeOthers = characters.filter(c => c.id !== id && c.status !== "deleted");
      const departed = characters.find(c => c.id === id);
      if (departed) {
        await Promise.all(activeOthers.map(c =>
          base44.entities.Character.update(c.id, {
            departed_characters: [
              ...(c.departed_characters || []),
              { name: departed.name, cause, relationship_closeness: closeness }
            ]
          })
        ));
      }
      return base44.entities.Character.delete(id);
    },
    onSuccess: () => {
      setPendingDelete(null);
      queryClient.invalidateQueries({ queryKey: ["characters", user?.email] });
      queryClient.invalidateQueries({ queryKey: ["npc-characters", user?.id] });
    },
  });

  const moveBackMutation = useMutation({
    mutationFn: async (id) => {
      return base44.entities.Character.update(id, { status: "active" });
    },
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ["characters", user?.email] }),
  });

  const movedAwayChars = characters.filter(c => c.status === "moved_away");
  const [isProcessingPayday, setIsProcessingPayday] = useState(false);
  const [paydayResult, setPaydayResult] = useState(null);
  const [isProcessingBills, setIsProcessingBills] = useState(false);
  const [billsResult, setBillsResult] = useState(null);

  const handleForcePayday = () => {
    setIsProcessingPayday(true);
    setPaydayResult(null);
    // processPayroll can take 30-60s — do not await, poll for completion
    base44.functions.invoke('processPayroll', {})
      .then(res => {
        const paid = res.data?.paid ?? res.data?.processed ?? (res.data?.payroll?.length || 0);
        setPaydayResult({ success: true, count: paid });
      })
      .catch(() => setPaydayResult({ success: false }))
      .finally(() => setIsProcessingPayday(false));
  };

  const handleForceBills = () => {
    setIsProcessingBills(true);
    setBillsResult(null);
    // Run housing costs + all recurring expenses (phone, gym, etc.) in parallel
    Promise.all([
      base44.functions.invoke('processHousingCosts', {}),
      base44.functions.invoke('processRecurringExpenses', { catchUp: true }),
    ])
      .then(([housingRes, recurringRes]) => {
        const count =
          (housingRes.data?.processed || 0) +
          (recurringRes.data?.processedCount || 0);
        setBillsResult({ success: true, count });
      })
      .catch(() => setBillsResult({ success: false }))
      .finally(() => setIsProcessingBills(false));
  };

  return (
    <div className="min-h-screen bg-background pt-16 pb-28">
      {pendingDelete && (
        <DeleteCharacterDialog
          character={pendingDelete}
          onConfirm={({ cause, closeness }) => deleteMutation.mutate({ id: pendingDelete.id, cause, closeness })}
          onCancel={() => setPendingDelete(null)}
        />
      )}
      <div className="fixed top-0 left-0 right-0 z-50 bg-background/80 backdrop-blur-xl border-b border-border px-4 py-3 flex items-center gap-3">
        <Link to="/home" className="text-muted-foreground hover:text-foreground"><ArrowLeft className="w-5 h-5" /></Link>
        <h2 className="text-sm font-semibold">Settings</h2>
      </div>
      <div className="max-w-lg mx-auto px-6 py-6 space-y-8 relative z-10">
        <div className="space-y-4">
          <p className="text-xs font-medium text-muted-foreground uppercase tracking-wider">Response Length</p>
          <Select value={settings.response_length || "medium"} onValueChange={v => { if (!isLoadingSettings) mutation.mutate({ response_length: v }); }}>
            <SelectTrigger className="rounded-xl"><SelectValue /></SelectTrigger>
            <SelectContent>
              <SelectItem value="short">Short</SelectItem>
              <SelectItem value="medium">Medium</SelectItem>
              <SelectItem value="long">Long</SelectItem>
            </SelectContent>
          </Select>
        </div>
        <div className="space-y-4">
          <p className="text-xs font-medium text-muted-foreground uppercase tracking-wider">Emotional Intensity</p>
          <Select value={settings.emotional_intensity || "medium"} onValueChange={v => { if (!isLoadingSettings) mutation.mutate({ emotional_intensity: v }); }}>
            <SelectTrigger className="rounded-xl"><SelectValue /></SelectTrigger>
            <SelectContent>
              <SelectItem value="low">Low</SelectItem>
              <SelectItem value="medium">Medium</SelectItem>
              <SelectItem value="high">High</SelectItem>
            </SelectContent>
          </Select>
        </div>
        <div className="flex items-center justify-between">
          <Label className="text-sm text-foreground">Voice Input</Label>
          <Switch
            checked={settings.voice_enabled || false}
            onCheckedChange={v => { if (!isLoadingSettings) mutation.mutate({ voice_enabled: v }); }}
          />
        </div>
        <div className="space-y-4 pt-2 border-t border-border">
          <p className="text-xs font-medium text-muted-foreground uppercase tracking-wider">World & Holidays</p>
          <div className="flex items-center justify-between">
            <div>
              <Label className="text-sm text-foreground">Holiday Observation</Label>
              <p className="text-xs text-muted-foreground mt-0.5">Real U.S. holidays affect schedules, closures, and character behavior</p>
            </div>
            <Switch
              checked={settings.holiday_observation_enabled !== false}
              onCheckedChange={v => {
                if (!isLoadingSettings && settings.id) {
                  mutation.mutate({ holiday_observation_enabled: v });
                }
              }}
            />
          </div>
          <div className="flex items-center justify-between">
            <div>
              <Label className="text-sm text-foreground">Forced Travel</Label>
              <p className="text-xs text-muted-foreground mt-0.5">When enabled, the system aggressively pushes characters into additional movement cycles based on needs and world stimulation. When disabled, characters still travel naturally for schedules, commitments, promises, relationships, work, meetings, invitations, and real-world reasons.</p>
            </div>
            <Switch
              checked={settings.autonomous_travel_enabled !== false}
              onCheckedChange={v => {
                if (!isLoadingSettings && settings.id) {
                  mutation.mutate({ autonomous_travel_enabled: v });
                }
              }}
            />
          </div>
        </div>

        <div className="space-y-4 pt-2 border-t border-border">
          <p className="text-xs font-medium text-muted-foreground uppercase tracking-wider">Response Timing</p>
          <div className="flex items-center justify-between">
            <div>
              <Label className="text-sm text-foreground">Response Lag</Label>
              <p className="text-xs text-muted-foreground mt-0.5">Characters wait a realistic time before replying</p>
            </div>
            <Switch
              checked={settings.response_lag_enabled !== false}
              onCheckedChange={v => { if (!isLoadingSettings) mutation.mutate({ response_lag_enabled: v }); }}
            />
          </div>
          <div className="flex items-center justify-between">
            <div>
              <Label className="text-sm text-foreground">Typing Speed Delay</Label>
              <p className="text-xs text-muted-foreground mt-0.5">Simulate realistic typing before the message appears</p>
            </div>
            <Switch
              checked={settings.typing_speed_enabled !== false}
              onCheckedChange={v => { if (!isLoadingSettings) mutation.mutate({ typing_speed_enabled: v }); }}
            />
          </div>
          {settings.typing_speed_enabled !== false && (
            <div className="space-y-2">
              <div className="flex justify-between items-center">
                <Label className="text-sm text-foreground">Typing Speed</Label>
                <span className="text-xs text-muted-foreground font-medium">{settings.words_per_minute || 41} WPM</span>
              </div>
              <input
                type="range"
                min={15}
                max={120}
                step={1}
                value={settings.words_per_minute || 41}
                onChange={e => { if (!isLoadingSettings) mutation.mutate({ words_per_minute: Number(e.target.value) }); }}
                className="w-full accent-primary"
              />
              <div className="flex justify-between text-[10px] text-muted-foreground">
                <span>15 WPM (slow)</span>
                <span>120 WPM (fast)</span>
              </div>
            </div>
          )}
        </div>
        <SectionIsolate name="TimeZoneField">
          <TimeZoneField user={user} />
        </SectionIsolate>
        <SectionIsolate name="SettingsTextFields">
          <SettingsTextFields
            settings={settings}
            onSave={(data) => mutation.mutate(data)}
            firstCharacterId={characters.find(c => c.character_type === 'active_created_character' && c.status === 'active')?.id || null}
          />
        </SectionIsolate>
        <div className="pt-4 border-t border-border">
          <UserPhotoUploader
            referenceImages={user.reference_image_urls || []}
            generatedAvatars={user.generated_avatar_urls || []}
            selectedAvatar={user.selected_avatar_url || null}
          />
        </div>
        <SectionIsolate name="VoiceAudioSettings">
          <VoiceAudioSettings settings={settings} onUpdate={(field, value) => mutation.mutate({ [field]: value })} isSaving={mutation.isPending} />
        </SectionIsolate>
        <div className="space-y-4 pt-4 border-t border-border">
          <p className="text-xs font-medium text-muted-foreground uppercase tracking-wider">Per-Character Nicknames & Voice</p>
          <p className="text-xs text-muted-foreground">Set a nickname and voice for each character.</p>
          
          {/* Your Profile */}
          <div className="space-y-3 pb-4 border-b border-border">
            <p className="text-xs font-medium text-muted-foreground uppercase tracking-wider">You</p>
            {user && (
              <div className="border border-border rounded-xl p-3 space-y-3">
                <div className="flex items-center gap-3">
                  <div className="w-8 h-8 rounded-full bg-primary/20 flex items-center justify-center flex-shrink-0">
                    <span className="text-xs font-semibold text-primary">{user.full_name?.[0]?.toUpperCase()}</span>
                  </div>
                  <span className="text-sm font-medium text-foreground">{user.full_name}</span>
                </div>
              </div>
            )}
          </div>

          {/* Character Voices (ONLY active_created_character) */}
          {(() => {
            // SOURCE OF TRUTH: Filter STRICTLY to active_created_character + status === "active"
            // No npc_family_member, npc_fictitious, or npc_regular in voice controls
            const activeChars = characters.filter(c =>
              c.character_type === "active_created_character" &&
              c.status === "active" &&
              c.owner_email === user?.email
            ).sort((a, b) => (a.name || '').localeCompare(b.name || ''));
            return activeChars.length > 0 ? (
              <div className="space-y-3 pb-4 border-b border-border">
                <p className="text-xs font-medium text-muted-foreground uppercase tracking-wider">Character Voices ({activeChars.length})</p>
                <div className="space-y-4">
                  {activeChars.map(char => {
                    const charVoiceForm = charVoiceForms[char.id] || {
                      voice_enabled: char.voice_enabled || false,
                      voice_name: char.voice_name || "",
                      voice_style_note: char.voice_style_note || "",
                    };
                    const isSavingChar = savingCharIds.has(char.id);
                    return (
                      <div key={char.id} className="border border-border rounded-xl p-3 space-y-3">
                        <div className="flex items-center gap-3">
                          <CharacterAvatar character={char} size="sm" />
                          <span className="text-sm font-medium text-foreground w-24 shrink-0 truncate">{char.name}</span>
                          <input
                            type="text"
                            placeholder={settings.fictional_world_name || "nickname..."}
                            defaultValue={char.nickname_for_user || ""}
                            onBlur={e => {
                              const val = e.target.value.trim();
                              if (val !== (char.nickname_for_user || "")) {
                                base44.entities.Character.update(char.id, { nickname_for_user: val || null })
                                  .then(() => queryClient.invalidateQueries({ queryKey: ["characters", user?.email] }));
                              }
                            }}
                            className="flex-1 h-9 px-3 rounded-lg bg-secondary border border-border text-foreground text-sm placeholder:text-muted-foreground"
                          />
                        </div>
                        <div className="pl-11">
                          <VoiceSettings 
                            data={charVoiceForm} 
                            onUpdate={(field, value) => setCharVoiceForms(p => ({ ...p, [char.id]: { ...charVoiceForm, [field]: value } }))} 
                            hasApiKey={true}
                            character={char}
                          />
                          {(charVoiceForm.voice_enabled !== char.voice_enabled || charVoiceForm.voice_name !== char.voice_name || charVoiceForm.voice_style_note !== char.voice_style_note) && (
                            <Button 
                              onClick={async () => {
                                setSavingCharIds(p => new Set([...p, char.id]));
                                await base44.entities.Character.update(char.id, {
                                  voice_enabled: charVoiceForm.voice_enabled,
                                  voice_name: charVoiceForm.voice_name,
                                  voice_style_note: charVoiceForm.voice_style_note,
                                });
                                queryClient.invalidateQueries({ queryKey: ["characters", user?.id] });
                                setSavingCharIds(p => { const next = new Set(p); next.delete(char.id); return next; });
                              }} 
                              disabled={isSavingChar} 
                              size="sm"
                              className="w-full mt-2 gap-1 rounded-lg h-8"
                            >
                              {isSavingChar ? "Saving..." : <><Check className="w-3 h-3" /> Save</>}
                            </Button>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            ) : null;
          })()}

          {/* NPC Family (Read-only display only) */}
          {(() => {
            const familyChars = characters.filter(c => c.character_type === "npc_family_member" && c.status === "active" && !c.exclude_from_roster).sort((a, b) => (a.name || '').localeCompare(b.name || ''));
            return familyChars.length > 0 ? (
              <div className="space-y-3 pb-4 border-b border-border">
                <p className="text-xs font-medium text-muted-foreground uppercase tracking-wider">NPC Family ({familyChars.length})</p>
                <div className="space-y-3">
                  {familyChars.map(char => (
                    <div key={char.id} className="border border-border rounded-xl p-3 flex items-center gap-3">
                      <CharacterAvatar character={char} size="sm" />
                      <div className="flex-1 min-w-0">
                        <p className="text-sm font-medium text-foreground truncate">{char.name}</p>
                        <p className="text-xs text-muted-foreground capitalize">{char.status}</p>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            ) : null;
          })()}





          {/* Moved Away & Deleted Characters at bottom */}
          <div className="space-y-4">
            {movedAwayChars.length > 0 && (
              <div className="space-y-4 pt-4 border-t border-border">
                <p className="text-xs font-medium text-muted-foreground uppercase tracking-wider">Characters Away ({movedAwayChars.length})</p>
                <div className="space-y-3">
                  {movedAwayChars.map(char => {
                    const charVoiceForm = charVoiceForms[char.id] || {
                      voice_enabled: char.voice_enabled || false,
                      voice_name: char.voice_name || "",
                      voice_style_note: char.voice_style_note || "",
                    };
                    const isSavingChar = savingCharIds.has(char.id);
                    return (
                      <div key={char.id} className="border border-border rounded-xl p-3 space-y-3">
                        <div className="flex items-center gap-3">
                          <CharacterAvatar character={char} size="sm" />
                          <span className="text-sm font-medium text-foreground w-24 shrink-0 truncate">{char.name}</span>
                          <input
                            type="text"
                            placeholder={settings.fictional_world_name || "nickname..."}
                            defaultValue={char.nickname_for_user || ""}
                            onBlur={e => {
                              const val = e.target.value.trim();
                              if (val !== (char.nickname_for_user || "")) {
                                base44.entities.Character.update(char.id, { nickname_for_user: val || null })
                                  .then(() => queryClient.invalidateQueries({ queryKey: ["characters", user?.email] }));
                              }
                            }}
                            className="flex-1 h-9 px-3 rounded-lg bg-secondary border border-border text-foreground text-sm placeholder:text-muted-foreground"
                          />
                        </div>
                        <div className="pl-11">
                          <VoiceSettings 
                            data={charVoiceForm} 
                            onUpdate={(field, value) => setCharVoiceForms(p => ({ ...p, [char.id]: { ...charVoiceForm, [field]: value } }))} 
                            hasApiKey={true}
                            character={char}
                          />
                          {(charVoiceForm.voice_enabled !== char.voice_enabled || charVoiceForm.voice_name !== char.voice_name || charVoiceForm.voice_style_note !== char.voice_style_note) && (
                            <Button 
                              onClick={async () => {
                                setSavingCharIds(p => new Set([...p, char.id]));
                                await base44.entities.Character.update(char.id, {
                                  voice_enabled: charVoiceForm.voice_enabled,
                                  voice_name: charVoiceForm.voice_name,
                                  voice_style_note: charVoiceForm.voice_style_note,
                                });
                                queryClient.invalidateQueries({ queryKey: ["characters", user?.id] });
                                setSavingCharIds(p => { const next = new Set(p); next.delete(char.id); return next; });
                              }} 
                              disabled={isSavingChar} 
                              size="sm"
                              className="w-full mt-2 gap-1 rounded-lg h-8"
                            >
                              {isSavingChar ? "Saving..." : <><Check className="w-3 h-3" /> Save</>}
                            </Button>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            )}
          </div>
        </div>
        <SectionIsolate name="StorageBackup"><StorageBackup /></SectionIsolate>
        <SectionIsolate name="CommonQuestions"><CommonQuestions /></SectionIsolate>

        {/* Recovery Signal Glossary — explains disguised system error messages */}
        <div className="pt-4 border-t border-border space-y-2">
          <p className="text-xs font-medium text-muted-foreground uppercase tracking-wider">Message Recovery Signals</p>
          <SectionIsolate name="RecoverySignalGlossary"><RecoverySignalGlossary /></SectionIsolate>
        </div>

        {/* Support Assistant — available to all users, scoped to their owner_email */}
        <div className="pt-4 border-t border-border space-y-2">
          <p className="text-xs font-medium text-muted-foreground uppercase tracking-wider">Account Help & Repair</p>
          <SectionIsolate name="SupportAssistant"><SupportAssistant user={user} /></SectionIsolate>
        </div>

        {/* Admin only — Console + Issue Reports */}
        {isAdmin && (
          <div className="pt-4 border-t border-border space-y-4">
            <p className="text-xs font-medium text-muted-foreground uppercase tracking-wider">Admin Console</p>
            <SectionIsolate name="AdminConsole"><AdminConsole /></SectionIsolate>
            <div className="bg-card border border-border rounded-2xl p-4">
              <p className="text-xs font-medium text-muted-foreground uppercase tracking-wider mb-3">Shared Residence</p>
              <SectionIsolate name="GatewayHousePanel"><GatewayHousePanel /></SectionIsolate>
            </div>
            <div className="pt-4 border-t border-border">
              <SectionIsolate name="AdminIssueReportViewer"><AdminIssueReportViewer /></SectionIsolate>
            </div>
          </div>
        )}

        <div className="pt-4 border-t border-border space-y-4">
          <p className="text-xs font-medium text-muted-foreground uppercase tracking-wider">Sleep Debt Cleanup</p>
          <div className="bg-card border border-border rounded-xl p-4">
            <SectionIsolate name="SleepDebtCleanupPanel"><SleepDebtCleanupPanel /></SectionIsolate>
          </div>
        </div>

        <div className="pt-4 border-t border-border">
          <p className="text-xs font-medium text-muted-foreground uppercase tracking-wider mb-4">System & Data</p>

          {/* Troubleshooting panel — Location, Moments, System & Data */}
          <button
            onClick={() => setShowSettingsTroubleshooting(true)}
            className="w-full flex items-center gap-3 p-3 rounded-xl bg-card border border-border hover:border-primary/40 transition-colors text-left mb-3"
          >
            <div className="w-9 h-9 rounded-xl bg-primary/10 flex items-center justify-center flex-shrink-0">
              <Wrench className="w-4 h-4 text-primary" />
            </div>
            <div className="flex-1">
              <p className="text-sm font-medium text-foreground">Troubleshoot — Location, Moments & System</p>
              <p className="text-xs text-muted-foreground">Safe diagnostics for location sync, Moments page, world identity, character records, and more</p>
            </div>
          </button>
          
          <SectionIsolate name="GenericLocationFixer"><GenericLocationFixer /></SectionIsolate>
          
          {/* Suggested duplicates — always fetches fresh Character records before scanning */}
          <button
            disabled={isDupeScanLoading}
            onClick={async () => {
              setDupeScanError(null);
              setDupeScanTrace(null);
              const email = user?.email;
              if (!email) {
                setDupeScanTrace({ email: null, fetchCount: null, liveCount: null, dupeCount: null, status: 'email missing' });
                setDupeScanError('User not loaded yet. Try again in a second.');
                return;
              }
              setDupeScanTrace({ email, fetchCount: null, liveCount: null, dupeCount: null, status: 'fetching…' });
              setIsDupeScanLoading(true);
              try {
                const freshChars = await base44.entities.Character.filter(
                  { owner_email: email },
                  '-created_date',
                  500
                );
                const live = freshChars.filter(c =>
                  c.id &&
                  c.name &&
                  c.status !== 'deleted' &&
                  c.status !== 'soft_deleted' &&
                  c.status !== 'merged'
                );
                const nameMap = new Map();
                live.forEach(c => {
                  const key = c.name.trim().toLowerCase();
                  if (!nameMap.has(key)) nameMap.set(key, []);
                  nameMap.get(key).push(c);
                });
                const dupes = [];
                nameMap.forEach((records, name) => {
                  if (records.length >= 2) dupes.push({ name, records });
                });
                const status = live.length === 0
                  ? 'no live characters'
                  : dupes.length === 0
                    ? 'no duplicate groups'
                    : 'modal opened';
                setDupeScanTrace({ email, fetchCount: freshChars.length, liveCount: live.length, dupeCount: dupes.length, status });
                if (dupes.length === 0) {
                  setDupeScanError('No duplicates found.');
                }
                setSuggestedDupes(dupes);
                setShowSuggestedDupes(true);
              } catch (err) {
                setDupeScanTrace({ email, fetchCount: null, liveCount: null, dupeCount: null, status: `fetch failed: ${err.message}` });
                setDupeScanError(`Scan failed: ${err.message || 'Unknown error'}`);
                setShowSuggestedDupes(true);
              } finally {
                setIsDupeScanLoading(false);
              }
            }}
            className="w-full flex items-center gap-3 p-3 rounded-xl bg-card border border-border hover:border-amber-500/40 transition-colors text-left mb-1 disabled:opacity-60"
          >
            <div className="w-9 h-9 rounded-xl bg-amber-500/10 flex items-center justify-center flex-shrink-0">
              <GitMerge className="w-4 h-4 text-amber-500" />
            </div>
            <div className="flex-1">
              <p className="text-sm font-medium text-foreground">Suggested Duplicates</p>
              <p className="text-xs text-muted-foreground">
                {isDupeScanLoading ? 'Scanning duplicates…' : 'Review and merge duplicate characters'}
              </p>
            </div>
          </button>

          {/* UI diagnostic trace — visible in app, no console needed */}
          {dupeScanTrace && (
            <div className="mb-3 rounded-xl border border-border bg-secondary/40 p-3 space-y-1 text-xs font-mono">
              <p className="text-muted-foreground font-semibold text-[10px] uppercase tracking-wider mb-1">Scan Diagnostic</p>
              <p><span className="text-muted-foreground">Email:</span> <span className={dupeScanTrace.email ? 'text-emerald-400' : 'text-destructive'}>{dupeScanTrace.email || 'not loaded'}</span></p>
              <p><span className="text-muted-foreground">Fetched:</span> <span className="text-foreground">{dupeScanTrace.fetchCount !== null ? `${dupeScanTrace.fetchCount} records` : '—'}</span></p>
              <p><span className="text-muted-foreground">Live:</span> <span className="text-foreground">{dupeScanTrace.liveCount !== null ? `${dupeScanTrace.liveCount} characters` : '—'}</span></p>
              <p><span className="text-muted-foreground">Dupes:</span> <span className="text-foreground">{dupeScanTrace.dupeCount !== null ? `${dupeScanTrace.dupeCount} groups` : '—'}</span></p>
              <p><span className="text-muted-foreground">Status:</span> <span className={dupeScanTrace.status === 'modal opened' ? 'text-emerald-400' : 'text-amber-400'}>{dupeScanTrace.status}</span></p>
            </div>
          )}

          {dupeScanError && (
            <p className="text-xs text-destructive mb-3 px-1">{dupeScanError}</p>
          )}

          {/* Auto-merge — diagnostic scan only, does NOT perform real merge */}
          <div className="w-full flex items-start gap-3 p-3 rounded-xl bg-card border border-amber-500/20 text-left mb-3 opacity-70 cursor-not-allowed select-none">
            <div className="w-9 h-9 rounded-xl bg-amber-500/10 flex items-center justify-center flex-shrink-0 mt-0.5">
              <GitMerge className="w-4 h-4 text-amber-500" />
            </div>
            <div className="flex-1">
              <p className="text-sm font-medium text-foreground">Auto-merge Duplicates</p>
              <p className="text-xs text-amber-400/80 mt-0.5">⚠ Disabled — auto-merge leaves ghost records. Use <strong>Suggested Duplicates → Review &amp; Merge</strong> above to safely merge with full verification.</p>
            </div>
          </div>

          {/* Diagnostic button */}
          <button
            onClick={() => setShowDiagnostic(!showDiagnostic)}
            className="w-full flex items-center gap-3 p-3 rounded-xl bg-card border border-border hover:border-amber-500/40 transition-colors text-left mb-3"
          >
            <div className="w-9 h-9 rounded-xl bg-amber-500/10 flex items-center justify-center flex-shrink-0">
              <Search className="w-4 h-4 text-amber-500" />
            </div>
            <div className="flex-1">
              <p className="text-sm font-medium text-foreground">Run Character Diagnostic</p>
              <p className="text-xs text-muted-foreground">Find duplicates, ghosts, and broken references</p>
            </div>
          </button>

          {showDiagnostic && (
             <div className="mb-6 bg-secondary/30 border border-border rounded-xl p-4">
               <SectionIsolate name="DiagnosticReportViewer"><DiagnosticReportViewer /></SectionIsolate>
             </div>
           )}

          {/* Narrative Diagnostic */}
          <div className="mb-3 bg-card border border-border rounded-xl p-4">
            <SectionIsolate name="NarrativeDiagnosticPanel"><NarrativeDiagnosticPanel /></SectionIsolate>
          </div>

          <div className="mb-3">
            <SectionIsolate name="EditCharacterType"><EditCharacterType characters={characters} currentUser={user} /></SectionIsolate>
          </div>

          <p className="text-xs font-medium text-muted-foreground uppercase tracking-wider mb-3 mt-6">Home Anchor Characters</p>
          <div className="mb-4 bg-card border border-border rounded-2xl p-4">
            <SectionIsolate name="HomeAnchorsEditor">
              <HomeAnchorsEditor
                userSettings={settings}
                activeCharacters={characters.filter(c => c.character_type === 'active_created_character')}
              />
            </SectionIsolate>
          </div>

          <p className="text-xs font-medium text-muted-foreground uppercase tracking-wider mb-3 mt-6">Manage Characters</p>
          <div className="mb-4 bg-card border border-border rounded-2xl p-4">
            <SectionIsolate name="ManageCharacterList"><ManageCharacterList characters={manageCharacters} currentUser={user} /></SectionIsolate>
          </div>
          <Link to="/finance" className="mb-6 block">
            <button className="w-full flex items-center gap-3 p-3 rounded-xl bg-card border border-green-500/30 hover:border-green-500/60 transition-colors text-left">
              <div className="w-9 h-9 rounded-xl bg-green-500/10 flex items-center justify-center flex-shrink-0">
                <DollarSign className="w-4 h-4 text-green-500" />
              </div>
              <div className="flex-1">
                <p className="text-sm font-medium text-foreground">View Finance &amp; Accounts</p>
                <p className="text-xs text-muted-foreground">Balances, income, expenses, and manual account controls</p>
              </div>
            </button>
          </Link>

           <button
            onClick={handleForcePayday}
            disabled={isProcessingPayday}
            className="w-full flex items-center gap-3 p-3 rounded-xl bg-card border border-border hover:border-primary/40 transition-colors text-left mb-2 disabled:opacity-50"
          >
            <div className="w-9 h-9 rounded-xl bg-green-500/10 flex items-center justify-center flex-shrink-0">
              <DollarSign className="w-4 h-4 text-green-500" />
            </div>
            <div className="flex-1">
              <p className="text-sm font-medium text-foreground">Force a Payday</p>
              <p className="text-xs text-muted-foreground">
                {isProcessingPayday ? "Processing payroll..." : paydayResult?.success ? `Done — ${paydayResult.count} character(s) paid` : paydayResult?.success === false ? "Payroll failed. Try again." : "Manually trigger payroll for all working characters"}
              </p>
            </div>
          </button>
          <button
            onClick={handleForceBills}
            disabled={isProcessingBills}
            className="w-full flex items-center gap-3 p-3 rounded-xl bg-card border border-border hover:border-destructive/40 transition-colors text-left mb-2 disabled:opacity-50"
          >
            <div className="w-9 h-9 rounded-xl bg-destructive/10 flex items-center justify-center flex-shrink-0">
              <DollarSign className="w-4 h-4 text-destructive" />
            </div>
            <div className="flex-1">
              <p className="text-sm font-medium text-foreground">Force Pay Bills</p>
              <p className="text-xs text-muted-foreground">
                {isProcessingBills ? "Processing bills..." : billsResult?.success ? `Done — ${billsResult.count} character(s) billed` : billsResult?.success === false ? "Billing failed. Try again." : "Deduct rent & utilities from all characters now"}
              </p>
            </div>
          </button>
          <Link to="/edit-character-story">
            <button className="w-full flex items-center gap-3 p-3 rounded-xl bg-card border border-border hover:border-primary/40 transition-colors text-left">
              <div className="w-9 h-9 rounded-xl bg-primary/10 flex items-center justify-center flex-shrink-0">
                <BookOpen className="w-4 h-4 text-primary" />
              </div>
              <div className="flex-1">
                <p className="text-sm font-medium text-foreground">Edit Character Stories</p>
                <p className="text-xs text-muted-foreground">Update backstory, situation, family history & more</p>
              </div>
            </button>
          </Link>
          <Link to="/edit-character-photos">
            <button className="w-full flex items-center gap-3 p-3 rounded-xl bg-card border border-border hover:border-primary/40 transition-colors text-left">
              <div className="w-9 h-9 rounded-xl bg-primary/10 flex items-center justify-center flex-shrink-0">
                <Camera className="w-4 h-4 text-primary" />
              </div>
              <div className="flex-1">
                <p className="text-sm font-medium text-foreground">Edit Character Photos</p>
                <p className="text-xs text-muted-foreground">Update avatar and reference photos</p>
              </div>
            </button>
          </Link>
          <Link to="/edit-character-emotions">
            <button className="w-full flex items-center gap-3 p-3 rounded-xl bg-card border border-border hover:border-primary/40 transition-colors text-left">
              <div className="w-9 h-9 rounded-xl bg-primary/10 flex items-center justify-center flex-shrink-0">
                <Heart className="w-4 h-4 text-primary" />
              </div>
              <div className="flex-1">
                <p className="text-sm font-medium text-foreground">Edit Character Emotions</p>
                <p className="text-xs text-muted-foreground">Triggers, emotional state, baggage, reactions & what they've been through</p>
              </div>
            </button>
          </Link>
          <Link to="/edit-character-relationships">
            <button className="w-full flex items-center gap-3 p-3 rounded-xl bg-card border border-border hover:border-primary/40 transition-colors text-left">
              <div className="w-9 h-9 rounded-xl bg-primary/10 flex items-center justify-center flex-shrink-0">
                <BarChart2 className="w-4 h-4 text-primary" />
              </div>
              <div className="flex-1">
                <p className="text-sm font-medium text-foreground">Edit Relationship Levels</p>
                <p className="text-xs text-muted-foreground">Respect, friendship, romantic, social pull & chosen family</p>
              </div>
            </button>
          </Link>
          <Link to="/locations" className="mt-2 block">
            <button className="w-full flex items-center gap-3 p-3 rounded-xl bg-card border border-border hover:border-primary/40 transition-colors text-left">
              <div className="w-9 h-9 rounded-xl bg-primary/10 flex items-center justify-center flex-shrink-0">
                <MapPin className="w-4 h-4 text-primary" />
              </div>
              <div className="flex-1">
                <p className="text-sm font-medium text-foreground">Location References</p>
                <p className="text-xs text-muted-foreground">Upload reference images for consistent visual environments</p>
              </div>
            </button>
          </Link>
          <Link to="/edit-character-traits" className="mt-2 block">
            <button className="w-full flex items-center gap-3 p-3 rounded-xl bg-card border border-border hover:border-primary/40 transition-colors text-left">
              <div className="w-9 h-9 rounded-xl bg-primary/10 flex items-center justify-center flex-shrink-0">
                <Sparkles className="w-4 h-4 text-primary" />
              </div>
              <div className="flex-1">
                <p className="text-sm font-medium text-foreground">Edit Character Traits & Quirks</p>
                <p className="text-xs text-muted-foreground">Photogenic, dry humor, night owl, flirty & more</p>
              </div>
            </button>
          </Link>
          <Link to="/edit-character-religion" className="mt-2 block">
            <button className="w-full flex items-center gap-3 p-3 rounded-xl bg-card border border-border hover:border-primary/40 transition-colors text-left">
              <div className="w-9 h-9 rounded-xl bg-primary/10 flex items-center justify-center flex-shrink-0">
                <Church className="w-4 h-4 text-primary" />
              </div>
              <div className="flex-1">
                <p className="text-sm font-medium text-foreground">Edit Religion</p>
                <p className="text-xs text-muted-foreground">Religion, belief system & devoutness level</p>
              </div>
            </button>
          </Link>
          <Link to="/edit-character-needs" className="mt-2 block">
            <button className="w-full flex items-center gap-3 p-3 rounded-xl bg-card border border-border hover:border-primary/40 transition-colors text-left">
              <div className="w-9 h-9 rounded-xl bg-primary/10 flex items-center justify-center flex-shrink-0">
                <BarChart2 className="w-4 h-4 text-primary" />
              </div>
              <div className="flex-1">
                <p className="text-sm font-medium text-foreground">Edit Character Needs</p>
                <p className="text-xs text-muted-foreground">Hunger, energy, health, mental, social & more</p>
              </div>
            </button>
          </Link>
          <Link to="/edit-character-profile" className="mt-2 block">
            <button className="w-full flex items-center gap-3 p-3 rounded-xl bg-card border border-border hover:border-primary/40 transition-colors text-left">
              <div className="w-9 h-9 rounded-xl bg-primary/10 flex items-center justify-center flex-shrink-0">
                <Briefcase className="w-4 h-4 text-primary" />
              </div>
              <div className="flex-1">
                <p className="text-sm font-medium text-foreground">Edit Occupation, Education & Voice</p>
                <p className="text-xs text-muted-foreground">Job, education and voice settings. Relationships are managed in Edit Relationship Levels</p>
              </div>
            </button>
          </Link>
          <Link to="/edit-character-public-relations" className="mt-2 block">
            <button className="w-full flex items-center gap-3 p-3 rounded-xl bg-card border border-border hover:border-primary/40 transition-colors text-left">
              <div className="w-9 h-9 rounded-xl bg-primary/10 flex items-center justify-center flex-shrink-0">
                <Globe className="w-4 h-4 text-primary" />
              </div>
              <div className="flex-1">
                <p className="text-sm font-medium text-foreground">Edit Character Public Relations</p>
                <p className="text-xs text-muted-foreground">Lock or track recognition, attention, respect, notoriety & public image</p>
              </div>
            </button>
          </Link>
        </div>

        <div className="pt-4 pb-2 space-y-3">
          <button
            onClick={() => base44.auth.logout()}
            className="w-full flex items-center justify-center gap-2 py-3 rounded-xl border border-destructive/40 text-destructive text-sm font-medium hover:bg-destructive/10 transition-colors"
          >
            Log out
          </button>

          {!isAdmin && !showDeleteAccountConfirm && (
            <button
              onClick={() => setShowDeleteAccountConfirm(true)}
              className="w-full flex items-center justify-center gap-2 py-3 rounded-xl text-muted-foreground text-sm hover:text-destructive transition-colors"
            >
              Delete Account
            </button>
          )}

          {!isAdmin && showDeleteAccountConfirm && (
            <div className="rounded-xl border border-destructive/40 bg-destructive/5 p-4 space-y-3">
              <p className="text-sm font-medium text-foreground text-center">Delete your account?</p>
              <div className="text-xs text-muted-foreground space-y-1.5">
                <p className="font-medium text-foreground">This permanently removes:</p>
                <ul className="list-disc pl-4 space-y-0.5">
                  <li>Every character you created and their profiles</li>
                  <li>All conversations and messages</li>
                  <li>All memories, achievements and challenges</li>
                  <li>Your locations, settings and pending messages</li>
                  <li>Your financial records and balances</li>
                </ul>
                <p className="pt-1">
                  Retained: records belonging to other accounts are untouched. Characters other
                  people own, shared locations and their own conversations stay exactly as they are.
                </p>
                <p className="text-destructive pt-1">This cannot be undone.</p>
              </div>
              <div className="flex gap-2">
                <button
                  onClick={() => setShowDeleteAccountConfirm(false)}
                  className="flex-1 py-2 rounded-xl border border-border text-sm text-muted-foreground hover:text-foreground transition-colors"
                >
                  Cancel
                </button>
                <button
                  onClick={handleDeleteAccount}
                  disabled={isDeletingAccount}
                  className="flex-1 py-2 rounded-xl bg-destructive text-destructive-foreground text-sm font-medium hover:bg-destructive/90 transition-colors disabled:opacity-60"
                >
                  {isDeletingAccount ? "Deleting..." : "Yes, delete"}
                </button>
              </div>
            </div>
          )}
        </div>
      </div>

      <BottomNav />

      <SettingsTroubleshootingPanel
        isOpen={showSettingsTroubleshooting}
        onClose={() => setShowSettingsTroubleshooting(false)}
        user={user}
      />
      <SuggestedDuplicatesModal 
        isOpen={showSuggestedDupes} 
        onClose={() => setShowSuggestedDupes(false)}
        duplicates={suggestedDupes}
        ownerEmail={user?.email}
        onMergeComplete={() => {
          queryClient.invalidateQueries({ queryKey: ['characters', user?.email] });
          setShowSuggestedDupes(false);
        }}
      />
    </div>
  );
}