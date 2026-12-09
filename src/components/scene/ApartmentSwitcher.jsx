import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Building, ChevronDown } from "lucide-react";
import { getUnitKind, getUnitLabel } from "@/lib/residentialUnits";
import { getUnitGroups } from "@/lib/unhousedLivingSpace";
import { districtKey } from "@/lib/spaceDesignations";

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
 * A mixed-use property also has WORKSPACES inside it (Places > Workplaces). They are
 * listed as their own section after the apartments and each one is selectable on its
 * own; the whole building and the apartment list are untouched.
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
  const unitGroups = units.length === 0
    ? []
    : location?.category === "generic"
      ? getUnitGroups(location, units)
      : [{ key: "all", label: kind.plural, units }];
  const showGroupLabels = unitGroups.length > 1 || workspaces.length > 0 || communalSpaces.length > 0;
  const activeWorkspace = workspaces.find((w) => w.unit_id === activeUnitId) || null;
  const activeCommunal = communalSpaces.find((s) => s.spaceId === activeUnitId) || null;
  const active = units.find((u) => u.unit_id === activeUnitId) || null;
  // A workplace is shown by its own name, exactly as Places stores it.
  const buttonLabel = activeWorkspace ? activeWorkspace.name : activeCommunal ? activeCommunal.name : active ? getUnitLabel(active.unit_name, location) : noneText;

  // ── DISTRICTS ──────────────────────────────────────────────────────────────
  // Inside a World, each living space, workplace and public space may already record the
  // City/District it sits in. When any of them does, the list is organized by district —
  // the areas the user established — and each area keeps its own homes, workplaces and
  // public spaces. Nothing is renamed or reassigned; a property without districts keeps
  // exactly the list it had.
  const context = location?.resident_housing_context || {};
  const districtOf = (spaceId) => String(context[districtKey(spaceId)] || "").trim();
  const allSpaceIds = [
    ...units.map((u) => u.unit_id),
    ...workspaces.map((w) => w.unit_id),
    ...communalSpaces.map((s) => s.spaceId),
  ];
  const hasDistricts = allSpaceIds.some((id) => districtOf(id));

  const sections = (() => {
    if (!hasDistricts) {
      const out = [];
      unitGroups.forEach((group) => out.push({
        key: `units_${group.key}`,
        label: showGroupLabels ? group.label : null,
        units: group.units, workspaces: [], communalSpaces: [],
      }));
      if (workspaces.length > 0) out.push({ key: "workplaces", label: "Workplaces", units: [], workspaces, communalSpaces: [] });
      if (communalSpaces.length > 0) out.push({ key: "communal", label: "Public spaces", units: [], workspaces: [], communalSpaces });
      return out;
    }
    // District order follows the World's own zone order, then anything else alphabetically.
    const zoneOrder = (location?.zones || []).map((z) => z?.zone_name).filter(Boolean);
    const names = [...new Set(allSpaceIds.map(districtOf).filter(Boolean))]
      .sort((a, b) => {
        const ia = zoneOrder.indexOf(a);
        const ib = zoneOrder.indexOf(b);
        return (ia < 0 ? 999 : ia) - (ib < 0 ? 999 : ib) || a.localeCompare(b);
      });
    const out = names.map((district) => ({
      key: `district_${district}`,
      label: district,
      units: units.filter((u) => districtOf(u.unit_id) === district),
      workspaces: workspaces.filter((w) => districtOf(w.unit_id) === district),
      communalSpaces: communalSpaces.filter((s) => districtOf(s.spaceId) === district),
    }));
    const rest = {
      units: units.filter((u) => !districtOf(u.unit_id)),
      workspaces: workspaces.filter((w) => !districtOf(w.unit_id)),
      communalSpaces: communalSpaces.filter((s) => !districtOf(s.spaceId)),
    };
    if (rest.units.length || rest.workspaces.length || rest.communalSpaces.length) {
      out.push({ key: "unassigned", label: "Elsewhere in this World", ...rest });
    }
    return out;
  })();

  const choose = (unitId) => {
    setOpen(false);
    onSelect(unitId);
  };

  const optionClass = (isActive) =>
    `w-full h-8 flex items-center gap-2 px-3 text-left text-xs transition-colors hover:bg-secondary ${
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
            {sections.map((section) => (
              <div key={section.key}>
                {section.label && (
                  <p className="px-3 pt-1.5 pb-0.5 text-[9px] font-semibold text-muted-foreground uppercase tracking-wider">
                    {section.label}
                  </p>
                )}
                {section.units.map((unit) => {
                  const isActive = unit.unit_id === activeUnitId;
                  return (
                    <button key={unit.unit_id} onClick={() => choose(unit.unit_id)} className={optionClass(isActive)}>
                      <span className="flex-1 truncate">{getUnitLabel(unit.unit_name, location)}</span>
                      {isActive && <span className="w-1.5 h-1.5 rounded-full bg-primary flex-shrink-0" />}
                    </button>
                  );
                })}
                {section.workspaces.map((workspace) => {
                  const isActive = workspace.unit_id === activeUnitId;
                  return (
                    <button key={workspace.unit_id} onClick={() => choose(workspace.unit_id)} className={optionClass(isActive)}>
                      <span className="flex-1 truncate">{workspace.name}</span>
                      {isActive && <span className="w-1.5 h-1.5 rounded-full bg-primary flex-shrink-0" />}
                    </button>
                  );
                })}
                {section.communalSpaces.map((space) => {
                  const isActive = space.spaceId === activeUnitId;
                  return (
                    <button key={space.spaceId} onClick={() => choose(space.spaceId)} className={optionClass(isActive)}>
                      <span className="flex-1 truncate">{space.name}</span>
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