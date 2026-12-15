import React from "react";
import { Home, Lock, Users } from "lucide-react";
import { listingLabel } from "@/lib/realEstateListings";

/**
 * RealEstateListingCard — one residence on VGC Realty's list.
 *
 * It shows what the residence actually is: the property and the unit inside it, who is
 * already assigned to it, and whether its own Residence Assignment Lock is active. Being
 * occupied is not the same as being unavailable — an unlocked residence still takes a
 * roommate. A locked one cannot take anyone else.
 */
export default function RealEstateListingCard({ listing, occupantNames = [], onSelect }) {
  const occupied = occupantNames.length > 0;
  const image = listing.unit
    ? (listing.unit.zone_images || [])[0]?.url
    : (listing.location.image_urls || [])[0];

  return (
    <button
      onClick={() => onSelect(listing)}
      className="w-full flex items-center gap-3 p-2.5 rounded-xl bg-secondary/60 border border-border hover:border-primary/40 transition-colors text-left"
    >
      <div className="w-11 h-11 rounded-lg bg-secondary overflow-hidden flex items-center justify-center flex-shrink-0">
        {image
          ? <img src={image} alt={listing.name} className="w-full h-full object-cover" />
          : <Home className="w-4 h-4 text-muted-foreground" />}
      </div>
      <div className="flex-1 min-w-0">
        <p className="text-sm font-medium text-foreground truncate">{listingLabel(listing)}</p>
        <p className="text-[10px] text-muted-foreground truncate">
          {listing.unit ? listing.location.name : "Whole residence"}
          {listing.location.city ? ` · ${listing.location.city}` : ""}
        </p>
        <div className="flex items-center gap-2 mt-0.5">
          {occupied ? (
            <span className="text-[10px] text-foreground/70 flex items-center gap-1">
              <Users className="w-3 h-3" /> {occupantNames.join(", ")}
            </span>
          ) : (
            <span className="text-[10px] text-emerald-400">Empty · available</span>
          )}
          {listing.locked && (
            <span className="text-[10px] text-amber-400 flex items-center gap-1">
              <Lock className="w-3 h-3" /> Locked
            </span>
          )}
          {occupied && !listing.locked && (
            <span className="text-[10px] text-primary">Roommate OK</span>
          )}
        </div>
      </div>
    </button>
  );
}