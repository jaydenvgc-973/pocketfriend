import React from "react";
import { Play, Pause, SkipBack, SkipForward, Minimize2, X, Radio } from "lucide-react";

/**
 * RadioPlayer — the expanded radio.
 *
 * A presentation surface only: the song, its position and its playback belong to the radio
 * itself, which stays mounted while this is drawn small. Minimizing is therefore never
 * stopping.
 */
export default function RadioPlayer({ current, playing, position, total, onTogglePlay, onNext, onPrev, onMinimize, onClose }) {
  if (!current) return null;

  return (
    <div className="rounded-xl border border-border bg-card/95 backdrop-blur-xl overflow-hidden shadow-lg">
      <div className="px-3 py-2 border-b border-border flex items-center justify-between">
        <div className="flex items-center gap-1.5">
          <span className="w-1.5 h-1.5 rounded-full bg-red-500 animate-pulse" />
          <p className="text-[10px] font-semibold tracking-widest text-foreground uppercase">DiGi Radio</p>
        </div>
        <div className="flex items-center gap-1">
          <span className="text-[10px] text-muted-foreground mr-1">{position} / {total}</span>
          <button onClick={onMinimize} title="Minimize — keep listening" className="p-1 rounded-lg text-muted-foreground hover:text-foreground hover:bg-secondary">
            <Minimize2 className="w-3.5 h-3.5" />
          </button>
          <button onClick={onClose} title="Stop the radio" className="p-1 rounded-lg text-muted-foreground hover:text-destructive">
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>

      <div className="px-3 py-2 flex items-center gap-2">
        {current.cover_image_url ? (
          <img src={current.cover_image_url} alt="" className="w-9 h-9 rounded-lg object-cover border border-border flex-shrink-0" />
        ) : (
          <Radio className="w-3.5 h-3.5 text-primary flex-shrink-0" />
        )}
        <div className="flex-1 min-w-0">
          <p className="text-xs font-semibold text-foreground truncate">{current.title}</p>
          <p className="text-[11px] text-muted-foreground truncate">
            {current.artist_name}{current.genre ? ` · ${current.genre}` : ""}
          </p>
        </div>
        <button onClick={onPrev} title="Previous" className="p-1.5 rounded-lg text-muted-foreground hover:text-foreground hover:bg-secondary">
          <SkipBack className="w-3.5 h-3.5" />
        </button>
        <button onClick={onTogglePlay} title={playing ? "Pause" : "Play"}
          className="p-1.5 rounded-full bg-primary text-primary-foreground hover:bg-primary/90">
          {playing ? <Pause className="w-3.5 h-3.5" fill="currentColor" /> : <Play className="w-3.5 h-3.5" fill="currentColor" />}
        </button>
        <button onClick={onNext} title="Next" className="p-1.5 rounded-lg text-muted-foreground hover:text-foreground hover:bg-secondary">
          <SkipForward className="w-3.5 h-3.5" />
        </button>
      </div>
    </div>
  );
}