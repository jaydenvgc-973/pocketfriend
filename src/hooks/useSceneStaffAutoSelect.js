import { useEffect, useRef } from "react";

/**
 * ONE TEMPORARY STAFF MEMBER IS ALREADY IN THE MOMENT — in the space where that staff
 * belongs.
 *
 * The established temporary staff mechanism already says which roles a venue needs; one
 * member of that staff is selected through the same Who's Here selection the user uses, so
 * a bar opens with its bartender there, a grocery with its cashier and a hotel's lobby with
 * its receptionist.
 *
 * A living space gets none. A hotel's employee, a building's worker or a city's NPC is not
 * inside someone's room, suite or apartment because their workplace or World contains it.
 * Moving from a public area into a residence releases the staff member this hook selected,
 * so nobody arrives in a home by association. A person the user deliberately removes is
 * never put back, and anyone the user selects themselves is never touched.
 */
export function useSceneStaffAutoSelect({
  locationId,
  spaceId = null,
  allPossibleNpcs = [],
  isResidentialSpace = false,
  setSelectedNpcIds = () => {},
}) {
  const selectedSpaceRef = useRef(null);
  const autoSelectedIdRef = useRef(null);
  const staffManualDeselectRef = useRef(new Set());

  useEffect(() => {
    if (!locationId) return;
    // The SPACE decides it, not just the property: the lobby and the room above it are two
    // different places even though they share a location id.
    const spaceKey = `${locationId}|${spaceId || ""}`;
    if (selectedSpaceRef.current === spaceKey) return;
    selectedSpaceRef.current = spaceKey;
    const previousId = autoSelectedIdRef.current;
    const pick = isResidentialSpace
      ? null
      : (allPossibleNpcs || []).find((n) => n?.isNpc === true && n.npcType === "staff"
        && !staffManualDeselectRef.current.has(n.id));
    autoSelectedIdRef.current = pick?.id || null;
    setSelectedNpcIds((prev) => {
      const list = Array.isArray(prev) ? prev : [];
      const released = previousId && previousId !== pick?.id && !staffManualDeselectRef.current.has(previousId)
        ? list.filter((id) => id !== previousId)
        : list;
      if (!pick?.id || released.includes(pick.id)) return released;
      return [...released, pick.id];
    });
  }, [locationId, spaceId, isResidentialSpace, allPossibleNpcs.length]);

  return { staffManualDeselectRef };
}