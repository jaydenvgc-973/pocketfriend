import FollowDepartureModal from "@/components/scene/FollowDepartureModal";
import { useFollowedDeparture } from "@/hooks/useSceneFollow";

/**
 * FollowDepartureWatcher — asks whether the user wants to continue following a character who
 * has left for somewhere else on their own.
 *
 * The character's departure is not waiting on the answer. Continuing uses the app's existing
 * scene transition with the followed character's destination: nobody is relocated by it, and in
 * Watching mode the destination scene is opened as Watching, exactly as before.
 */
export default function FollowDepartureWatcher({ v }) {
  const { location, characters, followIds, observeMode, locationsData, handleNextSceneConfirm } = v || {};
  const { departure, dismiss } = useFollowedDeparture({ location, followIds, characters, locations: locationsData });

  const continueFollowing = () => {
    const target = departure;
    dismiss();
    if (!target?.accessible || !target.destinationId) return;
    handleNextSceneConfirm?.({
      destination: { id: target.destinationId, name: target.destinationName || "there" },
      // Following someone is not relocating them: nobody is moved by this transition.
      travelerIds: [],
      mode: observeMode ? "watch" : "travel",
    });
  };

  return <FollowDepartureModal departure={departure} onContinue={continueFollowing} onStay={dismiss} />;
}