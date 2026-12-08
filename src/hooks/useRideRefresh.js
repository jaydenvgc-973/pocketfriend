import { useCallback } from "react";
import { rideViewForAction } from "@/lib/sceneRide";
import { sceneRideImageRequest } from "@/lib/sceneTransport";

/**
 * useRideRefresh — the top Scenes picture's Refresh, as it behaves during a ride.
 *
 * Refreshing never leaves the car. While a ride is active the scene IS the inside of the
 * vehicle, so the picture is redrawn from that same vehicle's own references, the same
 * seating and the same authoritative hour — never the room the car is parked outside of and
 * never the destination.
 *
 * The camera follows who is actually in the car: the front cabin, the driver's side, the
 * passenger's side or the rear seats. Refreshing therefore uses the vehicle's whole set of
 * references from the perspective the occupants call for, instead of forcing everyone into
 * one fixed composition. With no ride, the existing space picture refresh is used unchanged.
 */
export function useRideRefresh({ ride, generateSceneImage, refreshImage, sceneBase }) {
  return useCallback(() => {
    if (!ride) return refreshImage();

    const riderIds = (ride.riders || []).map((r) => r.id).filter(Boolean);
    const actionId = null;
    const view = rideViewForAction({ actionId, actorIds: riderIds, seating: ride.seating });
    const shot = { view, visibleIds: riderIds, stopped: false, action: null };

    // A journey by bus, train, taxi or plane is redrawn in the stage the riders are actually
    // in — the lobby stays the lobby, the boarded aircraft stays the aircraft. The previous
    // picture is never evidence of where they are.
    return generateSceneImage({
      ...sceneBase,
      strictCastOnly: true,
      supersede: true,
      ...sceneRideImageRequest(ride, shot),
    });
  }, [ride, generateSceneImage, refreshImage, sceneBase]);
}