import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Building, ChevronDown } from "lucide-react";
import { getUnitKind, getUnitLabel } from "@/lib/residentialUnits";
import { getUnitGroups } from "@/lib/unhousedLivingSpace";
import { workplaceRefKey } from "@/lib/workplaceLivingSpaces";

/**
 * ApartmentSwitcher
 *
 * Chooses which apartment of a multi-dwelling property is being visited. Separate from
 * the zone dropdown: the unit is the household, the zone is the room inside it. Zones and
 * their images stay shared across units.
 *
 * The menu is rendered in a portal so it can never be clipped by the row it sits in —
 * on Scenes that row scrolls horizontally, and a clipped menu is what let the
 * conversation appear over the apartment options. It shows four units at a time and
 * scrolls for the rest, opening upward where the caller asks for it.
 *
 * A mixed-use property also has WORKSPACES inside it (Places > Workplaces). A business is
 * listed as its own row, and the living spaces that belong to it (a hotel's suites, an
 * airport's studios) sit directly beneath it. Public spaces come first, then each business
 * with its rooms, then the property's own homes.
 */

const ROW_HEIGHT = 32; // one option row
const VISIBLE_ROWS = 4;
const MENU_WIDTH = 192; // w-48
const MENU_CHROME = 44; // header + padding

export default function ApartmentSwitcher({
  units = [],
  workspaces = [],
  communalSpaces = [],
  activeUnitId = null,
  onSelect = () => {},
  location = null,
  allowNone = false,
  noneLabel = null,
  className = "",
  direction = "down",
}) {
  const [open, setOpen] = useState(false);
  const [pos, setPos] = useState(null);
  const btnRef = useRef(null);
  const menuRef = useRef(null);

  // Close on outside click — the menu is portaled, so both nodes count as inside.
  useEffect(() => {
    if (!open) return;
    const onDown = (e) => {
      if (btnRef.current?.contains(e.target)) return;
      if (menuRef.current?.contains(e.target)) return;
      setOpen(false);
    };
    const onKey = (e) => { if (e.key === "Escape") setOpen(false); };
    const close = () => setOpen(false);
    // Scrolling the page (or the row the button sits in) closes the menu; scrolling
    // inside the menu itself must not.
    const onScroll = (e) => {
      const target = e.target;
      if (menuRef.current && target instanceof Node && menuRef.current.contains(target)) return;
      setOpen(false);
    };
    document.addEventListener("mousedown", onDown);
    document.addEventListener("keydown", onKey);
    window.addEventListener("resize", close);
    window.addEventListener("scroll", onScroll, true);
    return () => {
      document.removeEventListener("mousedown", onDown);
      document.removeEventListener("keydown", onKey);
      window.removeEventListener("resize", close);
      window.removeEventListener("scroll", onScroll, true);
    };
  }, [open]);

  // Anchor the portal to the button, honouring the requested opening direction and
  // keeping four options visible inside whatever room the viewport actually has.
  useLayoutEffect(() => {
    if (!open) return;
    const btn = btnRef.current;
    if (!btn) return;
    const r = btn.getBoundingClientRect();
    const spaceAbove = r.top - 8;
    const spaceBelow = window.innerHeight - r.bottom - 8;
    let up = direction === "up";
    if (up && spaceAbove < 96) up = false;
    else if (!up && spaceBelow < 96) up = true;
    const available = up ? spaceAbove : spaceBelow;
    // Four apartments stay visible; the optional "whole building" row sits on top of them,
    // and each workspace adds its own row plus the section labels.
    const rows = VISIBLE_ROWS + (allowNone ? 1 : 0) + (workspaces.length > 0 ? workspaces.length + 2 : 0)
      + (communalSpaces.length > 0 ? communalSpaces.length + 2 : 0);
    const listMax = Math.max(ROW_HEIGHT, Math.min(rows * ROW_HEIGHT, available - MENU_CHROME));
    const width = Math.min(window.innerWidth - 16, Math.max(MENU_WIDTH, r.width));
    const left = Math.max(8, Math.min(r.left, window.innerWidth - width - 8));
    setPos(up
      ? { left, width, bottom: window.innerHeight - r.top + 6, listMax }
      : { left, width, top: r.bottom + 6, listMax });
  }, [open, direction, allowNone, workspaces.length, communalSpaces.length]);

  if (units.length === 0 && workspaces.length === 0 && communalSpaces.length === 0) return null;

  const kind = getUnitKind(location);
  const noneText = noneLabel || kind.none;
  // A Generic parent's spaces are listed by the kind of living arrangement each one is:
  // apartments and houses under Apartments & Homes, tents and sleeping areas under Unhoused
  // Living Spaces. Every other property keeps its single list and its own heading.
  const activeWorkspace = workspaces.find((w) => w.unit_id === activeUnitId) || null;
  const activeCommunal = communalSpaces.find((s) => s.spaceId === activeUnitId) || null;
  const active = units.find((u) => u.unit_id === activeUnitId) || null;
  // A workplace is shown by its own name, exactly as Places stores it.
  const buttonLabel = activeWorkspace ? activeWorkspace.name : activeCommunal ? activeCommunal.name : active ? getUnitLabel(active.unit_name, location) : noneText;

  // ── WHAT IS INSIDE WHAT ────────────────────────────────────────────────────
  // A property keeps its own homes, and a living space may belong to a business inside it
  // (Places > Workplaces). Those rooms are shown UNDER the business they are in — a hotel's
  // suites under the hotel, an airport's studios under the airport — never moved into a list
  // of their own. Public spaces come first, then each business with its rooms beneath it,
  // then the property's own homes.
  const context = location?.resident_housing_context || {};
  const workplaceRefOf = (unitId) => String(context[workplaceRefKey(unitId)] || "").trim();

  // A business is selectable through its PREFIXED space id, but each room records the plain
  // workplace id. Matching the two ids as-is left every assigned room in no group at all —
  // the room was neither under its business nor among the property's own homes, so it fell
  // out of the list entirely. Compare the plain id, and keep the prefixed one for choosing.
  const workplaceIds = new Set(workspaces.map((w) => w.workspace_id || w.unit_id));

  const workplaceGroups = workspaces.map((workplace) => ({
    workplace,
    rooms: units.filter((u) => workplaceRefOf(u.unit_id) === (workplace.workspace_id || workplace.unit_id)),
  }));
  // A room whose business is no longer listed is still a room of this property: it stays
  // in the list, never hidden because of a designation that no longer resolves.
  const ownUnits = units.filter((u) => {
    const ref = workplaceRefOf(u.unit_id);
    return !ref || !workplaceIds.has(ref);
  });
  const ownGroups = ownUnits.length === 0
    ? []
    : location?.category === "generic"
      ? getUnitGroups(location, ownUnits)
      : [{ key: "all", label: kind.plural, units: ownUnits }];
  const showOwnLabels = ownGroups.length > 1 || workplaceGroups.length > 0 || communalSpaces.length > 0;

  const choose = (unitId) => {
    setOpen(false);
    onSelect(unitId);
  };

  const optionClass = (isActive, nested = false) =>
    `w-full h-8 flex items-center gap-2 ${nested ? "pl-7 pr-3" : "px-3"} text-left text-xs transition-colors hover:bg-secondary ${
      isActive ? "bg-primary/10 text-primary" : "text-foreground"
    }`;

  return (
    <div className={`relative flex-shrink-0 ${className}`}>
      <button
        ref={btnRef}
        onClick={() => setOpen((v) => !v)}
        aria-expanded={open}
        aria-haspopup="listbox"
        className={`max-w-full flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl border text-xs font-medium transition-colors ${
          (active || activeWorkspace || activeCommunal)
            ? "bg-primary/10 border-primary/40 text-primary"
            : "bg-secondary border-border text-muted-foreground hover:text-foreground"
        }`}
        title={kind.heading}
      >
        <Building className="w-3.5 h-3.5 flex-shrink-0" />
        <span className="truncate max-w-[110px]">{buttonLabel}</span>
        <ChevronDown className={`w-3 h-3 flex-shrink-0 transition-transform ${open ? "rotate-180" : ""}`} />
      </button>

      {open && pos && createPortal(
        <div
          ref={menuRef}
          role="listbox"
          data-floating-menu="unit"
          style={{ left: pos.left, width: pos.width, top: pos.top, bottom: pos.bottom }}
          className="fixed z-[80] bg-card border border-border rounded-xl shadow-xl overflow-hidden"
        >
          <div className="px-3 py-2 border-b border-border">
            <p className="text-[10px] font-semibold text-muted-foreground uppercase tracking-wider">{location?.category === "generic" ? "Spaces" : kind.heading}</p>
          </div>
          <div className="overflow-y-auto py-1" style={{ maxHeight: pos.listMax }}>
            {allowNone && (
              <button onClick={() => choose(null)} className={optionClass(!active && !activeWorkspace && !activeCommunal)}>
                <span className="flex-1 truncate">{noneText}</span>
                {!active && !activeWorkspace && !activeCommunal && <span className="w-1.5 h-1.5 rounded-full bg-primary flex-shrink-0" />}
              </button>
            )}
            {communalSpaces.length > 0 && (
              <div>
                <p className="px-3 pt-1.5 pb-0.5 text-[9px] font-semibold text-muted-foreground uppercase tracking-wider">
                  Public spaces
                </p>
                {communalSpaces.map((space) => {
                  const isActive = space.spaceId === activeUnitId;
                  return (
                    <button key={space.spaceId} onClick={() => choose(space.spaceId)} className={optionClass(isActive)}>
                      <span className="flex-1 truncate">{space.name}</span>
                      {isActive && <span className="w-1.5 h-1.5 rounded-full bg-primary flex-shrink-0" />}
                    </button>
                  );
                })}
              </div>
            )}
            {workplaceGroups.map(({ workplace, rooms }) => (
              <div key={workplace.unit_id}>
                <button
                  onClick={() => choose(workplace.unit_id)}
                  className={optionClass(workplace.unit_id === activeUnitId)}
                  title={workplace.name}
                >
                  <span className="flex-1 truncate font-medium">{workplace.name}</span>
                  {workplace.unit_id === activeUnitId && <span className="w-1.5 h-1.5 rounded-full bg-primary flex-shrink-0" />}
                </button>
                {rooms.map((unit) => {
                  const isActive = unit.unit_id === activeUnitId;
                  return (
                    <button key={unit.unit_id} onClick={() => choose(unit.unit_id)} className={optionClass(isActive, true)}>
                      <span className="flex-1 truncate">{getUnitLabel(unit.unit_name, location)}</span>
                      {isActive && <span className="w-1.5 h-1.5 rounded-full bg-primary flex-shrink-0" />}
                    </button>
                  );
                })}
              </div>
            ))}
            {ownGroups.map((group) => (
              <div key={group.key}>
                {showOwnLabels && group.label && (
                  <p className="px-3 pt-1.5 pb-0.5 text-[9px] font-semibold text-muted-foreground uppercase tracking-wider">
                    {group.label}
                  </p>
                )}
                {group.units.map((unit) => {
                  const isActive = unit.unit_id === activeUnitId;
                  return (
                    <button key={unit.unit_id} onClick={() => choose(unit.unit_id)} className={optionClass(isActive)}>
                      <span className="flex-1 truncate">{getUnitLabel(unit.unit_name, location)}</span>
                      {isActive && <span className="w-1.5 h-1.5 rounded-full bg-primary flex-shrink-0" />}
                    </button>
                  );
                })}
              </div>
            ))}
          </div>
        </div>,
        document.body
      )}
    </div>
  );
}