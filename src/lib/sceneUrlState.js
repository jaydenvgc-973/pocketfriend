/**
 * sceneUrlState — the scene's own identity, read from the URL the visit already carries.
 *
 * A scene is opened for one place, one space of it, one cast, and one way of being there.
 * Nothing here decides presence, moves anyone, or writes anything: it only reads the
 * parameters the existing travel and transition paths already set.
 */

/** Each traveling companion's own resolved location when they were chosen for this trip. */
export function parseTravelOrigins(raw) {
  const map = {};
  String(raw || "").split(",").filter(Boolean).forEach((pair) => {
    const [id, originId] = pair.split(":");
    if (id && originId) map[id] = originId;
  });
  return map;
}

/** The place, space and cast a scene opens with. */
export function readSceneUrlState(search) {
  const params = new URLSearchParams(search || "");
  return {
    locationId: params.get("locationId"),
    characterIds: (params.get("characterIds") || "").split(",").filter(Boolean),
    initialZoneName: params.get("zoneName") || null,
    initialEnvironmentId: params.get("environmentId") || null,
    // The apartment of a multi-dwelling residence the user entered. It selects the
    // residential space inside the building — zones stay shared across units.
    initialUnitId: params.get("unitId") || null,
    isObserveRequested: params.get("observe") === "1",
    // The people who arrived under Stay With Me keep that instruction in this scene.
    stayWithMeIds: (params.get("stayWithMe") || "").split(",").filter(Boolean),
    travelOrigins: parseTravelOrigins(params.get("originLocations")),
  };
}