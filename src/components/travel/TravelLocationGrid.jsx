import { MapPin } from "lucide-react";
import { isLocationActiveNow } from "@/lib/workScheduleUtils";
import { getPresenceAtLocation } from "@/lib/travelPresenceResolver";
import { isSharedResidencyLocation } from "@/lib/sharedResidency";
import { spaceCity } from "@/lib/residentialCity";
import { isDestinationBlocked, DESTINATION_BLOCK_REASON } from "@/lib/destinationTransport";

const CATEGORY_EMOJIS = {
  home: "🏠", workplace: "💼", school: "🏫", gym: "🏋️", grocery: "🛒",
  religion: "🛐", food_drink: "🍽️", outdoor: "🌳", social: "🍸",
  medical: "🏨", business: "🏢", government: "🏛️", public: "🗺️", generic: "📍",
};

export default function TravelLocationGrid({ 
  locations, 
  selectedLocation, 
  onSelect, 
  characters = [],
  presenceEntities = [], // UNIFIED: pass normalized presence entities from parent
  sharedOccupancyById = {}, // residents of each shared residence, keyed by its own id
  transportMethod = null, // chosen transport: a Destination is disabled for ground transport
  originLocationId = null,
}) {
  if (locations.length === 0) return null;

  return (
    <div className="grid grid-cols-2 gap-3">
      {locations.map(loc => {
        const isSelected = selectedLocation?.id === loc.id;
        const isSharedResidency = isSharedResidencyLocation(loc);
        // The same three sharing classifications the Locations page uses:
        //   green  — shared by the administrator
        //   yellow — shared by a regular user
        //   purple — a shared residential environment (takes precedence over both)
        const isShared = loc.scope === 'shared' || loc.location_type === 'shared';
        const isAdminShared = isShared && !isSharedResidency && loc.created_by_role === 'admin';
        const isOtherShared = isShared && !isSharedResidency && !isAdminShared;
        const firstImage = loc.zones?.find(z => z.image_urls?.length > 0)?.image_urls?.[0]
          || loc.image_urls?.[0]
          || null;
        const emoji = CATEGORY_EMOJIS[loc.category] || "📍";
        // The City saved on this place — shown between the name and who is there.
        const city = spaceCity(loc);
        const openStatus = isLocationActiveNow(loc); // true = open, false = closed, null = no hours
        const isClosed = openStatus === false;
        // A Destination stays in the list but is disabled for ground transport. Changing
        // the method to Plane or Next Scene makes it selectable again.
        const destinationBlocked = isDestinationBlocked(loc, transportMethod, originLocationId);

        // UNIFIED: presence entities from Character records
        const presentEntities = getPresenceAtLocation(loc, presenceEntities);
        const seenOccupantNames = new Set(presentEntities.map(e => e.display_name?.toLowerCase()).filter(Boolean));
        const allOccupants = [...presentEntities.map(e => e.display_name)];

        // The shared residence is a home, not a place people pass through — its
        // card names the people who actually live there, including residents on
        // other accounts (resolved on the server).
        const sharedResidentNames = isSharedResidency
          ? (sharedOccupancyById[loc.id]?.residents || []).map(r => r.name).filter(Boolean)
          : [];
        const occupantLabel = isSharedResidency
          ? sharedResidentNames.slice(0, 2).join(", ") +
            (sharedResidentNames.length > 2 ? ` +${sharedResidentNames.length - 2}` : "")
          : allOccupants.slice(0, 2).join(", ");

        // NOTE: resident_family_members are residents (identity), NOT current presence.
        // Do NOT add them to the occupants list — they may be physically elsewhere.

        return (
          <button
            key={loc.id}
            onClick={() => { if (destinationBlocked) return; onSelect(isSelected ? null : loc); }}
            disabled={destinationBlocked}
            title={destinationBlocked ? DESTINATION_BLOCK_REASON : undefined}
            className={`relative rounded-2xl overflow-hidden aspect-square border-2 transition-all ${
              destinationBlocked
                ? "opacity-40 cursor-not-allowed border-transparent"
                : isSelected
                ? "border-primary shadow-lg shadow-primary/20"
                : isSharedResidency
                  ? "border-purple-500/40 shadow-sm shadow-purple-500/10"
                  : isAdminShared
                    ? "border-emerald-500/40 shadow-sm shadow-emerald-500/10"
                    : isOtherShared
                      ? "border-amber-500/40 shadow-sm shadow-amber-500/10"
                      : isClosed ? "border-transparent opacity-60" : "border-transparent"
            }`}
          >
            {/* Background image or fallback */}
            {firstImage ? (
              <img src={firstImage} alt={loc.name} className="w-full h-full object-cover" />
            ) : (
              <div className={`w-full h-full flex items-center justify-center ${isSharedResidency ? "bg-purple-950" : isAdminShared ? "bg-emerald-950" : isOtherShared ? "bg-amber-950" : "bg-secondary"}`}>
                <span className="text-4xl">{emoji}</span>
              </div>
            )}

            {/* Overlay */}
            <div className={`absolute inset-0 pointer-events-none ${
              isSharedResidency
                ? "bg-gradient-to-t from-purple-950/95 via-purple-900/25 to-transparent"
                : isAdminShared
                  ? "bg-gradient-to-t from-emerald-950/90 via-emerald-900/20 to-transparent"
                  : isOtherShared
                    ? "bg-gradient-to-t from-amber-950/90 via-amber-900/20 to-transparent"
                    : "bg-gradient-to-t from-black/70 via-black/10 to-transparent"
            }`} />

            {/* Shared residence mark */}
            {isSharedResidency && (
              <div className="absolute top-2 left-2 px-2 py-0.5 bg-purple-500/30 border border-purple-300/30 rounded-full pointer-events-none">
                <span className="text-[9px] font-semibold text-purple-100 uppercase tracking-wide">Shared Residence</span>
              </div>
            )}

            {/* Shared-across-accounts mark — green for admin-shared, yellow for a
                regular user's shared place, exactly as the Locations page shows them. */}
            {isAdminShared && !isClosed && (
              <div className="absolute top-2 left-2 px-2 py-0.5 bg-emerald-500/30 border border-emerald-300/30 rounded-full pointer-events-none">
                <span className="text-[9px] font-semibold text-emerald-100 uppercase tracking-wide">Shared</span>
              </div>
            )}
            {isOtherShared && !isClosed && (
              <div className="absolute top-2 left-2 px-2 py-0.5 bg-amber-500/30 border border-amber-300/30 rounded-full pointer-events-none">
                <span className="text-[9px] font-semibold text-amber-100 uppercase tracking-wide">Shared</span>
              </div>
            )}

            {/* Name */}
            <div className="absolute bottom-0 left-0 right-0 p-2.5 pointer-events-none">
              <p className="text-xs font-semibold text-white leading-tight truncate">{loc.name}</p>
              {city && (
                <p className={`text-[10px] font-normal truncate ${isSharedResidency ? "text-purple-200/70" : isAdminShared ? "text-emerald-100/70" : isOtherShared ? "text-amber-100/70" : "text-white/60"}`}>
                  {city}
                </p>
              )}
              {occupantLabel && (
                <p className={`text-[10px] truncate ${isSharedResidency ? "text-purple-200/80" : isAdminShared ? "text-emerald-100/80" : isOtherShared ? "text-amber-100/80" : "text-white/70"}`}>
                  {occupantLabel}
                </p>
              )}
            </div>

            {/* Closed badge */}
            {isClosed && (
              <div className="absolute top-2 left-2 px-2 py-0.5 bg-black/60 rounded-full">
                <span className="text-[10px] font-semibold text-amber-400 uppercase tracking-wide">Closed</span>
              </div>
            )}

            {/* Selected checkmark */}
            {isSelected && (
              <div className="absolute top-2 right-2 w-6 h-6 bg-primary rounded-full flex items-center justify-center">
                <span className="text-white text-xs font-bold">✓</span>
              </div>
            )}
          </button>
        );
      })}
    </div>
  );
}