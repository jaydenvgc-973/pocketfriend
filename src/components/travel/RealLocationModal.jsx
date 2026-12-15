import React, { useState } from 'react';
import { base44 } from '@/api/base44Client';
import { motion, AnimatePresence } from 'framer-motion';
import { Search, MapPin, Check, AlertCircle, Loader, ChevronRight, Clock, Sparkles, ArrowLeft, ExternalLink } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';

const CATEGORY_EMOJI = {
  home: '🏠', hotel: '🏨', food_drink: '🍽️', gym: '🏋️', social: '🎳', outdoor: '🌳',
  medical: '🏥', grocery: '🛒', education: '🏫', business: '🏢', religion: '🛐',
  public: '🏛️', transportation: '🚉', generic: '📍',
};

const CATEGORY_LABEL = {
  home: 'Residence', hotel: 'Hotel', food_drink: 'Food & drink', gym: 'Gym',
  social: 'Entertainment', outdoor: 'Outdoors', medical: 'Medical', grocery: 'Grocery',
  education: 'Education', business: 'Business', religion: 'Worship', public: 'Public place',
  transportation: 'Transit', generic: 'Place',
};

const ZONE_IMAGES_TO_GENERATE = 6;

export default function RealLocationModal({ isOpen, onClose, onConfirm }) {
  const [query, setQuery] = useState('');
  // idle | searching | results | enriching | generating | ready | error
  const [status, setStatus] = useState('idle');
  const [candidates, setCandidates] = useState([]);
  const [place, setPlace] = useState(null);
  const [selected, setSelected] = useState(null);
  const [progress, setProgress] = useState(null);
  const [errorMsg, setErrorMsg] = useState(null);

  const reset = () => {
    setQuery('');
    setStatus('idle');
    setCandidates([]);
    setPlace(null);
    setSelected(null);
    setProgress(null);
    setErrorMsg(null);
  };

  const handleClose = () => { reset(); onClose(); };

  const handleSearch = async () => {
    if (!query.trim()) { setErrorMsg('Enter a place to search for.'); return; }
    setStatus('searching');
    setErrorMsg(null);
    setCandidates([]);
    setPlace(null);

    try {
      const res = await base44.functions.invoke('validateRealLocation', { query: query.trim() });
      const data = res.data;
      if (data.error) { setStatus('error'); setErrorMsg(data.error); return; }
      if (data.status === 'not_found') {
        setStatus('error');
        setErrorMsg(data.message || 'No place matched that search.');
        return;
      }
      setCandidates(data.candidates || []);
      setStatus('results');
    } catch (err) {
      setStatus('error');
      setErrorMsg(err?.message || 'Search failed. Please try again.');
    }
  };

  /** Selecting a result gathers the place's details, then fills any zone that has no photo. */
  const handleSelect = async (candidate) => {
    setSelected(candidate);
    setPlace(null);
    setErrorMsg(null);
    setStatus('enriching');

    try {
      const confirmRes = await base44.functions.invoke('validateRealLocation', {
        confirmPlaceKey: candidate.place_key,
        candidate,
      });
      const saved = confirmRes.data?.place;
      if (!saved?.id) throw new Error(confirmRes.data?.error || 'That place could not be saved.');

      const enrichRes = await base44.functions.invoke('enrichRealLocation', { placeKey: saved.place_key });
      const enriched = enrichRes.data?.place;
      if (!enriched) throw new Error(enrichRes.data?.error || 'Could not gather this place.');

      let current = enriched;

      const missing = (enriched.zones || []).filter((z) => (z.image_count || 0) === 0);
      const toGenerate = missing.slice(0, ZONE_IMAGES_TO_GENERATE);
      if (toGenerate.length > 0) {
        setStatus('generating');
        const zoneResults = { ...Object.fromEntries((enriched.zones || []).map((z) => [z.zone_name, z])) };
        for (let i = 0; i < toGenerate.length; i += 1) {
          const zone = toGenerate[i];
          setProgress({ zone: zone.zone_name, index: i + 1, total: toGenerate.length });
          const genRes = await base44.functions.invoke('generateRealLocationZoneImage', {
            placeKey: enriched.place_key,
            zoneName: zone.zone_name,
          });
          const urls = genRes.data?.zone?.image_urls;
          if (Array.isArray(urls) && urls.length > 0) {
            zoneResults[zone.zone_name] = { ...zone, image_urls: urls, image_count: urls.length, generated: true };
          }
        }
        current = {
          ...enriched,
          zones: (enriched.zones || []).map((z) => zoneResults[z.zone_name] || z),
        };
      }

      setProgress(null);
      setPlace({ ...current, id: saved.id, saved_location_id: saved.id });
      setStatus('ready');
    } catch (err) {
      setProgress(null);
      setStatus('error');
      setErrorMsg(err?.message || 'Could not prepare this place.');
    }
  };

  const handleGoThere = () => {
    if (!place) return;
    onConfirm({
      name: place.name,
      address: place.address,
      latitude: selected?.latitude,
      longitude: selected?.longitude,
      category: place.category,
      hours: selected?.hours || null,
      image_url: place.image_url || null,
      verifiedLocationId: place.id,
    });
    handleClose();
  };

  const backToResults = () => {
    setPlace(null);
    setSelected(null);
    setProgress(null);
    setErrorMsg(null);
    setStatus(candidates.length > 0 ? 'results' : 'idle');
  };

  if (!isOpen) return null;

  const busy = status === 'searching' || status === 'enriching' || status === 'generating';
  const totalPhotos = (place?.photos || []).length;
  const totalViews = (place?.street_views || []).length;

  return (
    <AnimatePresence>
      <motion.div
        initial={{ opacity: 0 }}
        animate={{ opacity: 1 }}
        exit={{ opacity: 0 }}
        className="fixed inset-0 z-50 flex items-end justify-center bg-black/60"
        onClick={() => !busy && handleClose()}
      >
        <motion.div
          initial={{ y: 80, opacity: 0 }}
          animate={{ y: 0, opacity: 1 }}
          exit={{ y: 80, opacity: 0 }}
          className="w-full max-w-lg bg-card border border-border rounded-t-2xl p-5 space-y-4 max-h-[88vh] overflow-y-auto"
          onClick={(e) => e.stopPropagation()}
        >
          <div className="flex items-start justify-between gap-2">
            <div className="space-y-0.5">
              <h3 className="text-sm font-semibold text-foreground flex items-center gap-2">
                <MapPin className="w-4 h-4 text-primary" /> Visit a Real Location
              </h3>
              <p className="text-xs text-muted-foreground">
                Search anywhere in the world — a name with a city, region, country, postal code or full address.
              </p>
            </div>
            {status !== 'idle' && !busy && (
              <button onClick={backToResults} className="text-[11px] text-muted-foreground flex items-center gap-1 flex-shrink-0">
                <ArrowLeft className="w-3 h-3" /> Back
              </button>
            )}
          </div>

          {/* Search */}
          {(status === 'idle' || status === 'searching' || status === 'results' || status === 'error') && (
            <div className="flex gap-2">
              <Input
                placeholder="e.g. Lucky Strike Lanes, Chicago"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                disabled={status === 'searching'}
                onKeyDown={(e) => e.key === 'Enter' && !busy && handleSearch()}
              />
              <Button onClick={handleSearch} disabled={status === 'searching' || !query.trim()} className="gap-1.5 flex-shrink-0">
                {status === 'searching' ? <Loader className="w-4 h-4 animate-spin" /> : <Search className="w-4 h-4" />}
              </Button>
            </div>
          )}

          {errorMsg && (
            <div className="p-3 rounded-xl bg-red-500/10 border border-red-500/30 flex items-start gap-2">
              <AlertCircle className="w-4 h-4 text-red-400 flex-shrink-0 mt-0.5" />
              <p className="text-xs text-red-400">{errorMsg}</p>
            </div>
          )}

          {/* Results — name, full address, country and category, so branches are distinguishable */}
          {status === 'results' && (
            <div className="space-y-2">
              <p className="text-[11px] text-muted-foreground uppercase tracking-wider">{candidates.length} places found</p>
              {candidates.map((c) => (
                <button
                  key={c.place_key}
                  onClick={() => handleSelect(c)}
                  className="w-full text-left p-3 rounded-xl bg-secondary border border-border hover:border-primary/40 transition-all space-y-1"
                >
                  <div className="flex items-start justify-between gap-2">
                    <span className="text-sm font-semibold text-foreground flex items-start gap-2">
                      <span>{CATEGORY_EMOJI[c.category] || '📍'}</span>
                      <span className="leading-tight">{c.name}</span>
                    </span>
                    <ChevronRight className="w-4 h-4 text-muted-foreground flex-shrink-0 mt-0.5" />
                  </div>
                  {c.address && <p className="text-xs text-muted-foreground leading-snug">{c.address}</p>}
                  <div className="flex flex-wrap items-center gap-1.5 pt-0.5">
                    <span className="text-[10px] px-2 py-0.5 rounded-full bg-primary/10 text-primary">
                      {CATEGORY_LABEL[c.category] || 'Place'}
                    </span>
                    {c.country && <span className="text-[10px] text-muted-foreground">{c.country}</span>}
                    {c.linked_location_reference_id && (
                      <span className="text-[10px] px-2 py-0.5 rounded-full bg-green-500/10 text-green-400">Saved destination</span>
                    )}
                  </div>
                </button>
              ))}
              <p className="text-[10px] text-muted-foreground text-center pt-1">
                Every branch of a business is listed separately.
              </p>
            </div>
          )}

          {/* Gathering */}
          {(status === 'enriching' || status === 'generating') && (
            <div className="p-4 rounded-xl bg-secondary border border-border space-y-2">
              <div className="flex items-center gap-2">
                <Loader className="w-4 h-4 text-primary animate-spin" />
                <p className="text-sm text-foreground">
                  {status === 'enriching' ? 'Gathering this place’s details…' : `Creating an image for ${progress?.zone}…`}
                </p>
              </div>
              <p className="text-[11px] text-muted-foreground">
                {status === 'enriching'
                  ? `Checking the official pages, photos and street views of ${selected?.name}.`
                  : `Room ${progress?.index} of ${progress?.total}. Only spaces without a real photo are created.`}
              </p>
            </div>
          )}

          {/* Ready */}
          {status === 'ready' && place && (
            <div className="space-y-3">
              <div className="rounded-xl border border-border overflow-hidden">
                {place.image_url && (
                  <img src={place.image_url} alt={place.name} className="w-full h-36 object-cover" />
                )}
                <div className="p-3 space-y-2">
                  <div className="flex items-start gap-2">
                    <Check className="w-4 h-4 text-green-400 flex-shrink-0 mt-0.5" />
                    <div className="min-w-0">
                      <p className="text-sm font-semibold text-foreground leading-tight">
                        {CATEGORY_EMOJI[place.category] || '📍'} {place.name}
                      </p>
                      <p className="text-xs text-muted-foreground leading-snug">{place.address}</p>
                    </div>
                  </div>

                  {place.description && (
                    <p className="text-xs text-foreground/80 leading-relaxed">
                      {place.description}
                    </p>
                  )}
                  {place.description_source !== 'none' && place.description_source_url && (
                    <a
                      href={place.description_source_url}
                      target="_blank"
                      rel="noreferrer"
                      className="text-[10px] text-primary flex items-center gap-1"
                    >
                      <ExternalLink className="w-3 h-3" />
                      {place.description_source === 'wikipedia' ? 'Wikipedia' : 'Official page'}
                    </a>
                  )}

                  {(place.facilities || []).length > 0 && (
                    <div className="flex flex-wrap gap-1">
                      {place.facilities.map((f) => (
                        <span key={f} className="text-[10px] px-2 py-0.5 rounded-full bg-secondary text-muted-foreground">{f}</span>
                      ))}
                    </div>
                  )}

                  <div className="flex flex-wrap items-center gap-2 text-[10px] text-muted-foreground">
                    <span className="px-2 py-0.5 rounded-full bg-primary/10 text-primary">{CATEGORY_LABEL[place.category] || 'Place'}</span>
                    {selected?.hours && <span className="flex items-center gap-1"><Clock className="w-3 h-3" /> {selected.hours}</span>}
                    {totalPhotos > 0 && <span>{totalPhotos} photos</span>}
                    {totalViews > 0 && <span>{totalViews} street views</span>}
                  </div>
                </div>
              </div>

              {/* Zones — every image of a zone stays with that zone */}
              <div className="space-y-1">
                <p className="text-[10px] text-muted-foreground uppercase tracking-wider">
                  {(place.zones || []).length} areas inside
                </p>
                {(place.zones || []).map((zone) => (
                  <div key={zone.zone_name} className="flex items-center gap-2 p-2 rounded-lg bg-secondary/60 border border-border">
                    {(zone.image_urls || [])[0] ? (
                      <img src={(zone.image_urls || [])[0]} alt={zone.zone_name} className="w-9 h-9 rounded object-cover flex-shrink-0" />
                    ) : (
                      <span className="w-9 h-9 rounded bg-secondary flex items-center justify-center flex-shrink-0">
                        <Sparkles className="w-3.5 h-3.5 text-muted-foreground" />
                      </span>
                    )}
                    <span className="flex-1 min-w-0">
                      <span className="block text-xs text-foreground truncate">{zone.zone_name}</span>
                      <span className="block text-[10px] text-muted-foreground">
                        {(zone.image_urls || []).length > 0
                          ? `${(zone.image_urls || []).length} image${(zone.image_urls || []).length === 1 ? '' : 's'}`
                          : zone.generated ? 'Image created' : 'No image'}
                      </span>
                    </span>
                  </div>
                ))}
              </div>

              <div className="flex gap-2">
                <Button variant="outline" className="flex-1" onClick={backToResults}>Try Another</Button>
                <Button className="flex-1 gap-2" onClick={handleGoThere}>
                  <Check className="w-4 h-4" /> Go There
                </Button>
              </div>
            </div>
          )}

          {status !== 'ready' && (
            <Button variant="ghost" size="sm" className="w-full text-muted-foreground" onClick={handleClose} disabled={busy}>
              Cancel
            </Button>
          )}
        </motion.div>
      </motion.div>
    </AnimatePresence>
  );
}