import React, { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { base44 } from "@/api/base44Client";
import { ChevronDown, HelpCircle, Activity, LifeBuoy } from "lucide-react";
import SettingsHeader from "@/components/settings/ui/SettingsHeader";
import SettingsScreen from "@/components/settings/ui/SettingsScreen";
import SettingsGroup from "@/components/settings/ui/SettingsGroup";
import SettingsSectionLabel from "@/components/settings/ui/SettingsSectionLabel";
import CommonQuestions from "@/components/settings/CommonQuestions";
import RecoverySignalGlossary from "@/components/settings/RecoverySignalGlossary";
import SupportAssistant from "@/components/settings/SupportAssistant.jsx";
import SectionIsolate from "@/components/sections/SectionIsolate";

function Collapsible({ icon: Icon, title, subtitle, children, defaultOpen = false }) {
  const [open, setOpen] = useState(defaultOpen);
  return (
    <SettingsGroup>
      <button
        type="button"
        onClick={() => setOpen(v => !v)}
        aria-expanded={open}
        className="w-full flex items-center gap-3 px-3.5 py-3 min-h-[56px] text-left hover:bg-secondary/30 transition-colors"
      >
        <div className="w-9 h-9 rounded-xl border border-primary/25 bg-primary/5 flex items-center justify-center flex-shrink-0">
          <Icon className="w-4 h-4 text-primary" />
        </div>
        <div className="flex-1 min-w-0">
          <p className="text-sm font-medium text-foreground">{title}</p>
          {subtitle ? <p className="text-xs text-muted-foreground mt-0.5">{subtitle}</p> : null}
        </div>
        <ChevronDown className={`w-4 h-4 text-muted-foreground flex-shrink-0 transition-transform ${open ? "rotate-180" : ""}`} />
      </button>
      {open && <div className="px-3.5 pb-4">{children}</div>}
    </SettingsGroup>
  );
}

/**
 * Help & Repair — the existing questions, the recovery-signal glossary and the account help
 * assistant, each kept in its own expandable section so nothing technical dominates the page.
 */
export default function SettingsHelp() {
  const { data: user = {} } = useQuery({
    queryKey: ["user"],
    queryFn: () => base44.auth.me(),
  });

  return (
    <>
      <SettingsHeader title="Help & Repair" subtitle="Answers, signals and account repair" />
      <SettingsScreen>
        <SettingsSectionLabel>Answers</SettingsSectionLabel>
        <Collapsible icon={HelpCircle} title="Common Questions" subtitle="How the world behaves and why">
          <SectionIsolate name="CommonQuestions"><CommonQuestions /></SectionIsolate>
        </Collapsible>

        <SettingsSectionLabel className="pt-1">Recovery</SettingsSectionLabel>
        <Collapsible icon={Activity} title="Message Recovery Signals" subtitle="What a disguised system message means">
          <SectionIsolate name="RecoverySignalGlossary"><RecoverySignalGlossary /></SectionIsolate>
        </Collapsible>

        <SettingsSectionLabel className="pt-1">Account Help &amp; Repair</SettingsSectionLabel>
        <Collapsible icon={LifeBuoy} title="Help & Repair Assistant" subtitle="Describe what is wrong and let it investigate">
          <SectionIsolate name="SupportAssistant"><SupportAssistant user={user} /></SectionIsolate>
        </Collapsible>
      </SettingsScreen>
    </>
  );
}