import React from "react";
import { MapPin, Users } from "lucide-react";
import { worldCoverImage } from "@/lib/worlds";
import { getPresenceAtLocation } from "@/lib/travelPresenceResolver";
import { isLocationActiveNow } from "@/lib/workScheduleUtils";
import { isSharedResidencyLocation } from "@/lib/sharedResidency";

/**
 * WorldDestinationCard — a World on the Travel page.
 *
 * A World's card picture is the dedicated World Cover Image assigned in the World
 * editor, and only that. It is never taken from a zone, a category, or a scene image
 * generated inside the World, so the card stays the same until the admin changes it.
 *
 * The wider rectangular shape mirrors the Gathering Rooms' card, but nothing about the
 * image behaviour is shared: a World's picture is fixed, a room's reflects its scene.
 */
export default function WorldDestinationCard({
  world,
  isSelected,
  onSelect,
  presenceEntities = [],
  sharedOccupancyById = {},
}) {
  const cover = worldCoverImage(world);
  const isSharedResidency = isSharedResidencyLocation(world);
  // Shared with other accounts (other than the administrator-shared residence).
  const isOtherShared = world.scope === "shared" && !isSharedResidency;
  const isClosed = isLocationActiveNow(world) === false;
  // A World's own City — only shown when one was actually saved for it.
  const city = String(world.city || "").trim();

  const presentEntities = getPresenceAtLocation(world, presenceEntities);
  // Who is actually in this World right now. The people the presence resolution places here
  // come first — the same list the popup and Who's Here show — and a shared residence's own
  // occupancy list adds anyone it knows about. The card never says a World is empty while
  // its own popup names the people inside it.
  const names = [
    ...presentEntities.map((e) => e.display_name),
    ...(isSharedResidency ? (sharedOccupancyById[world.id]?.residents || []).map((r) => r.name) : []),
  ].filter(Boolean).filter((name, i, arr) => arr.findIndex((n) => n?.toLowerCase() === name?.toLowerCase()) === i);
  const occupantLabel = names.length > 0
    ? names.slice(0, 3).join(", ") + (names.length > 3 ? ` +${names.length - 3}` : "")
    : null;

  return (
    <button
      onClick={() => onSelect(isSelected ? null : world)}
      className={`relative w-full text-left rounded-2xl overflow-hidden border-2 bg-card transition-all ${
        isSelected
          ? "border-primary shadow-lg shadow-primary/20"
          : isSharedResidency
            ? "border-purple-500/40 shadow-sm shadow-purple-500/10"
            : isOtherShared
              ? "border-amber-500/40 shadow-sm shadow-amber-500/10"
              : "border-border"
      } ${isClosed ? "opacity-60" : ""}`}
    >
      {/* The World's own cover image — never a zone or scene image */}
      <div className="relative h-28 overflow-hidden">
        {cover ? (
          <img src={cover} alt={world.name} className="w-full h-full object-cover" />
        ) : (
          <div className="w-full h-full bg-gradient-to-br from-primary/25 via-secondary to-background flex items-center justify-center">
            <span className="text-4xl">🌍</span>
          </div>
        )}
        <div className="absolute inset-0 bg-gradient-to-t from-card via-card/30 to-transparent pointer-events-none" />

        {isSharedResidency && (
          <div className="absolute top-2 left-2 px-2 py-0.5 bg-purple-500/30 border border-purple-300/30 rounded-full pointer-events-none">
            <span className="text-[9px] font-semibold text-purple-100 uppercase tracking-wide">Shared Residence</span>
          </div>
        )}
        {isOtherShared && (
          <div className="absolute top-2 left-2 px-2 py-0.5 bg-amber-500/30 border border-amber-300/30 rounded-full pointer-events-none">
            <span className="text-[9px] font-semibold text-amber-100 uppercase tracking-wide">Shared</span>
          </div>
        )}
        {isClosed && (
          <div className="absolute top-2 left-2 px-2 py-0.5 bg-black/60 rounded-full pointer-events-none">
            <span className="text-[10px] font-semibold text-amber-400 uppercase tracking-wide">Closed</span>
          </div>
        )}
        {isSelected && (
          <div className="absolute top-2 right-2 w-6 h-6 bg-primary rounded-full flex items-center justify-center pointer-events-none">
            <span className="text-white text-xs font-bold">✓</span>
          </div>
        )}
      </div>

      {/* Name and occupancy */}
      <div className="p-3 space-y-1.5">
        <h3 className="text-sm font-bold text-foreground truncate">{world.name}</h3>
        {city && <p className="text-[10px] font-normal text-muted-foreground truncate">{city}</p>}
        <div className="flex items-center gap-2 text-[10px] text-muted-foreground">
          <span className="flex items-center gap-1 flex-shrink-0">
            <MapPin className="w-3 h-3" /> World
          </span>
          <span className="flex items-center gap-1 min-w-0 truncate">
            <Users className="w-3 h-3 flex-shrink-0" />
            <span className="truncate">{occupantLabel || "No one here"}</span>
          </span>
        </div>
      </div>
    </button>
  );
}