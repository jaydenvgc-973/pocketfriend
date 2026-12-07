import React, { useEffect, useMemo, useState } from "react";
import { base44 } from "@/api/base44Client";
import { MapPin, Home, Check, X, Building2, DoorOpen } from "lucide-react";
import { useStableLocationReferences } from "@/hooks/useStableLocationReferences";
import { sortWorldsByName, withoutWorlds, isWorldLocation } from "@/lib/worlds";
import { getResidentialUnits } from "@/lib/residentialUnits";
import { getLocationWorkplaces } from "@/lib/locationWorkspaces";
import { isResidenceLocked } from "@/lib/residenceAssignmentLock";
import { isDestinationLocation } from "@/lib/destinationTransport";

/**
 * VacationLocationConfig
 *
 * The existing Vacation Mode location configuration, unchanged in what it writes:
 *   vacation_location_ids      the authoritative autonomous destination set
 *   vacation_home_location_id  the temporary sleep / return-home target
 *   vacation_home_unit_id      the exact individual residence inside that target
 *
 * LOCATIONS COME FROM THE APP'S EXISTING ACCESSIBLE SET — every location this account can
 * already reach through the established ownership and sharing rules (its own locations and
 * every shared location, Worlds and Destinations included). Nothing is added, exposed or
 * re-shared here.
 *
 * HIERARCHY comes from the relationships Places already stores: a World or property holds
 * its workspaces, residences and environments on its own record. Those spaces are shown
 * directly beneath the place they belong to; no record is renamed, re-parented or merged.
 *
 * VISIT ELIGIBILITY IS NOT SLEEP ELIGIBILITY. Selecting a place makes it available for
 * vacation visits. Only places the established sleep-eligibility rule already allows may be
 * a Vacation Home, and a World selection never makes its rooms sleep-eligible.
 */

// Matches the established sleep-eligibility rule (VALID_SLEEP_CATEGORIES in
// enforceCharacterLocationPresence, plus a residential/community environment).
const SLEEP_ELIGIBLE_CATEGORIES = new Set(["home", "hotel", "shelter", "generic", "jail_prison", "transportation"]);
const SLEEP_PERMITTING_ENV_TYPES = new Set(["residential", "community"]);

export function isSleepEligibleLocation(loc) {
  if (!loc) return false;
  if (SLEEP_ELIGIBLE_CATEGORIES.has(loc.category)) return true;
  if (Array.isArray(loc.environments)) {
    return loc.environments.some((env) => SLEEP_PERMITTING_ENV_TYPES.has(env.type));
  }
  return false;
}

/** The spaces this place already holds on its own record — never a separate location. */
function spacesOf(location) {
  if (!location) return [];
  return [
    ...getResidentialUnits(location).map((u) => ({ kind: "residence", id: u.unit_id, name: u.unit_name, unit: u })),
    ...getLocationWorkplaces(location).map((w) => ({ kind: "workspace", id: w.workplace_id, name: w.name })),
    ...(location.environments || [])
      .filter((e) => e?.id && e?.name)
      .map((e) => ({ kind: "environment", id: e.id, name: e.name })),
  ];
}

const byName = (a, b) => String(a?.name || "").localeCompare(String(b?.name || ""), undefined, { sensitivity: "base" });

const SPACE_ICON = {
  residence: Home,
  workspace: Building2,
  environment: DoorOpen,
};

export default function VacationLocationConfig({
  character,
  vacationLocationIds,
  vacationHomeId,
  vacationHomeUnitId,
  onToggleLocation,
  onSetVacationHome,
  isUpdating,
}) {
  const [showPicker, setShowPicker] = useState(false);
  const [email, setEmail] = useState(null);

  useEffect(() => {
    let cancelled = false;
    base44.auth.me()
      .then((me) => { if (!cancelled) setEmail(me?.email || null); })
      .catch(() => {});
    return () => { cancelled = true; };
  }, []);

  // The same accessible location list Home, Travel and Places already read: this account's
  // own locations plus every shared location, regardless of which account owns it.
  const { locationsData = [], isLoading } = useStableLocationReferences(email);
  const locations = locationsData || [];

  const worlds = useMemo(() => sortWorldsByName(locations), [locations]);
  const others = useMemo(() => withoutWorlds([...locations]).sort(byName), [locations]);

  const selectedLocations = locations.filter((l) => vacationLocationIds.includes(l.id));
  const vacationHomeLocation = locations.find((l) => l.id === vacationHomeId) || null;
  const homeSpace = vacationHomeLocation
    ? spacesOf(vacationHomeLocation).find((s) => s.id === vacationHomeUnitId) || null
    : null;

  const selectedIds = new Set(vacationLocationIds);

  const renderSpace = (space, location) => {
    const Icon = SPACE_ICON[space.kind] || DoorOpen;
    const locked = space.kind === "residence" && isResidenceLocked(location?.resident_housing_context, space.unit?.unit_id);
    return (
      <div key={`${location.id}:${space.kind}:${space.id}`} className="flex items-center gap-1.5 pl-7 pr-2 py-0.5">
        <Icon className="w-3 h-3 text-muted-foreground/60 flex-shrink-0" />
        <span className="text-[11px] text-muted-foreground truncate">{space.name}</span>
        {locked && <span className="text-[9px] text-amber-400 flex-shrink-0">locked</span>}
      </div>
    );
  };

  const renderLocation = (loc) => {
    const isSelected = selectedIds.has(loc.id);
    const spaces = spacesOf(loc);
    const badges = [];
    if (isWorldLocation(loc)) badges.push("World");
    if (isDestinationLocation(loc)) badges.push("Destination");
    if (loc.scope === "shared") badges.push("Shared");
    return (
      <div key={loc.id}>
        <button
          onClick={() => onToggleLocation(loc.id)}
          disabled={isUpdating}
          className={`w-full flex items-center justify-between text-left px-2 py-1.5 rounded-md transition-colors ${
            isSelected ? "bg-primary/10" : "hover:bg-secondary"
          }`}
        >
          <div className="flex items-center gap-2 min-w-0">
            <span className="text-xs text-foreground truncate">{loc.name}</span>
            {badges.map((b) => (
              <span key={b} className="text-[9px] text-muted-foreground border border-border rounded px-1 flex-shrink-0">{b}</span>
            ))}
            {!isWorldLocation(loc) && (
              <span className="text-[10px] text-muted-foreground flex-shrink-0">({loc.category})</span>
            )}
          </div>
          {isSelected && <Check className="w-3.5 h-3.5 text-primary flex-shrink-0" />}
        </button>
        {spaces.map((space) => renderSpace(space, loc))}
      </div>
    );
  };

  return (
    <div className="border-t border-border pt-3 space-y-3">
      {/* Vacation Locations */}
      <div>
        <div className="flex items-center justify-between mb-1.5">
          <p className="text-xs font-medium text-foreground flex items-center gap-1.5">
            <MapPin className="w-3.5 h-3.5 text-primary" />
            Vacation Locations
          </p>
          <button onClick={() => setShowPicker((s) => !s)} className="text-xs text-primary hover:underline">
            {showPicker ? "Done" : "Manage"}
          </button>
        </div>
        <p className="text-[11px] text-muted-foreground leading-relaxed mb-2">
          While Vacation Mode is ON, autonomous travel is restricted to these locations. The permanent home is not eligible unless included here. Selecting a World covers the places inside it; a specific place can be chosen on its own instead.
        </p>

        {selectedLocations.length === 0 && !showPicker && (
          <p className="text-xs text-muted-foreground italic">No vacation locations selected yet.</p>
        )}

        <div className="space-y-1.5">
          {selectedLocations.map((loc) => (
            <div key={loc.id} className="flex items-center justify-between bg-secondary/50 rounded-lg px-2.5 py-1.5">
              <div className="flex items-center gap-2 min-w-0">
                <MapPin className="w-3 h-3 text-muted-foreground flex-shrink-0" />
                <span className="text-xs text-foreground truncate">{loc.name}</span>
                {vacationHomeId === loc.id && (
                  <span className="text-[10px] text-primary font-medium flex-shrink-0">
                    ★ Home{homeSpace ? ` · ${homeSpace.name}` : ""}
                  </span>
                )}
              </div>
              <button
                onClick={() => onToggleLocation(loc.id)}
                disabled={isUpdating}
                className="text-muted-foreground hover:text-destructive flex-shrink-0"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
          ))}
        </div>

        {showPicker && (
          <div className="mt-2 border border-border rounded-lg p-2 max-h-72 overflow-y-auto space-y-1">
            {isLoading && <p className="text-xs text-muted-foreground text-center py-2">Loading...</p>}
            {!isLoading && locations.length === 0 && (
              <p className="text-xs text-muted-foreground text-center py-2">No locations found.</p>
            )}

            {worlds.length > 0 && (
              <>
                <p className="text-[10px] uppercase tracking-wider text-muted-foreground px-1 pt-1">Worlds</p>
                {worlds.map(renderLocation)}
              </>
            )}
            {others.length > 0 && (
              <>
                <p className="text-[10px] uppercase tracking-wider text-muted-foreground px-1 pt-2">Locations</p>
                {others.map(renderLocation)}
              </>
            )}
          </div>
        )}
      </div>

      {/* Vacation Home */}
      {vacationLocationIds.length > 0 && (
        <div className="border-t border-border pt-2">
          <p className="text-xs font-medium text-foreground flex items-center gap-1.5 mb-1.5">
            <Home className="w-3.5 h-3.5 text-primary" />
            Vacation Home
          </p>
          <p className="text-[11px] text-muted-foreground leading-relaxed mb-2">
            Temporary sleep/return target while Vacation Mode is ON. Only a selected location the app's existing sleep eligibility allows may be chosen. Inside a place with individual residences, choose the exact residence — a hotel room or apartment — rather than the property as a whole.
          </p>
          <div className="space-y-1">
            {selectedLocations.map((loc) => {
              const sleepEligible = isSleepEligibleLocation(loc);
              const isCurrentHome = vacationHomeId === loc.id && !vacationHomeUnitId;
              const residences = sleepEligible ? getResidentialUnits(loc) : [];
              return (
                <div key={loc.id}>
                  <button
                    onClick={() => sleepEligible && onSetVacationHome(loc.id, "")}
                    disabled={!sleepEligible || isUpdating}
                    className={`w-full flex items-center justify-between text-left px-2.5 py-1.5 rounded-lg transition-colors ${
                      isCurrentHome ? "bg-primary/15 border border-primary/30" : "bg-secondary/50 hover:bg-secondary"
                    } ${!sleepEligible ? "opacity-50 cursor-not-allowed" : ""}`}
                  >
                    <div className="flex items-center gap-2 min-w-0">
                      <Home className="w-3 h-3 text-muted-foreground flex-shrink-0" />
                      <span className="text-xs text-foreground truncate">{loc.name}</span>
                      {!sleepEligible && (
                        <span className="text-[10px] text-muted-foreground flex-shrink-0">(not sleep-eligible)</span>
                      )}
                    </div>
                    {isCurrentHome && <Check className="w-3.5 h-3.5 text-primary flex-shrink-0" />}
                  </button>

                  {/* The individual residences of this place, so the exact accommodation is
                      the Vacation Home rather than the property around it. */}
                  {residences.map((unit) => {
                    const locked = isResidenceLocked(loc.resident_housing_context, unit.unit_id);
                    const alreadyLivesHere = (unit.occupant_character_ids || []).includes(character?.id);
                    const blocked = locked && !alreadyLivesHere;
                    const isCurrentUnit = vacationHomeId === loc.id && vacationHomeUnitId === unit.unit_id;
                    return (
                      <button
                        key={unit.unit_id}
                        onClick={() => !blocked && onSetVacationHome(loc.id, unit.unit_id)}
                        disabled={blocked || isUpdating}
                        className={`w-full flex items-center justify-between text-left pl-6 pr-2.5 py-1 rounded-lg transition-colors ${
                          isCurrentUnit ? "bg-primary/15 border border-primary/30" : "hover:bg-secondary"
                        } ${blocked ? "opacity-50 cursor-not-allowed" : ""}`}
                      >
                        <div className="flex items-center gap-2 min-w-0">
                          <DoorOpen className="w-3 h-3 text-muted-foreground flex-shrink-0" />
                          <span className="text-[11px] text-foreground truncate">{unit.unit_name}</span>
                          {blocked && (
                            <span className="text-[9px] text-amber-400 flex-shrink-0">locked</span>
                          )}
                        </div>
                        {isCurrentUnit && <Check className="w-3.5 h-3.5 text-primary flex-shrink-0" />}
                      </button>
                    );
                  })}
                </div>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
}