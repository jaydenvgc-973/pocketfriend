import React, { useEffect, useState } from "react";
import { base44 } from "@/api/base44Client";
import { Loader2, Music2 } from "lucide-react";
import ProtectedAudio from "@/components/music/ProtectedAudio";

/**
 * UploadedTrackPlayer — an uploaded song, played by DiGiSideLife Radio itself.
 *
 * The file is stored privately, so a short-lived signed link is minted for playback. The
 * browser plays it directly inside the app: no external site and no third-party player.
 */
export default function UploadedTrackPlayer({ entry }) {
  const [src, setSrc] = useState(null);
  const [error, setError] = useState(null);

  useEffect(() => {
    let cancelled = false;
    setSrc(null);
    setError(null);
    base44.integrations.Core.CreateFileSignedUrl({ file_uri: entry.audio_file_uri, expires_in: 3600 })
      .then((res) => {
        if (cancelled) return;
        if (res?.signed_url) setSrc(res.signed_url);
        else setError("This uploaded song could not be opened.");
      })
      .catch(() => { if (!cancelled) setError("This uploaded song could not be opened."); });
    return () => { cancelled = true; };
  }, [entry.id, entry.audio_file_uri]);

  if (error) {
    return (
      <div className="p-4 text-center bg-secondary/40">
        <Music2 className="w-6 h-6 text-muted-foreground/50 mx-auto mb-1.5" />
        <p className="text-[11px] text-muted-foreground">{error}</p>
      </div>
    );
  }

  return (
    <div className="p-3 bg-secondary/40 space-y-2">
      {entry.cover_image_url && (
        <img src={entry.cover_image_url} alt="" className="w-20 h-20 rounded-lg object-cover mx-auto" />
      )}
      {src ? (
        // Listening only: the recording is played by DiGiSideLife, never offered for download.
        <ProtectedAudio key={entry.id} src={src} autoPlay />
      ) : (
        <div className="flex items-center justify-center py-4">
          <Loader2 className="w-4 h-4 animate-spin text-muted-foreground" />
        </div>
      )}
    </div>
  );
}