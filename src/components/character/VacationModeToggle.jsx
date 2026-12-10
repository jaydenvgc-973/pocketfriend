import React, { useState, useMemo } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { base44 } from "@/api/base44Client";
import { Plane } from "lucide-react";
import VacationLocationConfig from "@/components/character/VacationLocationConfig";
import VacationRemaining from "@/components/character/VacationRemaining";

/**
 * VacationModeToggle
 *
 * ON  → character is temporarily exempt from mandatory work and school attendance.
 *       Existing work/school schedules and enrollment remain intact — only enforcement
 *       is skipped. The character remains free to travel and participate normally.
 *       When ON, the user can configure Vacation Locations (the authoritative
 *       autonomous destination set) and a Vacation Home (temporary sleep/return target).
 * OFF → exemption is gone; existing obligations resume normally through their
 *       existing behavior. Vacation Location and Vacation Home authority end.
 *       Nothing needs to be reconstructed because Vacation Mode never erases or
 *       replaces those obligations or the permanent home.
 */
export default function VacationModeToggle({ character }) {
  const queryClient = useQueryClient();
  const isOn = character?.vacation_mode === true;
  const [optimistic, setOptimistic] = useState(null);
  const displayOn = optimistic ?? isOn;

  const vacationLocationIds = useMemo(
    () => Array.isArray(character?.vacation_location_ids) ? character.vacation_location_ids : [],
    [character?.vacation_location_ids]
  );
  const vacationHomeId = character?.vacation_home_location_id || null;
  // The exact individual residence chosen inside that Vacation Home location (a hotel room
  // or apartment), when one was chosen. Empty means the location itself is the home.
  const vacationHomeUnitId = character?.vacation_home_unit_id || "";

  // The vacation home record itself, so the remaining time is read from the stay the app
  // already established there. One record, no extra collection.
  const { data: vacationHomeLocation = null } = useQuery({
    queryKey: ["locationReference", vacationHomeId],
    queryFn: () => base44.entities.LocationReference.get(vacationHomeId),
    enabled: !!vacationHomeId && displayOn,
  });

  const mutation = useMutation({
    mutationFn: async (next) => {
      await base44.entities.Character.update(character.id, { vacation_mode: next });
    },
    onMutate: async (next) => {
      setOptimistic(next);
      queryClient.setQueryData(["character", character.id], (prev) =>
        prev ? { ...prev, vacation_mode: next } : prev
      );
      if (character.owner_email) {
        queryClient.setQueryData(["characters", character.owner_email], (prev) => {
          if (!Array.isArray(prev)) return prev;
          return prev.map((c) => (c.id === character.id ? { ...c, vacation_mode: next } : c));
        });
      }
    },
    onError: () => {
      setOptimistic(isOn);
      queryClient.setQueryData(["character", character.id], (prev) =>
        prev ? { ...prev, vacation_mode: isOn } : prev
      );
      if (character.owner_email) {
        queryClient.setQueryData(["characters", character.owner_email], (prev) => {
          if (!Array.isArray(prev)) return prev;
          return prev.map((c) => (c.id === character.id ? { ...c, vacation_mode: isOn } : c));
        });
      }
    },
    onSettled: () => {
      setOptimistic(null);
      queryClient.invalidateQueries({ queryKey: ["character", character.id] });
      if (character.owner_email) {
        queryClient.invalidateQueries({ queryKey: ["characters", character.owner_email] });
      }
    },
  });

  const handleToggle = () => {
    mutation.mutate(!displayOn);
  };

  // ── Vacation Locations + Vacation Home mutations ──
  const updateVacationConfig = useMutation({
    mutationFn: async (payload) => {
      await base44.entities.Character.update(character.id, payload);
    },
    onSettled: () => {
      queryClient.invalidateQueries({ queryKey: ["character", character.id] });
      if (character.owner_email) {
        queryClient.invalidateQueries({ queryKey: ["characters", character.owner_email] });
      }
    },
  });

  const handleToggleLocation = async (locId) => {
    const current = new Set(vacationLocationIds);
    if (current.has(locId)) {
      current.delete(locId);
    } else {
      current.add(locId);
    }
    const nextIds = Array.from(current);
    // If removing the current vacation home, clear it
    const nextHome = nextIds.includes(vacationHomeId) ? vacationHomeId : null;
    updateVacationConfig.mutate({
      vacation_location_ids: nextIds,
      vacation_home_location_id: nextHome,
      vacation_home_unit_id: nextHome ? vacationHomeUnitId : "",
    });
  };

  // Choosing the home saves the exact residence with it — a hotel room is the home, not
  // the hotel around it. Choosing the location itself clears any previous residence.
  const handleSetVacationHome = async (locId, unitId = "") => {
    updateVacationConfig.mutate({
      vacation_home_location_id: locId,
      vacation_home_unit_id: unitId || "",
    });
  };

  return (
    <div className="bg-card border border-border rounded-2xl p-4 space-y-3">
      <div className="flex items-start justify-between gap-3">
        <div className="flex-1 min-w-0">
          <div className="flex items-center gap-2">
            <Plane className="w-4 h-4 text-primary flex-shrink-0" />
            <p className="text-xs font-medium text-foreground">Vacation Mode</p>
          </div>
          <p className="text-xs text-muted-foreground mt-1 leading-relaxed">
            {displayOn
              ? "On — temporarily exempt from work and school attendance. Schedules stay intact; switching off resumes normal obligations."
              : "Off — work and school obligations operate normally. Turn on to temporarily exempt this character from attendance."}
          </p>
        </div>
        <button
          onClick={handleToggle}
          disabled={mutation.isPending}
          role="switch"
          aria-checked={displayOn}
          className={`relative inline-flex h-6 w-11 flex-shrink-0 items-center rounded-full transition-colors disabled:opacity-50 ${
            displayOn ? "bg-primary" : "bg-secondary border border-border"
          }`}
        >
          <span
            className={`inline-block h-4 w-4 transform rounded-full bg-white shadow transition-transform ${
              displayOn ? "translate-x-6" : "translate-x-1"
            }`}
          />
        </button>
      </div>

      {displayOn && (
        <VacationRemaining character={character} location={vacationHomeLocation} />
      )}

      {displayOn && (
        <VacationLocationConfig
          character={character}
          vacationLocationIds={vacationLocationIds}
          vacationHomeId={vacationHomeId}
          vacationHomeUnitId={vacationHomeUnitId}
          onToggleLocation={handleToggleLocation}
          onSetVacationHome={handleSetVacationHome}
          isUpdating={updateVacationConfig.isPending}
        />
      )}
    </div>
  );
}