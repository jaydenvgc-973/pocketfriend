import React, { useEffect, useMemo, useState } from "react";
import { useNavigate, useSearchParams } from "react-router-dom";
import { base44 } from "@/api/base44Client";
import { ArrowLeft, Tv, Loader2, Plus } from "lucide-react";
import ProgramGuide from "@/components/television/ProgramGuide";
import FeaturedProgrammingSlideshow from "@/components/television/FeaturedProgrammingSlideshow";
import { selectFeaturedProgramming } from "@/lib/featuredProgramming";
import TelevisionPlayer from "@/components/television/TelevisionPlayer";
import TelevisionVideoLibrary from "@/components/television/video/TelevisionVideoLibrary";
import PersonalVideosLibrary from "@/components/television/PersonalVideosLibrary";
import { listPersonalVideos } from "@/lib/personalVideos";
import TelevisionVideoPlayer from "@/components/television/video/TelevisionVideoPlayer";
import VideoUploadForm from "@/components/television/video/VideoUploadForm";
import { buildVideoAwarenessContext } from "@/lib/televisionVideoAwareness";
import { runBackgroundVideoAnalysis } from "@/lib/televisionVideoBackgroundJob";
import { Button } from "@/components/ui/button";

const VIDEO_ADMINS = ["murqart@gmail.com", "adobevgc@gmail.com"];

/**
 * Television — the set, opened on its own.
 *
 * The same programs the Watch Party plays, from the same records. Opening a program here
 * changes nothing in the world: it is watched, not performed.
 *
 * Videos uploaded by an administrator sit alongside the generated programming in the same
 * guide. Playing one plays the uploaded file itself, and what has played is what the channel
 * knows of it — the observations below the picture are the ones taken from the video's own
 * frames, so nothing about a later moment is known before it happens.
 */
export default function Television() {
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const requestedProgramId = searchParams.get("program");

  const [me, setMe] = useState(null);
  const [characters, setCharacters] = useState([]);
  const [programs, setPrograms] = useState([]);
  const [videos, setVideos] = useState([]);
  // The account's own saved montages. They are personal videos, not programming: they are never
  // scheduled, broadcast or shown to anyone else, so they are read and shown apart from `videos`.
  const [personalVideos, setPersonalVideos] = useState([]);
  const [personalLoading, setPersonalLoading] = useState(true);
  const [loading, setLoading] = useState(true);
  const [generating, setGenerating] = useState(null);
  const [active, setActive] = useState(null);
  const [activeVideo, setActiveVideo] = useState(null);
  const [videoPosition, setVideoPosition] = useState(0);
  const [showUpload, setShowUpload] = useState(false);
  const [editingVideo, setEditingVideo] = useState(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState(null);
  const [error, setError] = useState(null);

  const loadVideos = async (user) => {
    if (!user) return [];
    const [published, mine] = await Promise.all([
      base44.entities.TelevisionVideo.filter({ is_published: true }, "-published_at", 100).catch(() => []),
      base44.entities.TelevisionVideo.filter({ uploaded_by_email: user.email }, "-created_date", 100).catch(() => []),
    ]);
    const merged = new Map();
    [...(published || []), ...(mine || [])].forEach((video) => { if (video?.id) merged.set(video.id, video); });
    return Array.from(merged.values());
  };

  useEffect(() => {
    let cancelled = false;
    (async () => {
      const user = await base44.auth.me().catch(() => null);
      if (cancelled) return;
      setMe(user);

      // The schedule holds this account's own programming plus the community broadcasts
      // shared across accounts, so a completed community event's broadcast is reachable
      // from any account that can see the event.
      const list = user
        ? await base44.entities.TelevisionProgram.filter(
          { $or: [{ owner_email: user.email }, { is_network: true }] },
          "-created_date",
          40
        ).catch(() => [])
        : [];
      if (cancelled) return;
      setPrograms(list);

      const isVideoAdmin = !!user && VIDEO_ADMINS.includes(String(user.email || "").toLowerCase());
      if (isVideoAdmin) {
        const all = await base44.entities.Character.list("name", 400).catch(() => []);
        if (!cancelled) setCharacters((all || []).filter((c) => c?.life_status !== "deceased"));
      }

      const videoList = await loadVideos(user);
      if (cancelled) return;
      setVideos(videoList);

      const personal = user ? await listPersonalVideos() : [];
      if (cancelled) return;
      setPersonalVideos(personal || []);
      setPersonalLoading(false);

      if (requestedProgramId) {
        const found = list.find((p) => p.id === requestedProgramId)
          || await base44.entities.TelevisionProgram.get(requestedProgramId).catch(() => null);
        if (!cancelled && found) setActive(found);
      }
      setLoading(false);
    })();
    return () => { cancelled = true; };
  }, [requestedProgramId]);

  const isAdmin = !!me && VIDEO_ADMINS.includes(String(me.email || "").toLowerCase());

  // What the channel features. A published upload is eligible however its examination is
  // going, and its place in the strip is decided by when it was published.
  const featured = useMemo(() => selectFeaturedProgramming({ videos, programs }), [videos, programs]);

  // Selecting a slide opens that program in the featured space itself.
  const playFeatured = (item) => {
    if (!item?.ref) return;
    if (item.kind === "video") {
      setActive(null);
      setActiveVideo(item.ref);
      setVideoPosition(0);
    } else {
      setActiveVideo(null);
      setActive(item.ref);
    }
  };

  const generate = async (kind) => {
    setGenerating(kind);
    setError(null);
    try {
      const response = await base44.functions.invoke("generateTelevisionProgram", { kind });
      const program = response.data?.program;
      if (program) {
        setPrograms((current) => [program, ...current.filter((p) => p.id !== program.id)]);
        setActive(program);
        setActiveVideo(null);
      } else {
        setError(response.data?.error || "That program could not be put on air.");
      }
    } catch (err) {
      setError(err?.response?.data?.error || "That program could not be put on air.");
    }
    setGenerating(null);
  };

  const playVideo = (video) => {
    setActive(null);
    setActiveVideo(video);
    setVideoPosition(0);
  };

  const togglePublish = async (video) => {
    const action = video.is_published ? "unpublish" : "publish";
    const response = await base44.functions.invoke("manageTelevisionVideo", { action, id: video.id }).catch(() => null);
    const updated = response?.data?.video;
    if (updated) setVideos((current) => current.map((v) => (v.id === updated.id ? updated : v)));
  };

  const removeVideo = async (video) => {
    await base44.functions.invoke("manageTelevisionVideo", { action: "delete", id: video.id }).catch(() => null);
    setVideos((current) => current.filter((v) => v.id !== video.id));
    if (activeVideo?.id === video.id) setActiveVideo(null);
    setConfirmDeleteId(null);
  };

  const refreshAfterSave = async () => {
    const list = await loadVideos(me);
    setVideos(list);
    setShowUpload(false);
    setEditingVideo(null);
  };

  // Examining a video is not part of saving it. This picks the work back up on the video that
  // is already stored, without re-uploading it and without creating a second record.
  const retryAnalysis = async (video) => {
    setVideos((current) => current.map((v) => (
      v.id === video.id ? { ...v, analysis: { ...(v.analysis || {}), status: "analyzing" } } : v
    )));
    await runBackgroundVideoAnalysis(video);
    setVideos(await loadVideos(me));
  };

  // While something is being examined, the list keeps itself current. It stops as soon as
  // nothing is running, so nothing polls in the background.
  const anyAnalysing = videos.some((video) => video.analysis?.status === "analyzing");
  useEffect(() => {
    if (!anyAnalysing || !me) return undefined;
    const timer = setInterval(async () => {
      setVideos(await loadVideos(me));
    }, 6000);
    return () => clearInterval(timer);
  }, [anyAnalysing, me]);

  // What the channel has actually observed of the video up to the moment it has reached.
  const awareness = activeVideo ? buildVideoAwarenessContext(activeVideo, videoPosition) : "";
  const observedCount = activeVideo
    ? (activeVideo.analysis?.segments || []).filter((s) => Number(s.start) <= videoPosition + 1.5).length
    : 0;

  return (
    <div className="min-h-screen bg-background">
      <div className="sticky top-0 z-20 bg-background/85 backdrop-blur-xl border-b border-border px-3 py-2.5 flex items-center gap-2">
        <button onClick={() => navigate(-1)} className="p-2 min-h-11 min-w-11 flex items-center justify-center text-muted-foreground hover:text-foreground" aria-label="Back">
          <ArrowLeft className="w-5 h-5" />
        </button>
        <Tv className="w-4 h-4 text-primary" />
        <div className="flex-1 min-w-0">
          <h1 className="text-sm font-bold text-foreground">Television</h1>
          <p className="text-xs text-muted-foreground">{me?.email ? "Your schedule" : ""}</p>
        </div>
        {isAdmin && (
          <Button size="sm" variant="outline" className="rounded-lg" onClick={() => { setEditingVideo(null); setShowUpload(true); }}>
            <Plus className="w-3.5 h-3.5 mr-1" /> Video
          </Button>
        )}
      </div>

      <div className="p-3 space-y-3 max-w-2xl mx-auto">
        {/* The featured space. A slide opens its program right here, and closing the player
            puts the strip back in the same place. */}
        {!activeVideo && !active && featured.length > 0 && (
          <FeaturedProgrammingSlideshow items={featured} onPlay={playFeatured} />
        )}

        {activeVideo && (
          <div className="rounded-2xl overflow-hidden border border-border bg-black">
            <div className="relative aspect-video">
              <TelevisionVideoPlayer
                video={activeVideo}
                onClose={() => { setActiveVideo(null); setVideoPosition(0); }}
                onPositionChange={setVideoPosition}
              />
            </div>
            <div className="px-3 py-2 bg-card">
              <p className="text-sm font-semibold text-foreground">{activeVideo.title}</p>
              <p className="text-xs text-muted-foreground">
                {activeVideo.performing_artist || "Digi TV"}
                {activeVideo.duration_seconds ? ` · ${Math.round(activeVideo.duration_seconds / 60)} min` : ""}
              </p>
              {/* An administrator's view of what the channel has taken in. Nothing about the
                  section is rendered for anyone else — no control, no count, no container —
                  and this check governs the display alone: the awareness itself, its
                  observations and everything characters are given while watching are built
                  and delivered for every account alike. */}
              {isAdmin && observedCount > 0 && (
                <details className="mt-1.5">
                  <summary className="text-xs text-primary cursor-pointer">
                    What the channel has noticed so far ({observedCount})
                  </summary>
                  <p className="mt-1 text-xs text-muted-foreground whitespace-pre-line">{awareness}</p>
                </details>
              )}
            </div>
          </div>
        )}

        {active && (
          <div className="rounded-2xl overflow-hidden border border-border bg-black">
            <div className="relative aspect-video">
              <TelevisionPlayer program={active} onClose={() => setActive(null)} />
            </div>
            <div className="px-3 py-2 bg-card">
              <p className="text-sm font-semibold text-foreground">{active.title}</p>
              <p className="text-xs text-muted-foreground">
                {active.channel}{active.air_date ? ` · ${active.air_date}` : ""}
              </p>
            </div>
          </div>
        )}

        {isAdmin && (showUpload || editingVideo) && (
          <VideoUploadForm
            video={editingVideo}
            characters={characters}
            onSaved={refreshAfterSave}
            onCancel={() => { setShowUpload(false); setEditingVideo(null); }}
          />
        )}

        {isAdmin && confirmDeleteId && (
          <div className="rounded-xl border border-destructive/40 bg-destructive/5 p-3 space-y-2">
            <p className="text-sm text-foreground">Remove this video from Digi TV?</p>
            <div className="flex gap-2">
              <Button size="sm" variant="ghost" className="flex-1 rounded-lg" onClick={() => setConfirmDeleteId(null)}>Cancel</Button>
              <Button size="sm" variant="destructive" className="flex-1 rounded-lg"
                onClick={() => removeVideo(videos.find((v) => v.id === confirmDeleteId))}>
                Remove
              </Button>
            </div>
          </div>
        )}

        {error && (
          <p className="text-xs text-destructive bg-destructive/10 border border-destructive/30 rounded-lg px-3 py-2">{error}</p>
        )}

        {loading ? (
          <div className="flex items-center justify-center py-10">
            <Loader2 className="w-5 h-5 animate-spin text-muted-foreground" />
          </div>
        ) : (
          <>
            <ProgramGuide
              programs={programs}
              generating={generating}
              onGenerate={generate}
              onPlay={(program) => { setActiveVideo(null); setActive(program); }}
            />
            <TelevisionVideoLibrary
              videos={videos}
              isAdmin={isAdmin}
              onPlay={playVideo}
              onEdit={(video) => { setShowUpload(false); setEditingVideo(video); }}
              onDelete={(video) => setConfirmDeleteId(video.id)}
              onTogglePublish={togglePublish}
              onRetryAnalysis={isAdmin ? retryAnalysis : undefined}
            />
            <PersonalVideosLibrary
              videos={personalVideos}
              loading={personalLoading}
              onChanged={async () => setPersonalVideos(await listPersonalVideos())}
            />
          </>
        )}
      </div>
    </div>
  );
}