import React, { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { base44 } from "@/api/base44Client";
import { Wrench, GitMerge, Search, Terminal } from "lucide-react";
import SettingsHeader from "@/components/settings/ui/SettingsHeader";
import SettingsScreen from "@/components/settings/ui/SettingsScreen";
import SettingsGroup from "@/components/settings/ui/SettingsGroup";
import SettingsSectionLabel from "@/components/settings/ui/SettingsSectionLabel";
import SettingsNavRow from "@/components/settings/ui/SettingsNavRow";
import GenericLocationFixer from "@/components/settings/GenericLocationFixer";
import DiagnosticReportViewer from "@/components/settings/DiagnosticReportViewer";
import NarrativeDiagnosticPanel from "@/components/settings/NarrativeDiagnosticPanel";
import SettingsTroubleshootingPanel from "@/components/settings/SettingsTroubleshootingPanel";
import SuggestedDuplicatesModal from "@/components/settings/SuggestedDuplicatesModal";
import AdminConsole from "@/components/admin/AdminConsole";
import GatewayHousePanel from "@/components/admin/GatewayHousePanel";
import AdminIssueReportViewer from "@/components/settings/AdminIssueReportViewer";
import SectionIsolate from "@/components/sections/SectionIsolate";

const ADMIN_EMAIL = 'murqart@gmail.com';

/**
 * System Tools — the diagnostics and repairs that already existed.
 *
 * Every scan here stays inside the signed-in account's own characters: the duplicate scan
 * filters by owner_email, and the merge it opens re-verifies that ownership before touching a
 * record. Full System Diagnostic is administrative and is only offered to an administrator.
 * Auto-merge stays disabled — it is left exactly as the existing decision left it.
 */
export default function SettingsSystem() {
  const queryClient = useQueryClient();
  const [showSettingsTroubleshooting, setShowSettingsTroubleshooting] = useState(false);
  const [showSuggestedDupes, setShowSuggestedDupes] = useState(false);
  const [suggestedDupes, setSuggestedDupes] = useState([]);
  const [isDupeScanLoading, setIsDupeScanLoading] = useState(false);
  const [dupeScanError, setDupeScanError] = useState(null);
  const [dupeScanTrace, setDupeScanTrace] = useState(null);
  const [showDiagnostic, setShowDiagnostic] = useState(false);

  const { data: user = {} } = useQuery({
    queryKey: ["user"],
    queryFn: () => base44.auth.me(),
  });

  const isAdmin = user?.email === ADMIN_EMAIL;

  return (
    <>
      <SettingsHeader title="System Tools" subtitle="Diagnostics, cleanup and repair" />
      <SettingsScreen>
        <SettingsSectionLabel>Diagnostics</SettingsSectionLabel>
        <SettingsGroup>
          <SettingsNavRow
            icon={Wrench}
            title="Troubleshoot — Location, Moments & System"
            subtitle="Safe diagnostics for location sync, Moments page, world identity, character records, and more"
            onClick={() => setShowSettingsTroubleshooting(true)}
          />
          <SettingsNavRow
            icon={Search}
            title="Run Character Diagnostic"
            subtitle="Find duplicates, ghosts, and broken references"
            onClick={() => setShowDiagnostic(v => !v)}
          />
        </SettingsGroup>

        {showDiagnostic && (
          <SettingsGroup>
            <div className="p-4">
              <SectionIsolate name="DiagnosticReportViewer"><DiagnosticReportViewer /></SectionIsolate>
            </div>
          </SettingsGroup>
        )}

        <SettingsSectionLabel className="pt-1">Cleanup</SettingsSectionLabel>
        <SettingsGroup>
          <div className="p-4">
            <SectionIsolate name="GenericLocationFixer">
              <GenericLocationFixer canRunFullDiagnostic={isAdmin} />
            </SectionIsolate>
          </div>
        </SettingsGroup>

        <SettingsSectionLabel className="pt-1">Duplicates</SettingsSectionLabel>
        <SettingsGroup>
          <SettingsNavRow
            icon={GitMerge}
            title="Suggested Duplicates"
            subtitle={isDupeScanLoading ? 'Scanning duplicates…' : 'Review and merge duplicate characters'}
            onClick={async () => {
              if (isDupeScanLoading) return;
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
                // Ownership scope: only this account's characters are ever compared.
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
                if (dupes.length === 0) setDupeScanError('No duplicates found.');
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
            disabled={isDupeScanLoading}
          />
          <SettingsNavRow
            icon={GitMerge}
            title="Auto-merge Duplicates"
            subtitle="⚠ Disabled — auto-merge leaves ghost records. Use Suggested Duplicates → Review & Merge instead."
            disabled
          />
        </SettingsGroup>

        {dupeScanTrace && (
          <SettingsGroup>
            <div className="p-3 space-y-1 text-xs font-mono">
              <p className="text-muted-foreground font-semibold text-[10px] uppercase tracking-wider mb-1">Scan Diagnostic</p>
              <p><span className="text-muted-foreground">Email:</span> <span className={dupeScanTrace.email ? 'text-emerald-400' : 'text-destructive'}>{dupeScanTrace.email || 'not loaded'}</span></p>
              <p><span className="text-muted-foreground">Fetched:</span> <span className="text-foreground">{dupeScanTrace.fetchCount !== null ? `${dupeScanTrace.fetchCount} records` : '—'}</span></p>
              <p><span className="text-muted-foreground">Live:</span> <span className="text-foreground">{dupeScanTrace.liveCount !== null ? `${dupeScanTrace.liveCount} characters` : '—'}</span></p>
              <p><span className="text-muted-foreground">Dupes:</span> <span className="text-foreground">{dupeScanTrace.dupeCount !== null ? `${dupeScanTrace.dupeCount} groups` : '—'}</span></p>
              <p><span className="text-muted-foreground">Status:</span> <span className={dupeScanTrace.status === 'modal opened' ? 'text-emerald-400' : 'text-amber-400'}>{dupeScanTrace.status}</span></p>
            </div>
          </SettingsGroup>
        )}

        {dupeScanError && <p className="text-xs text-destructive px-1">{dupeScanError}</p>}

        <SettingsSectionLabel className="pt-1">Narrative</SettingsSectionLabel>
        <SettingsGroup>
          <div className="p-4">
            <SectionIsolate name="NarrativeDiagnosticPanel"><NarrativeDiagnosticPanel /></SectionIsolate>
          </div>
        </SettingsGroup>

        {isAdmin && (
          <>
            <SettingsSectionLabel className="pt-1">Admin Console</SettingsSectionLabel>
            <SettingsGroup>
              <div className="p-4 space-y-4">
                <div className="flex items-center gap-2">
                  <Terminal className="w-4 h-4 text-primary" />
                  <p className="text-sm font-semibold text-foreground">Administrator tools</p>
                </div>
                <SectionIsolate name="AdminConsole"><AdminConsole /></SectionIsolate>
                <div>
                  <p className="text-[11px] font-semibold text-muted-foreground uppercase tracking-widest mb-2">Shared Residence</p>
                  <SectionIsolate name="GatewayHousePanel"><GatewayHousePanel /></SectionIsolate>
                </div>
                <SectionIsolate name="AdminIssueReportViewer"><AdminIssueReportViewer /></SectionIsolate>
              </div>
            </SettingsGroup>
          </>
        )}
      </SettingsScreen>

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
    </>
  );
}