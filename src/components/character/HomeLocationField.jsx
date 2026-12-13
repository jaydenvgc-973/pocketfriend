import React, { useState, useEffect } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { base44 } from '@/api/base44Client';
import { MapPin, Check, AlertCircle } from 'lucide-react';
import { motion, AnimatePresence } from 'framer-motion';
import { useStableLocationReferences } from '@/hooks/useStableLocationReferences';
import { institutionalHomeSyncFields } from '@/lib/institutionalHome';
import { eligibleHomeLocations, canAssignAsHome } from '@/lib/residentialEligibility';

export default function HomeLocationField({ character, currentUser }) {
  const queryClient = useQueryClient();
  const [selectedLocationId, setSelectedLocationId] = useState(character?.current_home_location_id || '');
  const [showRepair, setShowRepair] = useState(false);
  const [isRepairingLink, setIsRepairingLink] = useState(false);
  const [saveError, setSaveError] = useState('');

  // Shared stable hook — same LKG rules and cache key as Home/Travel/Locations.
  // Reads from cache instantly when Home has already loaded the location list.
  const { locationsData: userLocations } = useStableLocationReferences(currentUser?.email);

  // Check for residence assignment on Locations page (fallback truth)
  const [locationPageHome, setLocationPageHome] = useState(null);
  useEffect(() => {
    // Scan all locations to see if this character is assigned as a resident
    for (const loc of userLocations) {
      const inResidents = (loc.resident_character_ids || []).includes(character?.id);
      const inResidentsArr = (loc.residents || []).some(r => r.character_id === character?.id);
      if (inResidents || inResidentsArr) {
        setLocationPageHome({ id: loc.id, name: loc.name });
        break;
      }
    }
  }, [userLocations, character?.id]);

  // Detect conflict: profile field doesn't match location page assignment
  const hasConflict = selectedLocationId !== locationPageHome?.id && locationPageHome;

  // Update character's home. An institutional HOME (jail, prison, hospital, residential
  // school) establishes that character's status at the same moment, through the same
  // existing fields every other system already reads.
  // Only this account's own locations, and locations carrying the established shared
  // residence designation. Shared access for visits, work, services or transport is not
  // residential eligibility.
  const homeOptions = (() => {
    const eligible = eligibleHomeLocations(userLocations, currentUser);
    // An existing assignment is never removed from the record or hidden from the field: it
    // is shown so nothing changes behind the user's back, and it is not re-selectable.
    const current = userLocations.find((loc) => loc.id === selectedLocationId) || null;
    if (current && !eligible.some((loc) => loc.id === current.id)) return [current, ...eligible];
    return eligible;
  })();

  const updateHomeMutation = useMutation({
    mutationFn: (homeLocId) => {
      const homeLocation = userLocations.find((loc) => loc.id === homeLocId) || null;
      // Enforced on save as well as in the list: a request that did not come from this
      // dropdown is still refused.
      if (homeLocId && !canAssignAsHome(homeLocation, currentUser)) {
        throw new Error(`${homeLocation?.name || 'That location'} is not available as a home for this account.`);
      }
      return base44.entities.Character.update(character.id, {
        current_home_location_id: homeLocId,
        ...institutionalHomeSyncFields(character, homeLocation),
      });
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['character', character.id] });
      setShowRepair(false);
      setSaveError('');
    },
    onError: (err) => setSaveError(err?.message || 'That home could not be saved.'),
  });

  const handleRepairLink = async () => {
    if (!locationPageHome?.id) return;
    setIsRepairingLink(true);
    try {
      await updateHomeMutation.mutateAsync(locationPageHome.id);
    } finally {
      setIsRepairingLink(false);
    }
  };

  if (character?.is_default) {
    return (
      <div className="bg-card border border-border rounded-2xl p-4">
        <p className="text-xs text-muted-foreground uppercase tracking-wider mb-2">Home Location</p>
        <p className="text-sm text-muted-foreground italic">Default character — home is fixed</p>
      </div>
    );
  }

  return (
    <div className="bg-card border border-border rounded-2xl p-4 space-y-3">
      <div className="flex items-start justify-between">
        <div className="flex items-center gap-2">
          <MapPin className="w-4 h-4 text-primary" />
          <p className="text-xs text-muted-foreground uppercase tracking-wider">Home Location</p>
        </div>
        {hasConflict && (
          <div className="flex items-center gap-1 px-2 py-1 rounded-lg bg-amber-500/10 border border-amber-500/30">
            <AlertCircle className="w-3 h-3 text-amber-500" />
            <span className="text-xs text-amber-600">Conflict detected</span>
          </div>
        )}
      </div>

      <div className="space-y-3">
        {/* Profile field selector */}
        <div>
          <label className="text-[10px] text-muted-foreground uppercase tracking-wider block mb-2">
            Set Home (Profile)
          </label>
          <select
            value={selectedLocationId}
            onChange={(e) => {
              setSelectedLocationId(e.target.value);
              updateHomeMutation.mutate(e.target.value);
            }}
            className="w-full h-10 px-3 rounded-lg bg-secondary border border-border text-foreground text-sm focus:ring-1 focus:ring-primary/50 outline-none"
          >
            <option value="">— Not set —</option>
            {homeOptions.map(loc => (
              <option key={loc.id} value={loc.id}>
                {loc.name}
              </option>
            ))}
          </select>
          {saveError && <p className="text-xs text-destructive mt-2">{saveError}</p>}
        </div>

        {/* Conflict display and repair button */}
        {hasConflict && (
          <AnimatePresence>
            <motion.div
              initial={{ opacity: 0, y: -4 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -4 }}
              className="p-3 rounded-lg bg-amber-500/5 border border-amber-500/20 space-y-2"
            >
              <p className="text-xs text-amber-700">
                This character's home is listed on the Locations page ({locationPageHome.name}), but the movement system is not reading it correctly.
              </p>
              <button
                onClick={handleRepairLink}
                disabled={isRepairingLink}
                className="w-full flex items-center justify-center gap-2 px-3 py-2 rounded-lg bg-amber-600/20 hover:bg-amber-600/30 text-amber-700 text-xs font-medium transition-colors disabled:opacity-50"
              >
                {isRepairingLink ? (
                  <>
                    <div className="w-3 h-3 rounded-full border-2 border-amber-700/30 border-t-amber-700 animate-spin" />
                    Repairing...
                  </>
                ) : (
                  <>
                    <Check className="w-3 h-3" />
                    Repair Home Link
                  </>
                )}
              </button>
            </motion.div>
          </AnimatePresence>
        )}

        {/* Show current resolved home if no conflict */}
        {!selectedLocationId && !locationPageHome && (
          <p className="text-xs text-muted-foreground">No permanent app home assigned. Character will use fallback sleep/location logic.</p>
        )}
        {!selectedLocationId && locationPageHome && !showRepair && (
          <p className="text-xs text-blue-500">Home found on Locations page: {locationPageHome.name}</p>
        )}
      </div>
    </div>
  );
}