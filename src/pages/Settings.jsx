import React, { useEffect, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Link } from "react-router-dom";
import { base44 } from "@/api/base44Client";
import {
  ChevronRight, Users, Volume2, MessageSquare, Globe, DollarSign, MapPin,
  HardDrive, LifeBuoy, Wrench,
} from "lucide-react";
import { useUserSettings } from "@/hooks/useUserSettings";
import { usePageContext } from "@/hooks/usePageContext";
import { loadAccountTimeZone, TIME_ZONE_OPTIONS } from "@/lib/timeZoneSettings";
import SettingsHeader from "@/components/settings/ui/SettingsHeader";
import SettingsScreen from "@/components/settings/ui/SettingsScreen";
import SettingsGroup from "@/components/settings/ui/SettingsGroup";
import SettingsNavRow from "@/components/settings/ui/SettingsNavRow";
import SettingsSectionLabel from "@/components/settings/ui/SettingsSectionLabel";

const ADMIN_EMAIL = 'murqart@gmail.com';

/**
 * Settings — the navigation hub.
 *
 * Each category opens its own subpage and returns here. The account actions stay at the
 * bottom: Log Out on its own, and — for a regular account — Delete Account directly beneath
 * it, with the same warnings and confirmation the deletion has always required.
 */
export default function Settings() {
  usePageContext({ page: 'settings' });

  useEffect(() => { window.scrollTo(0, 0); }, []);

  const { settings: loadedSettings } = useUserSettings();
  const settings = loadedSettings || {};

  const [showDeleteAccountConfirm, setShowDeleteAccountConfirm] = useState(false);
  const [isDeletingAccount, setIsDeletingAccount] = useState(false);
  const [zoneLabel, setZoneLabel] = useState("Eastern Time");

  const { data: user = {} } = useQuery({
    queryKey: ["user"],
    queryFn: () => base44.auth.me(),
  });

  const isAdmin = user?.email === ADMIN_EMAIL;

  // The World & Time row shows the account's own configured application time.
  useEffect(() => {
    if (!user?.email) return;
    let cancelled = false;
    loadAccountTimeZone(user.email)
      .then((zone) => {
        if (cancelled) return;
        const option = TIME_ZONE_OPTIONS.find(o => o.value === zone);
        setZoneLabel(option?.label || zone);
      })
      .catch(() => {});
    return () => { cancelled = true; };
  }, [user?.email]);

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

  const displayName = settings.fictional_world_name || user?.full_name || "You";
  // The account's avatar is its first generated avatar, exactly as the profile, Home card and
  // Scenes resolve it. selected_avatar_url is a stale legacy field and is never the authority.
  const avatarUrl = user?.generated_avatar_urls?.[0] || user?.avatar_url || null;

  return (
    <>
      <SettingsHeader title="Settings" subtitle="Your world, your account" backTo="/home" backLabel="Back to Home" />
      <SettingsScreen>
        {/* Personal profile */}
        <Link to="/settings/profile" className="block">
          <div className="rounded-2xl bg-card border border-border p-4 flex items-center gap-3.5 hover:border-primary/40 transition-colors">
            {avatarUrl ? (
              <img src={avatarUrl} alt={displayName} className="w-14 h-14 rounded-full object-cover ring-2 ring-primary/30 flex-shrink-0" />
            ) : (
              <div className="w-14 h-14 rounded-full bg-primary/15 ring-2 ring-primary/25 flex items-center justify-center flex-shrink-0">
                <span className="text-lg font-semibold text-primary">{(displayName?.[0] || "?").toUpperCase()}</span>
              </div>
            )}
            <div className="flex-1 min-w-0">
              <p className="text-base font-semibold text-foreground truncate">{displayName}</p>
              <p className="text-xs text-muted-foreground">Profile &amp; Avatar</p>
            </div>
            <ChevronRight className="w-4 h-4 text-muted-foreground/60 flex-shrink-0" />
          </div>
        </Link>

        {/* Quick access */}
        <div className="grid grid-cols-2 gap-3">
          <Link to="/settings/characters" className="rounded-2xl border border-primary/20 bg-primary/5 p-3.5 hover:border-primary/40 transition-colors">
            <div className="w-9 h-9 rounded-xl border border-primary/30 bg-primary/10 flex items-center justify-center mb-2.5">
              <Users className="w-4 h-4 text-primary" />
            </div>
            <p className="text-sm font-semibold text-foreground">Characters</p>
            <p className="text-[11px] text-muted-foreground mt-0.5 leading-snug">Manage characters &amp; relationships</p>
          </Link>
          <Link to="/settings/voice" className="rounded-2xl border border-primary/20 bg-primary/5 p-3.5 hover:border-primary/40 transition-colors">
            <div className="w-9 h-9 rounded-xl border border-primary/30 bg-primary/10 flex items-center justify-center mb-2.5">
              <Volume2 className="w-4 h-4 text-primary" />
            </div>
            <p className="text-sm font-semibold text-foreground">Voice &amp; Audio</p>
            <p className="text-[11px] text-muted-foreground mt-0.5 leading-snug">Voices &amp; nicknames</p>
          </Link>
        </div>

        {/* Preferences */}
        <SettingsSectionLabel>Preferences</SettingsSectionLabel>
        <SettingsGroup>
          <SettingsNavRow to="/settings/chat" icon={MessageSquare} title="Chat & Responses" subtitle="Length, intensity and reply timing" />
          <SettingsNavRow to="/settings/world" icon={Globe} title="World & Time" subtitle={zoneLabel} />
        </SettingsGroup>

        {/* Management */}
        <SettingsSectionLabel>Management</SettingsSectionLabel>
        <SettingsGroup>
          <SettingsNavRow to="/settings/finance" icon={DollarSign} title="Finance & Accounts" subtitle="Balances, payroll and billing" />
          <SettingsNavRow to="/locations" icon={MapPin} title="Location References" subtitle="Reference images for consistent environments" />
        </SettingsGroup>

        {/* Support */}
        <SettingsSectionLabel>Support</SettingsSectionLabel>
        <SettingsGroup>
          <SettingsNavRow to="/settings/storage" icon={HardDrive} title="Storage & Backup" subtitle="Primary storage and Google Drive backup" />
          <SettingsNavRow to="/settings/help" icon={LifeBuoy} title="Help & Repair" subtitle="Questions, signals and account repair" />
          <SettingsNavRow to="/settings/system" icon={Wrench} title="System Tools" subtitle="Diagnostics, cleanup and duplicates" />
        </SettingsGroup>

        {/* Account actions */}
        <SettingsSectionLabel>Account Actions</SettingsSectionLabel>
        <div className="space-y-3">
          <button
            onClick={() => base44.auth.logout()}
            className="w-full flex items-center justify-center gap-2 py-3 min-h-[48px] rounded-xl border border-destructive/40 text-destructive text-sm font-medium hover:bg-destructive/10 transition-colors"
          >
            Log out
          </button>

          {!isAdmin && !showDeleteAccountConfirm && (
            <button
              onClick={() => setShowDeleteAccountConfirm(true)}
              className="w-full flex items-center justify-center gap-2 py-3 min-h-[48px] rounded-xl text-muted-foreground text-sm hover:text-destructive transition-colors"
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
                  className="flex-1 py-2.5 min-h-[44px] rounded-xl border border-border text-sm text-muted-foreground hover:text-foreground transition-colors"
                >
                  Cancel
                </button>
                <button
                  onClick={handleDeleteAccount}
                  disabled={isDeletingAccount}
                  className="flex-1 py-2.5 min-h-[44px] rounded-xl bg-destructive text-destructive-foreground text-sm font-medium hover:bg-destructive/90 transition-colors disabled:opacity-60"
                >
                  {isDeletingAccount ? "Deleting..." : "Yes, delete"}
                </button>
              </div>
            </div>
          )}
        </div>
      </SettingsScreen>
    </>
  );
}