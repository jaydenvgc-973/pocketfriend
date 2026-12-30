import { Component } from "react";
import { createPortal } from "react-dom";
import { X, AlertCircle } from "lucide-react";
import { Button } from "@/components/ui/button";
import StoryEventViewer from "./StoryEventViewer";

/**
 * StoryEventReadyModal — the whole Story Event, read over the page the account is on.
 *
 * It is one self-contained overlay: a header with the event's name and a close control, and the
 * event's own existing presentation beneath it, scrolling inside itself. The page underneath is
 * never navigated, unmounted or replaced, so closing returns the account to exactly what it was
 * doing.
 *
 * The presentation is wrapped in its own boundary: if drawing the event ever fails, the modal
 * says so and offers to try again, instead of leaving an empty screen.
 */
class ViewerBoundary extends Component {
  constructor(props) {
    super(props);
    this.state = { failed: false };
  }

  static getDerivedStateFromError() {
    return { failed: true };
  }

  componentDidCatch(error) {
    console.warn("[StoryEventReadyModal] the event could not be drawn:", error?.message);
  }

  render() {
    if (this.state.failed) {
      return (
        <div className="rounded-xl border border-border bg-card p-4 space-y-3 text-center">
          <AlertCircle className="w-5 h-5 text-amber-400 mx-auto" />
          <p className="text-sm font-medium text-foreground">This story could not be opened just now.</p>
          <p className="text-xs text-muted-foreground">
            The event itself is complete and saved. Try opening it again.
          </p>
          <Button
            size="sm"
            variant="secondary"
            className="rounded-xl"
            onClick={() => this.setState({ failed: false })}
          >
            Try again
          </Button>
        </div>
      );
    }
    return this.props.children;
  }
}

export default function StoryEventReadyModal({ eventId, title, onClose }) {
  return createPortal(
    <div className="fixed inset-0 z-[130] flex flex-col bg-background">
      <div
        className="flex items-center justify-between gap-3 px-4 pb-3 border-b border-border flex-shrink-0"
        style={{ paddingTop: "max(0.75rem, calc(0.75rem + env(safe-area-inset-top)))" }}
      >
        <span className="text-sm font-semibold text-foreground truncate">{title || "Story Event"}</span>
        <button
          onClick={onClose}
          aria-label="Close story event"
          className="p-2 min-h-11 min-w-11 rounded-lg text-muted-foreground hover:text-foreground hover:bg-secondary flex items-center justify-center"
        >
          <X className="w-4 h-4" />
        </button>
      </div>
      <div className="flex-1 overflow-y-auto overscroll-contain px-4 py-4">
        <ViewerBoundary>
          <StoryEventViewer eventId={eventId} />
        </ViewerBoundary>
      </div>
    </div>,
    document.body,
  );
}