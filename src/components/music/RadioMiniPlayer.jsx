import React from "react";
import { Play, Pause, SkipForward, Maximize2, X, Radio } from "lucide-react";

/**
 * RadioMiniPlayer — the radio while it is minimized.
 *
 * The song keeps playing exactly where it was; this is only the compact control surface the
 * user can reach from any page, including Scenes.
 */
export default function RadioMiniPlayer({ current, playing, onTogglePlay, onNext, onExpand, onClose }) {
  return (
    <div className="flex items-center gap-2 rounded-xl border border-primary/40 bg-card/95 backdrop-blur-xl px-2.5 py-1.5 shadow-lg">
      {current.cover_image_url ? (
        <img src={current.cover_image_url} alt="" className="w-7 h-7 rounded-md object-cover border border-border flex-shrink-0" />
      ) : (
        <Radio className="w-3.5 h-3.5 text-primary flex-shrink-0" />
      )}
      <div className="flex-1 min-w-0">
        <p className="text-[11px] font-semibold text-foreground truncate">{current.title}</p>
        <p className="text-[10px] text-muted-foreground truncate">{current.artist_name}</p>
      </div>
      <button onClick={onTogglePlay} title={playing ? "Pause" : "Play"}
        className="p-1.5 rounded-full bg-primary text-primary-foreground hover:bg-primary/90">
        {playing ? <Pause className="w-3 h-3" fill="currentColor" /> : <Play className="w-3 h-3" fill="currentColor" />}
      </button>
      <button onClick={onNext} title="Next song" className="p-1.5 rounded-lg text-muted-foreground hover:text-foreground hover:bg-secondary">
        <SkipForward className="w-3.5 h-3.5" />
      </button>
      <button onClick={onExpand} title="Open the radio" className="p-1.5 rounded-lg text-muted-foreground hover:text-foreground hover:bg-secondary">
        <Maximize2 className="w-3.5 h-3.5" />
      </button>
      <button onClick={onClose} title="Stop the radio" className="p-1.5 rounded-lg text-muted-foreground hover:text-destructive">
        <X className="w-3.5 h-3.5" />
      </button>
    </div>
  );
}