import React, { useState } from "react";
import { motion, AnimatePresence } from "framer-motion";
import { RefreshCw, MapPin, ChevronDown, ChevronUp, Check, ZoomIn, Sparkles } from "lucide-react";
import WatchVideoPanel from "@/components/scene/WatchVideoPanel";
import SceneImageNotice from "@/components/scene/SceneImageNotice";
import { Car } from "lucide-react";
import { carLabel } from "@/lib/ownerBelongings";
import { getUnitById, getUnitZoneName } from "@/lib/residentialUnits";
import { getWorkplaceById } from "@/lib/locationWorkspaces";
import { getActiveSceneSpaceId } from "@/lib/activeSceneSpace";
import { getCommunalSpace } from "@/lib/communalSpaces";

/**
 * The zones offered for the space chosen in the space dropdown beneath the picture.
 *
 * Read only from the assignments Places already stores on that space — a residence's or
 * living space's own zone_names (its primary zone_name when it has no list), a business's
 * own zone_names. Names are matched exactly, so a shared zone stays available for every
 * space it was assigned to and a similar-sounding name is never borrowed. The whole
 * facility keeps every zone of the property. A space that carries no zone assignment of
 * its own — a hospital room, a cell, an apartment whose rooms were never assigned — keeps
 * exactly the list it has today, so no existing option is removed.
 */
function zonesForSpace(location, zones, spaceId) {
  if (!location || !spaceId) return zones;
  // A Communal / Public Space keeps only the rooms assigned to itself. A park's trail and
  // lawn are not a hotel's lobby, restaurant or fitness center, even when both sit inside
  // the same World. When the occupied space has no rooms configured the dropdown stays
  // empty — it never borrows the rest of the property as a fallback.
  const communal = getCommunalSpace(location, spaceId);
  if (communal) {
    const ownedCommunal = new Set((communal.zone_names || []).filter(Boolean));
    return zones.filter((z) => z?.zone_name && ownedCommunal.has(z.zone_name));
  }
  const workspace = getWorkplaceById(location, spaceId);
  let assigned = workspace ? workspace.zone_names || [] : null;
  if (!workspace) {
    const unit = getUnitById(location, spaceId);
    if (!unit) return zones;
    // Its own rooms, plus the established room this kind of space is shown through
    // (a Patient Room, a Cell, a dorm room) — the same zone the page already selects.
    assigned = [...(unit.zone_names || []), unit.zone_name, getUnitZoneName(location, spaceId)];
  }
  const owned = new Set((assigned || []).filter(Boolean));
  if (owned.size === 0) return zones;
  return zones.filter((z) => z?.zone_name && owned.has(z.zone_name));
}

const CATEGORY_EMOJIS = {
  home: "🏠", workplace: "💼", school: "🏫", gym: "🏋️", grocery: "🛒",
  food_drink: "🍽️", outdoor: "🌳", social: "🍸", medical: "🏨",
  bar: "🍸", generic: "📍", transportation: "🚉"
};

/**
 * SceneMediaArea
 *
 * The Scene top-image area — extracted from Scene.jsx for maintainability.
 *
 * Includes the COLLAPSE/EXPAND feature (reuses the exact pattern from
 * GatheringRoomWatchParty): a ChevronUp button collapses the image, releasing
 * its vertical space so the conversation/text area gets more room. A collapsed
 * bar with a "Show" + ChevronDown button expands it back.
 *
 * Collapse/expand has NO side effects:
 *   - does NOT generate another image
 *   - does NOT regenerate
 *   - does NOT trigger Refresh
 *   - does NOT reset the Scene
 *   - does NOT remove or modify participants
 *   - does NOT alter conversation state
 *   - does NOT leave the Scene
 *
 * Refresh and collapse/expand are completely separate actions.
 */
export default function SceneMediaArea({
  location,
  locationZones,
  activeZone,
  onZoneChange,
  sceneImage,
  isGeneratingImage,
  onRefresh,
  onLightbox,
  // Watch video
  watchVideoActive,
  onToggleWatchVideo,
  watchContext,
  onWatchStarted,
  onWatchAnalysisComplete,
  onWatchPosition,
  onWatchStopped,
  // Display name for watch party narratives
  displayName,
  // The scene is currently a car: the picture is the vehicle's cabin, and the place's rooms
  // are not what is on screen, so the room picker gives way to the ride itself.
  ride = null,
}) {
  const [isCollapsed, setIsCollapsed] = useState(false);
  const [showZonePicker, setShowZonePicker] = useState(false);

  // The space dropdown beneath the picture decides which zones this dropdown offers.
  const zoneList = zonesForSpace(location, locationZones, getActiveSceneSpaceId());

  const currentZoneForAction = locationZones.find((z) => z.zone_name === activeZone) || locationZones[0];

  // Watch video takes priority — it's independent of collapse
  if (watchVideoActive) {
    return (
      <div className="relative flex-shrink-0 scene-media-area" style={{ zIndex: 0 }}>
        <WatchVideoPanel
          onClose={() => { onToggleWatchVideo?.(); }}
          onStarted={(ctx) => { onWatchStarted?.(ctx); }}
          onAnalysisComplete={({ linkAnalysisContext, linkData, title }) => { onWatchAnalysisComplete?.({ linkAnalysisContext, linkData, title }); }}
          onWatchPosition={(position) => onWatchPosition?.(position)}
          onStopped={() => onWatchStopped?.()}
        />
      </div>
    );
  }

  // Collapsed bar — releases vertical space, conversation gets more room
  if (isCollapsed) {
    return (
      <div className="flex-shrink-0">
        <div className="h-9 flex items-center justify-between px-4 bg-secondary border-b border-border">
          <span className="text-[11px] text-muted-foreground truncate">
            {sceneImage ? "📷 Scene image hidden" : "📷 Scene area collapsed"}
          </span>
          <button
            onClick={() => setIsCollapsed(false)}
            className="flex items-center gap-1 text-[11px] text-primary hover:text-primary/80 transition-colors"
          >
            Show <ChevronDown className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>
    );
  }

  // Expanded image area
  return (
    <div className="relative flex-shrink-0 scene-media-area bg-secondary" style={{ zIndex: 0 }}>
      {isGeneratingImage ? (
        <div className="w-full h-full bg-secondary flex items-center justify-center">
          <div className="flex items-center gap-2 text-muted-foreground">
            <Sparkles className="w-4 h-4 animate-pulse" />
            <span className="text-xs">Setting the scene...</span>
          </div>
        </div>
      ) : sceneImage ? (
        <button onClick={() => onLightbox?.(sceneImage)} className="w-full h-full block group relative">
          {/* The picture fills its rectangular frame edge to edge, as it always has: the
              square composition keeps its proportions and is cropped from the centre, so the
              main action stays in view. The click-to-enlarge view shows the whole image. */}
          <img src={sceneImage} alt={location.name} className="w-full h-full object-cover object-center" style={{ imageOrientation: 'from-image' }} />
          <div className="absolute inset-0 bg-black/20 opacity-0 group-hover:opacity-100 transition-opacity flex items-center justify-center">
            <ZoomIn className="w-6 h-6 text-white drop-shadow" />
          </div>
        </button>
      ) : (
        <div className="w-full h-full bg-secondary flex items-center justify-center">
          <span className="text-5xl">{CATEGORY_EMOJIS[location.category]}</span>
        </div>
      )}
      <div className="absolute inset-0 bg-gradient-to-b from-transparent to-background/60 pointer-events-none" />

      {/* A refused picture says so instead of leaving an empty room looking like the
          completed activity. It renders nothing while pictures are being drawn. */}
      <SceneImageNotice />

      {/* The active scene environment: inside a car, that is the car itself — not a room of
          the property the ride started from. */}
      {ride ? (
        <div className="absolute top-2 left-2 z-[200] flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-black/55 text-white text-xs font-medium max-w-[70%]">
          <Car className="w-3 h-3 flex-shrink-0" />
          <span className="truncate">
            {carLabel(ride.car) || "Ride"} → {ride.spaceLabel || ride.destination?.name || "destination"}
          </span>
        </div>
      ) : null}

      {/* Zone picker */}
      {!ride && zoneList.length > 1 && (
        <div className="absolute top-2 left-2 z-[200]">
          <button
            onClick={() => setShowZonePicker((v) => !v)}
            className="flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-black/50 text-white text-xs font-medium hover:bg-black/70 transition-colors"
          >
            <MapPin className="w-3 h-3" />
            <span>{activeZone || zoneList[0]?.zone_name || "Zone"}</span>
            <ChevronDown className={`w-3 h-3 transition-transform ${showZonePicker ? "rotate-180" : ""}`} />
          </button>
          <AnimatePresence>
            {showZonePicker && (
              <motion.div
                initial={{ opacity: 0, y: -4, scale: 0.97 }}
                animate={{ opacity: 1, y: 0, scale: 1 }}
                exit={{ opacity: 0, y: -4, scale: 0.97 }}
                transition={{ duration: 0.12 }}
                className="absolute left-0 top-full mt-1 bg-card border border-border rounded-xl shadow-xl overflow-y-auto overscroll-contain min-w-[140px] z-[200]"
                // Eight rows visible at once; the list scrolls inside this bound and never
                // reaches down over the conversation and the controls below it.
                style={{ maxHeight: "min(288px, 45dvh)" }}
              >
                {zoneList.map((zone) => (
                  <button
                    key={zone.zone_name}
                    onClick={() => { onZoneChange?.(zone.zone_name); setShowZonePicker(false); }}
                    className={`w-full flex items-center gap-2 px-3 h-9 flex-shrink-0 text-xs text-left hover:bg-secondary transition-colors ${
                      activeZone === zone.zone_name ? "text-primary font-medium" : "text-foreground"
                    }`}
                  >
                    {activeZone === zone.zone_name && <Check className="w-3 h-3 flex-shrink-0" />}
                    <span className={activeZone === zone.zone_name ? "" : "ml-5"}>{zone.zone_name}</span>
                  </button>
                ))}
              </motion.div>
            )}
          </AnimatePresence>
        </div>
      )}

      {/* Refresh + Collapse buttons — completely separate actions */}
      <div className="absolute top-2 right-2 flex items-center gap-1.5 z-10">
        <button
          onClick={onRefresh}
          disabled={isGeneratingImage}
          className="p-1.5 rounded-lg bg-black/40 text-white hover:bg-black/60 transition-colors disabled:opacity-50"
          title="Refresh scene image"
        >
          <RefreshCw className={`w-3.5 h-3.5 ${isGeneratingImage ? "animate-spin" : ""}`} />
        </button>
        <button
          onClick={() => setIsCollapsed(true)}
          className="p-1.5 rounded-lg bg-black/40 text-white/70 hover:text-white hover:bg-black/60 transition-colors"
          title="Collapse scene image"
        >
          <ChevronUp className="w-4 h-4" />
        </button>
      </div>
    </div>
  );
}