import { useMemo, useState } from "react";
import { Home, Clock, Tent, MapPin, Check, Search, ChevronRight, Users } from "lucide-react";

/**
 * HousingMovePicker — the Move To stage of Log Housing Change.
 *
 * Two independent halves, never one merged choice:
 *   Top    — the character's housing circumstances (stably housed / unstably housed / unhoused).
 *   Bottom — where they will live or stay (none, unknown, or an eligible real place).
 *
 * A resolved location no longer decides the classification, and the classification never
 * hides the location list: a character may be homeless with a resolved place, or stably
 * housed at a place whose exact dwelling is a rabbit hole.
 */

export const HOUSING_CLASSES = [
  { value: "stable", label: "Stably Housed", hint: "Established home, apartment, dorm room or unit", Icon: Home },
  { value: "unstable", label: "Unstably Housed", hint: "Temporary or insecure — staying with someone, a hotel", Icon: Clock },
  { value: "unhoused", label: "Unhoused / Homeless", hint: "No adequate housing, even if a place is assigned", Icon: Tent },
];

// Venues that can never be a moving destination, whatever rooms they contain.
const NEVER_ELIGIBLE = new Set(["medical", "jail_prison"]);
// Categories that never hold a living arrangement unless the place carries real ones.
const NOT_LIVING = new Set([
  "workplace", "food_drink", "business", "grocery", "gym",
  "education", "school", "religion", "government", "transportation",
]);

export const SPECIAL_LOCATIONS = [
  { value: "__none__", name: "No Location / None", desc: "Clear home fields, no fixed residence", Icon: MapPin },
  { value: "__homeless__", name: "Homeless / No fixed residence", desc: "Unhoused, no place assigned", Icon: Tent },
  { value: "__unknown__", name: "Unknown", desc: "Housing unknown / rabbit hole", Icon: MapPin },
];

function unitsOf(loc) {
  return Array.isArray(loc?.residential_units) ? loc.residential_units : [];
}
function environmentsOf(loc) {
  return Array.isArray(loc?.environments) ? loc.environments : [];
}

/** A place is offered only when it can actually hold a living arrangement. */
export function isEligibleDestination(loc) {
  if (!loc) return false;
  if (loc.is_confinement_facility) return false;
  if (NEVER_ELIGIBLE.has(loc.category)) return false;
  if (unitsOf(loc).length > 0 || environmentsOf(loc).length > 0) return true;
  return !NOT_LIVING.has(loc.category);
}

/** An outdoor or unhoused space can never mean stable housing. */
export function isUnhousedLivingPlace(loc, unit) {
  if (unit) return unit.living_space_kind === "unhoused_living_space";
  return loc?.category === "outdoor";
}

function nameOf(id, characters) {
  return characters.find((c) => c.id === id)?.name || null;
}

export default function HousingMovePicker({
  locations = [],
  characters = [],
  classification,
  onClassificationChange,
  selection,
  onSelectionChange,
  loading = false,
}) {
  const [search, setSearch] = useState("");
  const [expanded, setExpanded] = useState({});

  const query = search.trim().toLowerCase();

  const matches = (text) => !query || String(text || "").toLowerCase().includes(query);

  // Each offered entry is either the place itself (no dwellings configured) or one of its
  // dwellings — never the parent in place of a dwelling.
  const entries = useMemo(() => {
    const out = [];
    for (const loc of locations) {
      if (!isEligibleDestination(loc)) continue;
      const units = unitsOf(loc);
      const envs = environmentsOf(loc);
      const dwellings = [
        ...units.map((u) => ({ unitId: u.unit_id, label: u.unit_name, occupants: u.occupant_character_ids || [], unit: u })),
        ...envs.map((e) => ({ unitId: e.id, label: e.name, occupants: e.occupant_character_ids || [], unit: e })),
      ];
      if (dwellings.length === 0) {
        if (matches(loc.name)) {
          out.push({ key: loc.id, loc, unitId: null, label: loc.name, occupants: (loc.residents || []).map((r) => r.character_id) });
        }
        continue;
      }
      const dwellingsMatch = dwellings.filter((d) => matches(d.label) || matches(loc.name));
      if (dwellingsMatch.length === 0) continue;
      out.push({ key: loc.id, loc, unitId: null, label: loc.name, isParent: true, dwellings });
      if (expanded[loc.id] || query) {
        for (const d of dwellingsMatch) {
          out.push({
            key: `${loc.id}::${d.unitId}`,
            loc,
            unitId: d.unitId,
            label: d.label,
            occupants: d.occupants,
            unit: d.unit,
            isChild: true,
          });
        }
      }
    }
    return out;
  }, [locations, expanded, query]);

  const choose = (loc, unitId, label, unit) => {
    const unhousedPlace = isUnhousedLivingPlace(loc, unit);
    onSelectionChange({
      value: unitId ? `${loc.id}::${unitId}` : loc.id,
      locationId: loc.id,
      unitId: unitId || null,
      unitName: unitId ? label : null,
      name: unitId ? `${loc.name} — ${label}` : loc.name,
      category: loc.category,
      unhousedPlace,
    });
    // A park or unhoused living space can never be recorded as stable housing.
    if (unhousedPlace && classification === "stable") onClassificationChange("unhoused");
  };

  const chooseSpecial = (sp) => {
    onSelectionChange({ value: sp.value, locationId: null, unitId: null, name: sp.name, category: "generic" });
    if (sp.value === "__homeless__") onClassificationChange("unhoused");
  };

  return (
    <div className="space-y-3">
      {/* ── Housing circumstances ── */}
      <div className="space-y-1.5">
        <p className="text-sm font-semibold text-foreground">Housing circumstances</p>
        <p className="text-[11px] text-muted-foreground">Independent of where they will be staying.</p>
        <div className="space-y-1.5">
          {HOUSING_CLASSES.map(({ value, label, hint, Icon }) => {
            const active = classification === value;
            const blocked = value === "stable" && selection?.unhousedPlace;
            return (
              <button
                key={value}
                type="button"
                disabled={blocked}
                onClick={() => onClassificationChange(value)}
                className={`w-full text-left px-3 py-2 rounded-xl text-sm border transition-colors flex items-center gap-2.5 ${
                  active
                    ? "bg-primary/10 border-primary/40 text-foreground"
                    : "bg-secondary border-transparent text-muted-foreground hover:text-foreground"
                } ${blocked ? "opacity-40" : ""}`}
              >
                <Icon className="w-4 h-4 flex-shrink-0" />
                <span className="flex-1 min-w-0">
                  <span className="block font-medium">{label}</span>
                  <span className="block text-[10px] text-muted-foreground">
                    {blocked ? "Not possible at an outdoor or unhoused living space" : hint}
                  </span>
                </span>
                {active && <Check className="w-3.5 h-3.5 text-primary flex-shrink-0" />}
              </button>
            );
          })}
        </div>
      </div>

      <div className="flex items-center gap-2 text-muted-foreground/50">
        <div className="flex-1 h-px bg-border" />
        <span className="text-[10px]">where they will live or stay</span>
        <div className="flex-1 h-px bg-border" />
      </div>

      {/* ── Destination ── */}
      <div className="space-y-1.5">
        {SPECIAL_LOCATIONS.map((sp) => {
          const active = selection?.value === sp.value;
          return (
            <button
              key={sp.value}
              type="button"
              onClick={() => chooseSpecial(sp)}
              className={`w-full text-left px-3 py-2.5 rounded-xl text-sm border transition-colors flex items-center gap-2.5 ${
                active
                  ? "bg-primary/10 border-primary/40 text-foreground"
                  : "bg-secondary/60 border-dashed border-border text-muted-foreground hover:text-foreground"
              }`}
            >
              <sp.Icon className="w-4 h-4 flex-shrink-0" />
              <span className="flex-1 min-w-0">
                <span className="block font-medium">{sp.name}</span>
                <span className="block text-[10px] text-muted-foreground">{sp.desc}</span>
              </span>
              {active && <Check className="w-3.5 h-3.5 text-primary flex-shrink-0" />}
            </button>
          );
        })}
      </div>

      <div className="relative">
        <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-3.5 h-3.5 text-muted-foreground" />
        <input
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder="Search homes, apartments, living spaces..."
          className="w-full pl-9 pr-3 py-2 rounded-xl bg-secondary border border-border text-sm text-foreground placeholder:text-muted-foreground focus:outline-none focus:ring-1 focus:ring-ring"
        />
      </div>

      {loading ? (
        <div className="flex items-center justify-center py-6">
          <div className="w-5 h-5 border-2 border-primary/20 border-t-primary rounded-full animate-spin" />
        </div>
      ) : (
        <div className="space-y-1.5 max-h-64 overflow-y-auto pr-1">
          {entries.length === 0 && (
            <p className="text-xs text-muted-foreground text-center py-3 italic">
              No eligible living locations found.
            </p>
          )}
          {entries.map((entry) => {
            const active = selection?.value === (entry.unitId ? `${entry.loc.id}::${entry.unitId}` : entry.loc.id);
            const occupantNames = (entry.occupants || []).map((id) => nameOf(id, characters)).filter(Boolean);
            const canExpand = entry.isParent;

            return (
              <div key={entry.key} className={entry.isChild ? "pl-4" : ""}>
                <button
                  type="button"
                  onClick={() =>
                    canExpand
                      ? setExpanded((p) => ({ ...p, [entry.loc.id]: !p[entry.loc.id] }))
                      : choose(entry.loc, entry.unitId, entry.label, entry.unit)
                  }
                  className={`w-full text-left px-3 py-2.5 rounded-xl text-sm border transition-colors flex items-start gap-2.5 ${
                    active
                      ? "bg-primary/10 border-primary/30 text-foreground"
                      : "bg-secondary border-transparent text-muted-foreground hover:text-foreground hover:bg-secondary/80"
                  }`}
                >
                  {canExpand ? (
                    <ChevronRight className={`w-4 h-4 mt-0.5 flex-shrink-0 transition-transform ${expanded[entry.loc.id] || query ? "rotate-90" : ""}`} />
                  ) : (
                    <MapPin className="w-4 h-4 mt-0.5 flex-shrink-0" />
                  )}
                  <span className="flex-1 min-w-0">
                    <span className="block font-medium truncate">{entry.label}</span>
                    <span className="block text-[10px] text-muted-foreground capitalize">
                      {entry.loc.category?.replace(/_/g, " ")}
                      {canExpand && ` · ${entry.dwellings.length} living space${entry.dwellings.length === 1 ? "" : "s"}`}
                    </span>
                    {!canExpand && (
                      <span className="flex items-center gap-1 text-[10px] text-muted-foreground mt-0.5">
                        <Users className="w-3 h-3 flex-shrink-0" />
                        {occupantNames.length > 0 ? occupantNames.join(", ") : "No current residents"}
                      </span>
                    )}
                  </span>
                  {active && <Check className="w-3.5 h-3.5 text-primary flex-shrink-0 mt-0.5" />}
                </button>
              </div>
            );
          })}
        </div>
      )}

      {selection && (
        <p className="text-xs text-primary font-medium">
          Selected: {selection.name}
        </p>
      )}
    </div>
  );
}