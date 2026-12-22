import React from "react";
import { Loader2, Play, Tv, Radio, Mic, Music2, Trophy, MessageSquare, Clapperboard } from "lucide-react";
import { Button } from "@/components/ui/button";

/**
 * ProgramGuide — the channel guide.
 *
 * Lists the programs this account can watch and the buttons that put a new one on air.
 * Every program listed here is the same record the Watch Party plays: one schedule, one
 * content source, whichever place it is opened from.
 */

export const PROGRAM_KINDS = [
  { kind: "weekly_broadcast", label: "The Weekly Broadcast", Icon: Clapperboard, hint: "This week's paper, read on air" },
  { kind: "talk_show", label: "Talk Show", Icon: MessageSquare, hint: "A presenter, a monologue, a guest" },
  { kind: "interview", label: "Interview", Icon: Mic, hint: "One guest, one long conversation" },
  { kind: "lifestyle", label: "Lifestyle", Icon: Radio, hint: "Culture, food, style, home" },
  { kind: "sports", label: "Sports", Icon: Trophy, hint: "Results and the people around them" },
  { kind: "talent_show", label: "Talent Show", Icon: Music2, hint: "Performers, judges, a result" },
];

export const KIND_LABELS = PROGRAM_KINDS.reduce((map, entry) => ({ ...map, [entry.kind]: entry.label }), { community: "Community Broadcast" });

export default function ProgramGuide({ programs = [], loading = false, generating = null, onGenerate, onPlay, compact = false }) {
  return (
    <div className="space-y-3">
      {onGenerate && (
        <div className="grid grid-cols-2 gap-2">
          {PROGRAM_KINDS.map(({ kind, label, Icon, hint }) => (
            <button
              key={kind}
              onClick={() => onGenerate(kind)}
              disabled={!!generating}
              className="text-left p-2.5 rounded-xl border border-border bg-card hover:border-primary/50 transition-colors disabled:opacity-60"
            >
              <div className="flex items-center gap-1.5 mb-1">
                {generating === kind ? <Loader2 className="w-3.5 h-3.5 animate-spin text-primary" /> : <Icon className="w-3.5 h-3.5 text-primary" />}
                <span className="text-[11px] font-semibold text-foreground leading-tight">{label}</span>
              </div>
              <p className="text-[10px] text-muted-foreground leading-snug">{hint}</p>
            </button>
          ))}
        </div>
      )}

      {loading ? (
        <div className="flex items-center justify-center py-8">
          <Loader2 className="w-5 h-5 animate-spin text-muted-foreground" />
        </div>
      ) : programs.length === 0 ? (
        <div className="text-center py-8">
          <Tv className="w-8 h-8 text-muted-foreground/40 mx-auto mb-2" />
          <p className="text-xs text-muted-foreground">Nothing is scheduled yet. Put a program on air above.</p>
        </div>
      ) : (
        <div className="space-y-2">
          {programs.map((program) => (
            <button
              key={program.id}
              onClick={() => onPlay?.(program)}
              className="w-full text-left p-2.5 rounded-xl border border-border bg-card hover:border-primary/50 transition-colors flex items-start gap-2.5"
            >
              <div className="w-9 h-9 rounded-lg bg-primary/15 flex items-center justify-center flex-shrink-0">
                <Play className="w-4 h-4 text-primary" fill="currentColor" />
              </div>
              <div className="flex-1 min-w-0">
                <p className="text-[10px] tracking-widest text-muted-foreground uppercase">
                  {program.channel || "DiGi"} · {KIND_LABELS[program.kind] || program.kind}
                </p>
                <p className="text-xs font-semibold text-foreground leading-snug line-clamp-2">{program.title}</p>
                {program.synopsis && (
                  <p className={`text-[10px] text-muted-foreground leading-snug ${compact ? "line-clamp-1" : "line-clamp-2"}`}>
                    {program.synopsis}
                  </p>
                )}
              </div>
            </button>
          ))}
        </div>
      )}

      {onGenerate && generating && (
        <Button disabled className="w-full rounded-xl" size="sm">
          <Loader2 className="w-4 h-4 mr-1.5 animate-spin" /> Putting it on air…
        </Button>
      )}
    </div>
  );
}