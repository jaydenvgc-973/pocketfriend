import React from "react";
import { useNavigate } from "react-router-dom";
import { Radio, Tv } from "lucide-react";
import { useRadioPlayer } from "@/lib/RadioPlayerContext";

/**
 * EntertainmentQuickAccess — DiGi Radio and DiGi TV, reachable from Home.
 *
 * Both are the existing entertainment surfaces, not new ones: the radio is the same
 * persistent player that already plays across every page (so opening it here keeps whatever
 * is already playing), and DiGi TV is the existing Television page and its programming.
 *
 * Neither needs a scene, a trip or a chosen character.
 */
export default function EntertainmentQuickAccess() {
  const navigate = useNavigate();
  const radio = useRadioPlayer();

  const tile = "flex items-center gap-2.5 rounded-2xl border border-border bg-card px-3 py-2.5 text-left transition-colors hover:border-primary/40 active:scale-[0.98]";

  return (
    <div className="grid grid-cols-2 gap-2">
      <button onClick={() => radio?.openRadio?.()} className={tile} title="Open DiGi Radio">
        <span className="w-9 h-9 rounded-xl bg-primary/15 flex items-center justify-center flex-shrink-0">
          <Radio className="w-4 h-4 text-primary" />
        </span>
        <span className="min-w-0">
          <span className="block text-sm font-semibold text-foreground truncate">DiGi Radio</span>
          <span className="block text-[11px] text-muted-foreground truncate">
            {radio?.active ? "Now playing" : "Listen"}
          </span>
        </span>
      </button>

      <button onClick={() => navigate("/television")} className={tile} title="Open DiGi TV">
        <span className="w-9 h-9 rounded-xl bg-primary/15 flex items-center justify-center flex-shrink-0">
          <Tv className="w-4 h-4 text-primary" />
        </span>
        <span className="min-w-0">
          <span className="block text-sm font-semibold text-foreground truncate">DiGi TV</span>
          <span className="block text-[11px] text-muted-foreground truncate">Watch</span>
        </span>
      </button>
    </div>
  );
}