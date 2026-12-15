import React, { useState, useEffect, useRef } from "react";
import { createPortal } from "react-dom";
import { motion } from "framer-motion";
import { X, ChevronLeft, ChevronRight, Home, Loader2 } from "lucide-react";
import { base44 } from "@/api/base44Client";
import { listingTourZones } from "@/lib/realEstateListings";

/**
 * RealtorTourModal — the guided tour of one residence.
 *
 * The tour walks the rooms that belong to the residence itself (its own zones, pictures and
 * descriptions), narrated by the account's realtor. The realtor is a real character created
 * through the existing temporary-NPC lifecycle (ensureRealtor), so after the tour closes
 * they stay in the scene with the same face, the same outfit and their own conversation.
 *
 * What the tour says about each room is recorded as the realtor's own memory of the
 * property, so they can answer questions about it afterwards.
 */
export default function RealtorTourModal({
  isOpen,
  location,
  unit = null,
  realtor: realtorProp = null,
  realtorLocationId = null,
  realtorLocationName = null,
  onRealtorReady,
  onAddRealtor,
  onClose,
}) {
  const [currentZoneIdx, setCurrentZoneIdx] = useState(0);
  const [commentary, setCommentary] = useState({});
  const [isLoading, setIsLoading] = useState(false);
  const [realtor, setRealtor] = useState(realtorProp);
  const notesRef = useRef({});
  const realtorRef = useRef(realtorProp);

  const listing = { location, unit };
  const zones = (() => {
    const own = listingTourZones(listing).filter((z) => z?.zone_name);
    if (own.length > 0) return own;
    return [
      { zone_name: "Front Exterior" },
      { zone_name: "Living Room" },
      { zone_name: "Kitchen" },
      { zone_name: "Bedroom" },
      { zone_name: "Bathroom" },
    ];
  })();

  const currentZone = zones[currentZoneIdx];
  const placeName = unit ? `${location?.name} · ${unit.unit_name}` : location?.name;

  useEffect(() => {
    realtorRef.current = realtor;
  }, [realtor]);

  // The realtor is the account's own — reused when they already exist, created once when not.
  useEffect(() => {
    if (!isOpen || realtorProp?.id) { setRealtor(realtorProp); return; }
    let cancelled = false;
    (async () => {
      try {
        const res = await base44.functions.invoke("ensureRealtor", {
          location_id: realtorLocationId || location?.id || null,
          location_name: realtorLocationName || location?.name || "VGC Realty",
          realty_name: realtorLocationName || "VGC Realty",
        });
        const person = res?.data?.realtor;
        if (cancelled || !person?.id) return;
        setRealtor(person);
        onRealtorReady?.(person);
        onAddRealtor?.(person);
      } catch (err) {
        console.warn("[RealtorTourModal] realtor unavailable:", err?.message);
      }
    })();
    return () => { cancelled = true; };
  }, [isOpen, realtorProp?.id, location?.id]);

  const getZoneCommentary = async (zone) => {
    const zoneName = zone?.zone_name;
    if (!zoneName || commentary[zoneName]) return;
    setIsLoading(true);
    try {
      const agent = realtorRef.current?.name || "the realtor";
      const result = await base44.integrations.Core.InvokeLLM({
        prompt: `You are ${agent}, a real estate agent showing ${placeName}.
You are standing in the ${zoneName}${zone?.zone_description ? ` — ${zone.zone_description}` : ""}.
${location?.description ? `Property description: ${location.description}` : ""}
Give a 2-3 sentence natural, specific description of this room as its realtor would. Use only what this property actually has. Warm and honest, never a hard sell, and never invent features it does not have.`,
      });
      const text = String(result || "").trim();
      if (!text) return;
      notesRef.current[zoneName] = text;
      setCommentary((prev) => ({ ...prev, [zoneName]: text }));
    } catch {
      // The realtor says nothing rather than inventing a description.
    } finally {
      setIsLoading(false);
    }
  };

  const handleZoneChange = (idx) => {
    setCurrentZoneIdx(idx);
    getZoneCommentary(zones[idx]);
  };

  useEffect(() => {
    if (isOpen && currentZone) getZoneCommentary(currentZone);
  }, [isOpen]);

  // Closing keeps what was said as the realtor's knowledge of this property.
  const handleClose = () => {
    const zoneNotes = Object.entries(notesRef.current).map(([zone_name, note]) => ({ zone_name, note }));
    const person = realtorRef.current;
    if (person?.id && zoneNotes.length > 0) {
      base44.functions.invoke("recordRealtorTourKnowledge", {
        realtor_character_id: person.id,
        location_id: location?.id || null,
        property_name: location?.name || "",
        unit_name: unit?.unit_name || "",
        zone_notes: zoneNotes,
      }).catch(() => {});
    }
    onClose?.();
  };

  if (!isOpen) return null;

  const zoneImage = currentZone?.image_urls?.[0] || location?.image_urls?.[0] || null;
  const realtorInitial = (realtor?.name || "R").trim().charAt(0).toUpperCase();

  return createPortal(
    <motion.div
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      exit={{ opacity: 0 }}
      className="fixed inset-0 z-50 flex items-end justify-center bg-black/60"
      onClick={handleClose}
    >
      <motion.div
        initial={{ y: 80, opacity: 0 }}
        animate={{ y: 0, opacity: 1 }}
        exit={{ y: 80, opacity: 0 }}
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-lg bg-card border border-border rounded-t-2xl overflow-hidden max-h-[85vh] flex flex-col"
      >
        <div className="flex items-center gap-3 px-4 py-3 border-b border-border flex-shrink-0">
          <div className="w-8 h-8 rounded-full bg-primary/20 flex items-center justify-center overflow-hidden flex-shrink-0">
            {realtor?.avatar_url
              ? <img src={realtor.avatar_url} alt={realtor?.name} className="w-full h-full object-cover" />
              : <Home className="w-4 h-4 text-primary" />}
          </div>
          <div className="flex-1 min-w-0">
            <p className="text-sm font-semibold text-foreground">Property Tour</p>
            <p className="text-xs text-muted-foreground truncate">
              with {realtor?.name || "your realtor"} · Realtor
            </p>
          </div>
          <button onClick={handleClose} className="text-muted-foreground hover:text-foreground" title="Close tour">
            <X className="w-4 h-4" />
          </button>
        </div>

        {zoneImage && (
          <div className="h-44 flex-shrink-0 overflow-hidden relative">
            <img src={zoneImage} alt={currentZone?.zone_name} className="w-full h-full object-cover" />
            <div className="absolute inset-0 bg-gradient-to-t from-black/50 to-transparent" />
            <div className="absolute bottom-2 left-3">
              <p className="text-sm font-semibold text-white">{currentZone?.zone_name}</p>
            </div>
          </div>
        )}

        <div className="flex-1 overflow-y-auto p-4 space-y-4">
          <div className="flex items-center justify-between gap-2">
            <div className="min-w-0">
              <h3 className="text-base font-semibold text-foreground truncate">{placeName}</h3>
              {!zoneImage && <p className="text-xs text-muted-foreground">{currentZone?.zone_name}</p>}
            </div>
          </div>

          <div className="bg-secondary/50 rounded-xl p-3 space-y-2">
            <div className="flex items-center gap-2">
              <div className="w-6 h-6 rounded-full bg-primary/20 flex items-center justify-center flex-shrink-0 overflow-hidden">
                {realtor?.avatar_url
                  ? <img src={realtor.avatar_url} alt={realtor?.name} className="w-full h-full object-cover" />
                  : <span className="text-xs font-bold text-primary">{realtorInitial}</span>}
              </div>
              <p className="text-xs font-medium text-foreground">{realtor?.name || "Your realtor"}</p>
            </div>
            {isLoading ? (
              <div className="flex gap-1 pl-8 items-center">
                <div className="w-1.5 h-1.5 rounded-full bg-muted-foreground typing-dot-1" />
                <div className="w-1.5 h-1.5 rounded-full bg-muted-foreground typing-dot-2" />
                <div className="w-1.5 h-1.5 rounded-full bg-muted-foreground typing-dot-3" />
              </div>
            ) : (
              <p className="text-sm text-foreground pl-8 leading-relaxed">
                {commentary[currentZone?.zone_name]
                  || (currentZone?.zone_description || "Let me show you this area...")}
              </p>
            )}
          </div>

          <div className="flex gap-1.5 flex-wrap">
            {zones.map((zone, idx) => (
              <button
                key={`${zone.zone_name}_${idx}`}
                onClick={() => handleZoneChange(idx)}
                className={`px-3 py-1.5 rounded-lg text-xs font-medium transition-all ${
                  idx === currentZoneIdx
                    ? "bg-primary text-primary-foreground"
                    : "bg-secondary text-muted-foreground hover:bg-secondary/80"
                }`}
              >
                {zone.zone_name}
              </button>
            ))}
          </div>

          <div className="flex gap-2">
            <button
              onClick={() => handleZoneChange((currentZoneIdx - 1 + zones.length) % zones.length)}
              className="flex-1 flex items-center justify-center gap-2 p-2.5 rounded-xl bg-secondary hover:bg-secondary/80 transition-colors text-sm text-foreground"
            >
              <ChevronLeft className="w-4 h-4" /> Previous
            </button>
            <button
              onClick={() => handleZoneChange((currentZoneIdx + 1) % zones.length)}
              className="flex-1 flex items-center justify-center gap-2 p-2.5 rounded-xl bg-primary text-primary-foreground hover:bg-primary/90 transition-colors text-sm"
            >
              Next <ChevronRight className="w-4 h-4" />
            </button>
          </div>

          <p className="text-[10px] text-muted-foreground text-center flex items-center justify-center gap-1">
            <Loader2 className={`w-3 h-3 ${realtor?.id ? "hidden" : "animate-spin"}`} />
            {realtor?.id
              ? "Touring does not commit you to anything."
              : "Your realtor is on the way…"}
          </p>
        </div>
      </motion.div>
    </motion.div>,
    document.body
  );
}