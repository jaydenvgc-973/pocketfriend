import React from "react";
import { Film } from "lucide-react";
import PersonalVideoCard from "@/components/moments/PersonalVideoCard";

/**
 * DiGi TV → Personal Videos.
 *
 * The account's own saved montages, inside the television experience. These are not
 * programming: they are never scheduled, never broadcast and never shown to another account.
 * The cards are the same ones My Memory Montages uses, reading the same saved videos.
 */
export default function PersonalVideosLibrary({ videos = [], loading, onChanged }) {
  return (
    <section className="space-y-2">
      <div className="flex items-center gap-2 px-1">
        <Film className="w-4 h-4 text-primary" />
        <h2 className="text-xs font-semibold text-muted-foreground uppercase tracking-wider">Personal Videos</h2>
        <span className="text-[10px] text-muted-foreground/60 ml-auto">
          {videos.length} video{videos.length === 1 ? "" : "s"}
        </span>
      </div>

      {!loading && videos.length === 0 ? (
        <div className="rounded-xl border border-border bg-card px-3 py-4 text-center">
          <p className="text-xs font-medium text-foreground">No personal videos yet</p>
          <p className="text-[11px] text-muted-foreground mt-1">
            Memory Montages you finish are saved here automatically. Only you can see them.
          </p>
        </div>
      ) : (
        <div className="space-y-2">
          {videos.map((video) => (
            <PersonalVideoCard key={video.id} video={video} onChanged={onChanged} />
          ))}
        </div>
      )}
    </section>
  );
}