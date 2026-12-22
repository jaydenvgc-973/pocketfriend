import React, { useEffect, useState } from "react";
import { Play, SkipBack, SkipForward, Shuffle, Music2, ExternalLink } from "lucide-react";
import UploadedTrackPlayer from "@/components/music/UploadedTrackPlayer";

/**
 * RadioPlayer — the collective radio.
 *
 * Plays the official catalog through each entry's own player link (Spotify, YouTube or
 * SoundCloud embed), and names the song and artist exactly as the catalog entry does. It
 * never invents a track and never plays anything that is not in the list it was given.
 */
export default function RadioPlayer({ tracks = [], title = "DiGi Radio" }) {
  const [index, setIndex] = useState(0);
  const [shuffled, setShuffled] = useState(false);

  useEffect(() => {
    setIndex(0);
  }, [tracks.length]);

  if (tracks.length === 0) {
    return (
      <div className="rounded-2xl border border-border bg-card p-4 text-center">
        <Music2 className="w-7 h-7 text-muted-foreground/40 mx-auto mb-2" />
        <p className="text-xs text-muted-foreground">
          The catalog is empty. Nothing is playing, and nothing invented is playing in its place.
        </p>
      </div>
    );
  }

  const current = tracks[index] || tracks[0];
  const order = shuffled ? [...tracks].sort((a, b) => (a.title > b.title ? 1 : -1)) : tracks;
  const position = order.findIndex((t) => t.id === current.id);
  const move = (delta) => {
    const next = (position + delta + order.length) % order.length;
    setIndex(tracks.findIndex((t) => t.id === order[next].id));
  };

  return (
    <div className="rounded-2xl border border-border bg-card overflow-hidden">
      <div className="px-3 py-2 border-b border-border flex items-center justify-between">
        <div className="flex items-center gap-1.5">
          <span className="w-1.5 h-1.5 rounded-full bg-red-500 animate-pulse" />
          <p className="text-[10px] font-semibold tracking-widest text-foreground uppercase">{title}</p>
        </div>
        <span className="text-[10px] text-muted-foreground">{position + 1} / {order.length}</span>
      </div>

      {current.audio_file_uri ? (
        // An uploaded song is played here, by the radio itself — no external site, no
        // third-party player.
        <UploadedTrackPlayer key={current.id} entry={current} />
      ) : current.embed_url ? (
        <div className="bg-black">
          {current.provider === "spotify" ? (
            <iframe
              src={current.embed_url}
              title={current.title}
              className="w-full"
              style={{ height: 152, border: 0 }}
              allow="autoplay; clipboard-write; encrypted-media; fullscreen; picture-in-picture"
              loading="lazy"
            />
          ) : (
            <div className="aspect-video">
              <iframe
                src={current.embed_url}
                title={current.title}
                className="w-full h-full"
                allow="autoplay; encrypted-media; picture-in-picture; fullscreen"
                allowFullScreen
                loading="lazy"
              />
            </div>
          )}
        </div>
      ) : (
        <div className="p-4 text-center bg-secondary/40">
          <Music2 className="w-6 h-6 text-muted-foreground/50 mx-auto mb-1.5" />
          <p className="text-[11px] text-muted-foreground">This entry has no playable player link.</p>
          {current.url && (
            <a href={current.url} target="_blank" rel="noreferrer" className="text-[11px] text-primary inline-flex items-center gap-1 mt-1">
              Open the link <ExternalLink className="w-3 h-3" />
            </a>
          )}
        </div>
      )}

      <div className="px-3 py-2.5 flex items-center gap-2">
        <div className="flex-1 min-w-0">
          <p className="text-xs font-semibold text-foreground truncate">{current.title}</p>
          <p className="text-[11px] text-muted-foreground truncate">
            {current.artist_name}{current.genre ? ` · ${current.genre}` : ""}
          </p>
        </div>
        <button onClick={() => move(-1)} title="Previous" className="p-1.5 rounded-lg text-muted-foreground hover:text-foreground hover:bg-secondary">
          <SkipBack className="w-3.5 h-3.5" />
        </button>
        <button onClick={() => move(1)} title="Next" className="p-1.5 rounded-full bg-primary text-primary-foreground hover:bg-primary/90">
          <Play className="w-3.5 h-3.5" fill="currentColor" />
        </button>
        <button
          onClick={() => setShuffled((value) => !value)}
          title={shuffled ? "Shuffle on" : "Shuffle off"}
          className={`p-1.5 rounded-lg ${shuffled ? "text-primary bg-primary/10" : "text-muted-foreground hover:text-foreground hover:bg-secondary"}`}
        >
          <Shuffle className="w-3.5 h-3.5" />
        </button>
        <button onClick={() => move(1)} title="Skip" className="p-1.5 rounded-lg text-muted-foreground hover:text-foreground hover:bg-secondary">
          <SkipForward className="w-3.5 h-3.5" />
        </button>
      </div>
    </div>
  );
}