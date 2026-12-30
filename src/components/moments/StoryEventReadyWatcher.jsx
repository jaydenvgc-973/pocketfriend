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
 * It is driven by the Story Event's own change subscription — the same
 * base44.entities.StoryEvent.subscribe() the Story Event viewer uses. Nothing here runs on a
 * timer, and no records are re-read on a schedule: a notice appears because the event itself
 * changed. One read on arrival catches events that reached their outcome while the app was
 * closed; after that, every notice comes from a change.
 *
 * Two outcomes are tracked separately, so acknowledging one never suppresses the other: an
 * event whose failure was acknowledged and then finished by hand still receives its completion
 * notice. Each event is recorded as notified only once its notice has actually been displayed.
 */

const READY_KEY = "story_event_ready_notified_v1";
const FAILED_KEY = "story_event_failed_notified_v1";

/**
 * A failure is announced only when the automatic recovery itself was exhausted. That is the
 * record the generation process writes when it stops after four recovery attempts that made no
 * progress; a failure from any other cause is not a confirmed recovery failure and is not
 * announced as one.
 */
const isExhaustedFailure = (event) =>
  event?.status === "failed"
  && String(event.generation_error || "").startsWith("Generation stopped after");

function readMap(key) {
  try {
    const raw = localStorage.getItem(key);
    return raw ? JSON.parse(raw) : {};
  } catch {
    return {};
  }
}

function writeMap(key, value) {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch {
    /* storage unavailable — the notice simply shows again next time */
  }
}

export default function StoryEventReadyWatcher() {
  // Notices waiting to be shown, oldest outcome first.
  const [queue, setQueue] = useState([]);
  const [viewing, setViewing] = useState(false);
  const [userEmail, setUserEmail] = useState(null);
  const ready = useRef(readMap(READY_KEY));
  const failed = useRef(readMap(FAILED_KEY));
  const queued = useRef(new Set());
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
    const key = `${kind}:${event.id}`;
    if (queued.current.has(key)) return;
    if ((kind === "ready" ? ready.current : failed.current)[event.id]) return;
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

  // The one read on arrival: every event that reached an outcome this account has not been told
  // about yet, whenever it happened. Its notice waits its turn in the queue.
  useEffect(() => {
    if (!userEmail) return;
    let cancelled = false;
    base44.entities.StoryEvent
      .filter({ owner_email: userEmail, status: { $in: ["complete", "failed"] } }, "updated_date", 200)
      .then((events) => {
        if (cancelled) return;
        (events || []).forEach((event) => announce(event));
      })
      .catch(() => {});
    return () => { cancelled = true; };
  }, [userEmail, announce]);

  // Every later notice comes from the event's own change subscription.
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

  /** This notice has been seen: it is recorded as notified only now, and the next one follows. */
  const dismiss = () => {
    setViewing(false);
    if (noticeEvent?.id) {
      const map = notice.kind === "ready" ? ready.current : failed.current;
      map[noticeEvent.id] = Date.now();
      writeMap(notice.kind === "ready" ? READY_KEY : FAILED_KEY, map);
      queued.current.delete(`${notice.kind}:${noticeEvent.id}`);
    }
    setQueue((current) => current.slice(1));
  };

  /**
   * Straight to the event itself: Moments opens on the event's own day with that event already
   * open, so its generated content and the existing manual recovery control are in front of the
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