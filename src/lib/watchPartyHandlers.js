import { buildVideoAwarenessContext } from "@/lib/televisionVideoAwareness";

/**
 * The watch party's own handlers, kept together.
 *
 * They are the same behaviour the scene has always had — the party starting, the analysis
 * arriving, the party ending — plus one addition: while a Digi TV video plays, what the
 * characters know of it is rebuilt from the position actually reached. The understanding is
 * stored with the second each observation was taken at, so a character at forty seconds knows
 * forty seconds of it and nothing after. An unchanged answer returns the previous state, so
 * nothing re-renders between moments.
 */
export function createWatchPartyHandlers({ setWatchContext, setMessages, displayName, observeMode, observeCast }) {
  const note = (content) => setMessages((prev) => [
    ...prev,
    { id: Date.now().toString(), sender: "narrative", content, timestamp: new Date().toISOString() },
  ]);

  return {
    onWatchStarted: (ctx) => {
      setWatchContext(ctx);
      const who = observeMode ? (observeCast.map((c) => c.name).join(" and ") || "They") : displayName;
      note(`${who} started watching${ctx.title ? ` "${ctx.title}"` : " a video"} together${observeMode ? "" : " with everyone"}.`);
    },
    onWatchAnalysisComplete: ({ linkAnalysisContext, linkData, title }) => {
      setWatchContext((prev) => ({ ...prev, linkAnalysisContext, title: title || prev?.title }));
      if (linkData?.title && !title) note(`Now playing: ${linkData.title}.`);
    },
    onWatchPosition: (position) => setWatchContext((prev) => {
      if (!prev?.televisionVideo) return prev;
      const next = buildVideoAwarenessContext(prev.televisionVideo, position);
      return next === prev.linkAnalysisContext ? prev : { ...prev, linkAnalysisContext: next };
    }),
    onWatchStopped: () => {
      setWatchContext(null);
      note("The watch party ended.");
    },
  };
}