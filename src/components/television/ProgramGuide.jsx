import React from "react";
import { Loader2, Play, Tv, Radio, Mic, Music2, Trophy, MessageSquare, Clapperboard } from "lucide-react";
import { Button } from "@/components/ui/button";
import { categoryArtwork, programThumbnail } from "@/lib/televisionArtwork";

/**
 * ProgramGuide — the channel guide.
 *
 * DiGi TV is browsed the way a television service is browsed: each category of programming is
 * its own media tile with its own artwork, and every program carries a still from that program
 * itself. A program is the same record the Watch Party plays — one schedule, one content
 * source, whichever place it is opened from.
 */

export const PROGRAM_KINDS = [
  { kind: "weekly_broadcast", label: "The Weekly Broadcast", Icon: Clapperboard, hint: "This week's paper, read on air" },
  { kind: "talk_show", label: "Talk Show", Icon: MessageSquare, hint: "A presenter, a monologue, a guest" },
  { kind: "interview", label: "Interview", Icon: Mic, hint: "One guest, one long conversation" },
  { kind: "lifestyle", label: "Lifestyle", Icon: Radio, hint: "Culture, food, style, home" },
  { kind: "sports", label: "Sports", Icon: Trophy, hint: "Results and the people around them" },
  { kind: "talent_show", label: "Talent Show", Icon: Music2, hint: "Performers, judges, a result" },
];

export const KIND_LABELS = PROGRAM_KINDS.reduce(
  (map, entry) => ({ ...map, [entry.kind]: entry.label }),
  { community: "Community Broadcast" },
);

/** One category, as a media tile: the artwork is the tile. */
function CategoryTile({ kind, label, Icon, hint, generating, onGenerate }) {
  return (
    <button
      onClick={() => onGenerate(kind)}
      disabled={!!generating}
      className="group relative overflow-hidden rounded-xl border border-border aspect-[16/10] text-left disabled:opacity-70"
    >
      <img
        src={categoryArtwork(kind)}
        alt=""
        className="absolute inset-0 w-full h-full object-cover transition-transform duration-500 group-hover:scale-105"
      />
      <div className="absolute inset-0 bg-gradient-to-t from-black via-black/45 to-black/10" />

      <div className="absolute inset-x-0 bottom-0 p-2.5">
        <div className="flex items-center gap-1.5 mb-0.5">
          <Icon className="w-3.5 h-3.5 text-primary flex-shrink-0" />
          <p className="text-sm font-semibold text-white leading-tight line-clamp-1">{label}</p>
        </div>
        <p className="text-xs text-white/65 leading-snug line-clamp-1">{hint}</p>
      </div>

      {generating === kind && (
        <div className="absolute inset-0 bg-black/65 flex items-center justify-center">
          <Loader2 className="w-5 h-5 animate-spin text-primary" />
        </div>
      )}
    </button>
  );
}

/** One program, with the still that represents it. */
function ProgramCard({ program, compact, onPlay }) {
  const thumbnail = programThumbnail(program);

  return (
    <button
      onClick={() => onPlay?.(program)}
      className="w-full text-left rounded-xl border border-border bg-card overflow-hidden hover:border-primary/50 transition-colors flex gap-2.5 p-2"
    >
      <div className="relative w-32 sm:w-44 aspect-video rounded-lg overflow-hidden bg-black flex-shrink-0">
        {thumbnail ? (
          <img src={thumbnail} alt="" className="w-full h-full object-cover" />
        ) : (
          <div className="w-full h-full flex items-center justify-center bg-gradient-to-br from-[#2b1b4d] to-black">
            <Tv className="w-5 h-5 text-white/40" />
          </div>
        )}
        <div className="absolute inset-0 bg-black/25" />
        <span className="absolute inset-0 flex items-center justify-center">
          <span className="w-8 h-8 rounded-full bg-black/60 backdrop-blur-sm flex items-center justify-center">
            <Play className="w-3.5 h-3.5 text-white" fill="currentColor" />
          </span>
        </span>
      </div>

      <div className="flex-1 min-w-0 py-0.5">
        <p className="text-[10px] tracking-widest text-muted-foreground uppercase">
          {program.channel || "DiGi"} · {KIND_LABELS[program.kind] || program.kind}
        </p>
        <p className="text-sm font-semibold text-foreground leading-snug line-clamp-2">{program.title}</p>
        {program.synopsis && (
          <p className={`text-xs text-muted-foreground leading-snug mt-0.5 ${compact ? "line-clamp-1" : "line-clamp-2"}`}>
            {program.synopsis}
          </p>
        )}
      </div>
    </button>
  );
}

export default function ProgramGuide({ programs = [], loading = false, generating = null, onGenerate, onPlay, compact = false }) {
  return (
    <div className="space-y-3">
      {onGenerate && (
        <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
          {PROGRAM_KINDS.map(({ kind, label, Icon, hint }) => (
            <CategoryTile
              key={kind}
              kind={kind}
              label={label}
              Icon={Icon}
              hint={hint}
              generating={generating}
              onGenerate={onGenerate}
            />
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
            <ProgramCard key={program.id} program={program} compact={compact} onPlay={onPlay} />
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