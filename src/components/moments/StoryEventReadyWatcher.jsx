import { useCallback, useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { useNavigate } from "react-router-dom";
import { base44 } from "@/api/base44Client";
import { Button } from "@/components/ui/button";
import { X, Star, AlertTriangle } from "lucide-react";
import StoryEventReadyModal from "./StoryEventReadyModal";
import { recordMomentActivity } from "@/lib/momentActivity";

/**
 * StoryEventReadyWatcher — "Your Story Event Is Ready!" and "Your Story Event Could Not Be
 * Completed".
 *
 * A Story Event generates on its own, and it can also stop on its own: when its automatic
 * recovery has genuinely been exhausted, the generation process records that outcome on the
 * event. This notices either outcome, on whatever page the account happens to be on, and shows
 * the matching notice over the current page.
 *
 * HISTORY: only the five most recent outcomes of this account are read when the watcher starts,
 * and the limit is applied by the query itself — never by fetching more and reducing afterwards,
 * and never by reaching further back to fill a gap left by an acknowledged notice. Those five are
 * then shown oldest first.
 *
 * ACKNOWLEDGMENT lives on the event record, in this account's own data: the moment a notice has
 * actually been displayed, that outcome's timestamp is written to the event. It therefore survives
 * refreshes, restarts, sign-outs, other browsers, other devices and cleared browser storage.
 *
 * LIVE: a newly completed or newly failed event is never subject to the five-event history limit.
 * It arrives through the event's own change subscription, the same
 * base44.entities.StoryEvent.subscribe() the viewer uses. Nothing here runs on a timer.
 */

const HISTORY_LIMIT = 5;

// Existing acknowledgments were kept in browser storage before they belonged to the account.
// They are read once and written onto the matching event record, so nothing acknowledged before
// this correction is shown again.
const LEGACY_READY_KEY = "story_event_ready_notified_v1";
const LEGACY_FAILED_KEY = "story_event_failed_notified_v1";

/**
 * A failure is announced only when the automatic recovery itself was exhausted. That is the
 * record the generation process writes when it stops after four recovery attempts that made no
 * progress; a failure from any other cause is not a confirmed recovery failure.
 */
const isExhaustedFailure = (event) =>
  event?.status === "failed"
  && String(event.generation_error || "").startsWith("Generation stopped after");

const ackField = (kind) => (kind === "ready" ? "ready_notified_at" : "failed_notified_at");

function readLegacy(key) {
  try {
    const raw = localStorage.getItem(key);
    return raw ? JSON.parse(raw) : {};
  } catch {
    return {};
  }
}

export default function StoryEventReadyWatcher() {
  // Notices waiting to be shown, oldest outcome first.
  const [queue, setQueue] = useState([]);
  const [viewing, setViewing] = useState(false);
  const [userEmail, setUserEmail] = useState(null);
  const queued = useRef(new Set());
  const legacy = useRef({
    ready: readLegacy(LEGACY_READY_KEY),
    failed: readLegacy(LEGACY_FAILED_KEY),
  });
  const navigate = useNavigate();

  useEffect(() => {
    base44.auth.me()
      .then((me) => setUserEmail(me?.email || null))
      .catch(() => setUserEmail(null));
  }, []);

  /** Queue one event's notice. Only a completed event is completion credit for Moments. */
  const announce = useCallback((event) => {
    if (!event?.id) return;
    const kind = event.status === "complete"
      ? "ready"
      : isExhaustedFailure(event) ? "failed" : null;
    if (!kind) return;
    // Already displayed for this account: never shown again.
    if (event[ackField(kind)]) return;
    const key = `${kind}:${event.id}`;
    if (queued.current.has(key)) return;
    queued.current.add(key);
    if (kind === "ready") {
      recordMomentActivity("story_event_completed", {
        subjectId: event.id,
        dedupKey: `story_event_completed::${event.id}`,
        meta: { title: event.title || null },
      });
    }
    setQueue((current) => [...current, { kind, event }]);
  }, []);

  /**
   * The five most recent outcomes, read once on arrival. The query itself carries the limit, so
   * only those five records are ever fetched. Acknowledged outcomes are excluded afterwards —
   * an excluded one is simply not shown, and no older record is retrieved in its place.
   */
  useEffect(() => {
    if (!userEmail) return;
    let cancelled = false;
    base44.entities.StoryEvent
      .filter(
        { owner_email: userEmail, status: { $in: ["complete", "failed"] } },
        "-updated_date",
        HISTORY_LIMIT,
      )
      .then(async (events) => {
        if (cancelled) return;
        // Oldest of the five first, so the account reads them in the order they happened.
        const five = [...(events || [])].reverse();
        for (const event of five) {
          const kind = event.status === "complete"
            ? "ready"
            : isExhaustedFailure(event) ? "failed" : null;
          if (!kind) continue;
          if (event[ackField(kind)]) continue;
          // An acknowledgment made before this correction is carried onto the account instead
          // of being shown again.
          if (legacy.current[kind][event.id]) {
            await base44.entities.StoryEvent
              .update(event.id, { [ackField(kind)]: new Date(legacy.current[kind][event.id]).toISOString() })
              .catch(() => {});
            continue;
          }
          announce(event);
        }
      })
      .catch(() => {});
    return () => { cancelled = true; };
  }, [userEmail, announce]);

  // Every live notice comes from the event's own change subscription.
  useEffect(() => {
    if (!userEmail) return;
    const unsubscribe = base44.entities.StoryEvent.subscribe((change) => {
      const event = change?.data;
      if (!event?.id) return;
      if (event.owner_email && event.owner_email !== userEmail) return;
      if (event.status !== "complete" && event.status !== "failed") return;
      announce(event);
    });
    return unsubscribe;
  }, [userEmail, announce]);

  const notice = queue[0] || null;
  const noticeEvent = notice?.event || null;

  /**
   * This notice has been seen. It is written to the event record only now — never when the
   * record was merely retrieved or queued — so it is acknowledged for this account everywhere.
   */
  const dismiss = () => {
    setViewing(false);
    if (noticeEvent?.id) {
      base44.entities.StoryEvent
        .update(noticeEvent.id, { [ackField(notice.kind)]: new Date().toISOString() })
        .catch(() => {});
      queued.current.delete(`${notice.kind}:${noticeEvent.id}`);
    }
    setQueue((current) => current.slice(1));
  };

  /**
   * Straight to the event itself: Moments opens on the event's own day with that event already
   * open, so its generated content and the existing Retry Remaining control are in front of the
   * account without anything to search for.
   */
  const goToEvent = () => {
    const id = noticeEvent?.id;
    const date = noticeEvent?.event_date || "";
    dismiss();
    if (id) navigate(`/moments?storyEventId=${encodeURIComponent(id)}${date ? `&storyEventDate=${encodeURIComponent(date)}` : ""}`);
  };

  if (!noticeEvent) return null;

  if (viewing && notice.kind === "ready") {
    return (
      <StoryEventReadyModal
        eventId={noticeEvent.id}
        title={noticeEvent.title}
        onClose={dismiss}
      />
    );
  }

  return createPortal(
    <div className="fixed inset-0 z-[120] flex items-center justify-center p-4 bg-black/70">
      <div className="w-full max-w-sm bg-card border border-primary/30 rounded-3xl overflow-hidden shadow-2xl">
        <div className="relative px-5 pt-6 pb-4 text-center bg-gradient-to-b from-primary/15 to-transparent">
          <button
            onClick={dismiss}
            aria-label="Close"
            className="absolute top-3 right-3 p-2 min-h-11 min-w-11 rounded-lg text-muted-foreground hover:text-foreground hover:bg-secondary flex items-center justify-center"
          >
            <X className="w-4 h-4" />
          </button>
          <div className="w-12 h-12 mx-auto rounded-2xl bg-primary/20 flex items-center justify-center mb-3">
            {notice.kind === "ready"
              ? <Star className="w-6 h-6 text-primary" />
              : <AlertTriangle className="w-6 h-6 text-primary" />}
          </div>
          <h2 className="text-base font-bold text-foreground">
            {notice.kind === "ready" ? "Your Story Event Is Ready!" : "Your Story Event Could Not Be Completed"}
          </h2>
          <p className="text-sm font-semibold text-primary mt-1 break-words">{noticeEvent.title}</p>
        </div>

        <p className="px-5 pb-5 text-xs text-muted-foreground text-center leading-relaxed">
          {notice.kind === "ready"
            ? "Your Story Event is complete and available to read. You can also find it in the calendar on your Moments page."
            : "Your Story Event could not finish generating after multiple automatic attempts. Your progress has been saved. You can open the Story Event and generate the remaining items."}
        </p>

        <div className="px-5 pb-5 flex gap-2">
          {notice.kind === "ready" ? (
            <>
              <Button onClick={() => setViewing(true)} className="flex-1 rounded-xl">View Now</Button>
              <Button onClick={dismiss} variant="secondary" className="flex-1 rounded-xl">View Later</Button>
            </>
          ) : (
            <>
              <Button onClick={goToEvent} className="flex-1 rounded-xl">Go to Story Event</Button>
              <Button onClick={dismiss} variant="secondary" className="flex-1 rounded-xl">View Later</Button>
            </>
          )}
        </div>
      </div>
    </div>,
    document.body,
  );
}