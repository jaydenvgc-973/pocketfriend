import React, { useEffect, useMemo, useState } from "react";
import { createPortal } from "react-dom";
import { motion } from "framer-motion";
import { X, Building2, ArrowRight, DoorOpen, MapPin, Home } from "lucide-react";
import { Button } from "@/components/ui/button";
import { base44 } from "@/api/base44Client";
import RealEstateListingCard from "@/components/realestate/RealEstateListingCard";
import MoveInPopup from "@/components/travel/MoveInPopup";
import { buildRealEstateListings, listingLabel } from "@/lib/realEstateListings";

/**
 * RealEstateListingsModal — what VGC Realty shows this account.
 *
 * It lists the residences the account's characters may actually move into (its own homes
 * and the established shared residences, each apartment separately), with occupancy and
 * lock status read from the residences themselves. Selecting one offers the existing tour,
 * the existing travel, and the existing Move Confirmation — nothing here replaces them.
 *
 * The realtor is the account's own: reused if they are still present, created through the
 * existing temporary-NPC lifecycle if not.
 */
export default function RealEstateListingsModal({
  open,
  mode = "browse",
  locations = [],
  currentUser = null,
  characters = [],
  broughtCharacters = [],
  realty = null,
  realtor = null,
  onRealtorReady,
  onClose,
  onTravel,
  onTour,
  onMoveIn,
  // Somebody has to be here to go and look: a tour travels the people in this scene.
  canTravel = true,
}) {
  const [selected, setSelected] = useState(null);
  const [moveListing, setMoveListing] = useState(null);
  const [saving, setSaving] = useState(false);
  const [agent, setAgent] = useState(realtor);

  const listings = useMemo(
    () => buildRealEstateListings({ locations, currentUser }),
    [locations, currentUser?.email, locations.length]
  );

  useEffect(() => { setAgent(realtor); }, [realtor?.id]);

  // The realtor is present for the visit itself, not only while a tour is open.
  useEffect(() => {
    if (!open || agent?.id || realtor?.id) return;
    let cancelled = false;
    (async () => {
      try {
        const res = await base44.functions.invoke("ensureRealtor", {
          location_id: realty?.id || null,
          location_name: realty?.name || "VGC Realty",
          realty_name: realty?.name || "VGC Realty",
        });
        const person = res?.data?.realtor;
        if (cancelled || !person?.id) return;
        setAgent(person);
        onRealtorReady?.(person);
      } catch (err) {
        console.warn("[RealEstateListingsModal] realtor unavailable:", err?.message);
      }
    })();
    return () => { cancelled = true; };
  }, [open, agent?.id, realtor?.id, realty?.id]);

  if (!open) return null;

  // Who is assigned to a residence — read from the place's own resident list, so a
  // resident belonging to another account is still named correctly.
  const occupantNamesFor = (listing) => {
    const residentNames = new Map(
      (listing.location.residents || [])
        .filter((r) => r?.character_id)
        .map((r) => [r.character_id, r.character_name])
    );
    return listing.occupantIds
      .map((id) => residentNames.get(id) || characters.find((c) => c.id === id)?.name)
      .filter(Boolean);
  };

  const handleApproveMove = (payload) => {
    if (!moveListing) return;
    setSaving(true);
    Promise.resolve(onMoveIn?.({ listing: moveListing, ...payload }))
      .finally(() => { setSaving(false); setMoveListing(null); });
  };

  return createPortal(
    <motion.div
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      className="fixed inset-0 z-50 flex items-end justify-center bg-black/60 p-4"
      onClick={onClose}
    >
      <motion.div
        initial={{ y: 80, opacity: 0 }}
        animate={{ y: 0, opacity: 1 }}
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-lg bg-card border border-border rounded-2xl max-h-[85vh] flex flex-col overflow-hidden"
      >
        <div className="flex items-center gap-3 px-4 py-3 border-b border-border flex-shrink-0">
          <div className="w-8 h-8 rounded-full bg-primary/20 flex items-center justify-center flex-shrink-0">
            <Building2 className="w-4 h-4 text-primary" />
          </div>
          <div className="flex-1 min-w-0">
            <p className="text-sm font-semibold text-foreground">{realty?.name || "Real Estate"}</p>
            <p className="text-xs text-muted-foreground truncate">
              {mode === "move" ? "Choose a residence to move into" : mode === "tour" ? "Choose a property to tour" : "Available apartments & homes"}
            </p>
          </div>
          <button onClick={onClose} className="text-muted-foreground hover:text-foreground" title="Close">
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto p-4 space-y-3">
          {!selected && (
            <>
              {listings.length === 0 && (
                <p className="text-xs text-muted-foreground text-center py-6">
                  There are no residences available to this account right now.
                </p>
              )}
              {listings.map((listing) => (
                <RealEstateListingCard
                  key={listing.id}
                  listing={listing}
                  occupantNames={occupantNamesFor(listing)}
                  onSelect={setSelected}
                />
              ))}
            </>
          )}

          {selected && (
            <div className="space-y-3">
              <button onClick={() => setSelected(null)} className="text-[11px] text-primary underline">
                ← All properties
              </button>
              {(selected.unit?.zone_images?.[0]?.url || selected.location.image_urls?.[0]) && (
                <div className="h-36 rounded-xl overflow-hidden">
                  <img
                    src={selected.unit?.zone_images?.[0]?.url || selected.location.image_urls?.[0]}
                    alt={selected.name}
                    className="w-full h-full object-cover"
                  />
                </div>
              )}
              <div>
                <h3 className="text-base font-semibold text-foreground">{listingLabel(selected)}</h3>
                <p className="text-xs text-muted-foreground">
                  {selected.location.description || "A residential property."}
                </p>
              </div>
              <div className="flex flex-wrap gap-2 text-[10px]">
                <span className="px-2 py-0.5 rounded-full bg-secondary text-muted-foreground">
                  {(selected.location.zones || []).length} areas
                </span>
                {occupantNamesFor(selected).length > 0 ? (
                  <span className="px-2 py-0.5 rounded-full bg-secondary text-foreground/80">
                    {occupantNamesFor(selected).join(", ")}
                  </span>
                ) : (
                  <span className="px-2 py-0.5 rounded-full bg-secondary text-emerald-400">Empty</span>
                )}
                {selected.locked && (
                  <span className="px-2 py-0.5 rounded-full bg-secondary text-amber-400">
                    Locked — no additional move-ins
                  </span>
                )}
              </div>

              <div className="space-y-2">
                {/* A tour happens at the property: the character travels there through the
                    existing scene transition and the existing Property Tour opens on arrival. */}
                <Button
                  className="w-full rounded-xl"
                  disabled={mode === "move" ? (selected.locked || broughtCharacters.length === 0) : !canTravel}
                  onClick={() => (mode === "move" ? setMoveListing(selected) : onTour?.(selected))}
                  title={mode === "move" && selected.locked ? "This residence is locked against additional move-ins" : undefined}
                >
                  {mode === "move"
                    ? <><Home className="w-4 h-4" /> Move in</>
                    : <><DoorOpen className="w-4 h-4" /> Tour this property</>}
                </Button>
                <Button
                  variant="outline"
                  className="w-full rounded-xl"
                  onClick={() => onTravel?.(selected)}
                >
                  <MapPin className="w-4 h-4" /> Go there <ArrowRight className="w-3 h-3" />
                </Button>
                {mode !== "move" && (
                  <Button
                    variant="outline"
                    className="w-full rounded-xl"
                    disabled={selected.locked || broughtCharacters.length === 0}
                    onClick={() => setMoveListing(selected)}
                    title={selected.locked ? "This residence is locked against additional move-ins" : undefined}
                  >
                    Move in
                  </Button>
                )}
                {selected.locked && (
                  <p className="text-[10px] text-muted-foreground text-center">
                    The residents locked this residence against additional move-ins.
                  </p>
                )}
              </div>
            </div>
          )}
        </div>
      </motion.div>

      {moveListing && broughtCharacters[0] && (
        <MoveInPopup
          isOpen={!!moveListing}
          character={broughtCharacters[0]}
          sourceHome={locations.find((l) => l.id === broughtCharacters[0]?.current_home_location_id) || null}
          destinationHome={moveListing.location}
          allCharacters={characters}
          broughtCharacters={broughtCharacters}
          isLoading={saving}
          onApprove={handleApproveMove}
          onClose={() => setMoveListing(null)}
        />
      )}
    </motion.div>,
    document.body
  );
}