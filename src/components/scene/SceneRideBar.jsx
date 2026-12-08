import React from "react";
import { Car } from "lucide-react";
import { carLabel } from "@/lib/ownerBelongings";
import { isNextStageBoarding, nextTransportStage } from "@/lib/sceneTransport";

/**
 * SceneRideBar — the one line that says the scene is currently a journey.
 *
 * It states what the scene is travelling in, and where it is headed, so the destination
 * chosen for the journey stays visible the whole way. A car ride ends through Arrive at
 * Destination in the strip. A journey by bus, train, taxi or plane also advances through
 * its own stages here — boarding first, then travelling — using the hub's existing zones.
 */
export default function SceneRideBar({ ride, onAdvance = null }) {
  if (!ride) return null;

  if (ride.transport) {
    const option = ride.transport;
    const stages = ride.stages || [];
    const index = ride.stageIndex || 0;
    const stage = stages[index] || null;
    const canAdvance = index < stages.length - 1;
    // Boarding means physically entering the vehicle. Advancing into an airport lobby, an
    // information desk or a boarding gate is ordinary progression and is never boarding.
    const boarding = isNextStageBoarding(ride);
    return (
      <div className="flex items-center gap-2 px-3 py-1.5 border-t border-border bg-primary/10 flex-shrink-0">
        <span className="text-sm leading-none">{option.emoji}</span>
        <span className="flex-1 min-w-0 text-[11px] text-foreground truncate">
          {option.label} from {ride.hubName || "the terminal"} → {ride.spaceLabel || ride.destination?.name}
          {stage ? ` · ${stage}` : ""}
        </span>
        {canAdvance && onAdvance && (
          <button
            onClick={onAdvance}
            title={boarding ? `Board the ${option.label.toLowerCase()} — ${nextTransportStage(ride)}` : `Continue to ${stages[index + 1]}`}
            className="text-[10px] px-2 py-1 rounded-lg bg-primary text-primary-foreground font-medium flex-shrink-0"
          >
            {boarding ? "Board" : "Continue"}
          </button>
        )}
      </div>
    );
  }

  const whose = ride.ownerType === "user" ? "your" : `${ride.ownerName}'s`;
  return (
    <div className="flex items-center gap-2 px-3 py-1.5 border-t border-border bg-primary/10 flex-shrink-0">
      <Car className="w-3.5 h-3.5 text-primary flex-shrink-0" />
      <span className="flex-1 min-w-0 text-[11px] text-foreground truncate">
        Riding in {whose} {carLabel(ride.car) || "car"} → {ride.spaceLabel || ride.destination?.name}
      </span>
    </div>
  );
}