import React, { useState } from "react";
import { Plus, Trash2, Users, ChevronDown, ChevronUp } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import SpaceZoneCreator from "@/components/location/SpaceZoneCreator";
import WorkplaceZoneImages from "@/components/location/WorkplaceZoneImages";
import { communalDescription } from "@/lib/communalSpaces";

/**
 * CommunalSpacesSection — the third internal location type, beside Living Spaces and
 * Workspaces.
 *
 * A park, a beach, a public plaza, a communal courtyard, a playground: a place inside a
 * property or a World that is neither a business nor a residence, yet is its own place
 * with its own rooms, pictures, description, setting, city and Entry Point.
 *
 * It uses what the place already has — an environment of type `community` on
 * LocationReference.environments (the same record Places already writes) — so nothing new
 * is stored and no existing location, zone or environment is converted. The space's own
 * description and Entry Point use the same per-space map district references already use.
 *
 * Works for a World and for an ordinary property alike, and imposes no employment or
 * residential requirement.
 */
export default function CommunalSpacesSection({
  environments = [],
  onChange,
  zones = [],
  onChangeZones = null,
  housingContext = {},
  onChangeHousingContext = null,
  worldCity = "",
  isWorld = false,
  locationName = "",
  category = "",
  subtype = [],
  locationDescription = "",
  onAddZoneImage = null,
  onRemoveZoneImage = null,
}) {
  const [open, setOpen] = useState(false);
  const [adding, setAdding] = useState(false);
  const [name, setName] = useState("");
  const [description, setDescription] = useState("");
  const [setting, setSetting] = useState("");
  const [city, setCity] = useState(worldCity || "");
  const [rooms, setRooms] = useState([]);
  const [entryPoint, setEntryPoint] = useState(false);

  const spaces = (environments || []).filter((env) => env?.id && env?.name && env.type === "community");
  const zoneNames = (zones || []).map((z) => z?.zone_name).filter(Boolean);

  const patch = (id, updates) => onChange(environments.map((env) => (env.id === id ? { ...env, ...updates } : env)));

  const setContext = (key, value) => {
    if (!onChangeHousingContext) return;
    const next = { ...(housingContext || {}) };
    if (value) next[key] = value;
    else delete next[key];
    onChangeHousingContext(next);
  };

  const resetForm = () => {
    setName("");
    setDescription("");
    setSetting("");
    setCity(worldCity || "");
    setRooms([]);
    setEntryPoint(false);
    setAdding(false);
  };

  const addSpace = () => {
    const cleanName = name.trim();
    if (!cleanName) return;
    const id = `env_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
    onChange([
      ...(environments || []),
      {
        id,
        name: cleanName,
        type: "community",
        follows_business_hours: true,
        zone_names: rooms,
        physical_setting: setting || undefined,
        city: city.trim() || undefined,
      },
    ]);
    if (description.trim()) setContext(`communal_desc:${id}`, description.trim());
    if (entryPoint) setContext(`space_entry:${id}`, "true");
    resetForm();
  };

  // A room created here belongs to this space: it is added to the place's own zones and
  // assigned to the space in one step, so it never has to be created somewhere else first.
  const addZone = (zoneName) => {
    const clean = zoneName.trim();
    if (!clean) return null;
    const existing = (zones || []).find(
      (z) => (z?.zone_name || "").trim().toLowerCase() === clean.toLowerCase()
    );
    if (existing?.zone_name) return existing.zone_name;
    if (onChangeZones) onChangeZones([...(zones || []), { zone_name: clean }]);
    return clean;
  };

  const toggleRoom = (envId, zoneName) => {
    const env = (environments || []).find((e) => e.id === envId);
    const current = env?.zone_names || [];
    patch(envId, {
      zone_names: current.includes(zoneName) ? current.filter((z) => z !== zoneName) : [...current, zoneName],
    });
  };

  return (
    <div className="space-y-2">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        className="w-full flex items-center justify-between px-3 py-2.5 rounded-xl border border-border bg-card text-sm font-semibold text-foreground hover:border-primary/40 transition-colors"
      >
        <span>🌳 Communal / Public Spaces ({spaces.length})</span>
        {open ? <ChevronUp className="w-4 h-4 text-muted-foreground" /> : <ChevronDown className="w-4 h-4 text-muted-foreground" />}
      </button>

      {open && (
        <div className="space-y-3 pl-1">
          <p className="text-xs text-muted-foreground leading-relaxed">
            A place inside {isWorld ? "this World" : "this property"} that is neither a business nor a
            residence — a park, a beach, a plaza, a courtyard, a playground. It keeps its own rooms,
            description, setting, city and Entry Point, and can be visited on its own.
          </p>

          {spaces.length === 0 && (
            <p className="text-xs text-muted-foreground italic">No Communal / Public Spaces yet.</p>
          )}

          {spaces.map((env) => {
            const isEntry = (housingContext || {})[`space_entry:${env.id}`] === "true";
            return (
              <div key={env.id} className="border border-border rounded-xl p-3 space-y-2.5 bg-secondary/30">
                <div className="flex items-center gap-2">
                  <Users className="w-4 h-4 text-sky-400 flex-shrink-0" />
                  <Input
                    value={env.name}
                    onChange={(e) => patch(env.id, { name: e.target.value })}
                    className="h-8 rounded-lg text-sm flex-1"
                  />
                  <button
                    type="button"
                    onClick={() => onChange(environments.filter((e) => e.id !== env.id))}
                    className="p-1 text-muted-foreground hover:text-destructive transition-colors rounded-lg"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>

                <textarea
                  value={communalDescription({ resident_housing_context: housingContext }, env.id)}
                  onChange={(e) => setContext(`communal_desc:${env.id}`, e.target.value)}
                  placeholder="Describe this space (ground, furnishings, atmosphere) — optional"
                  rows={2}
                  className="w-full rounded-lg border border-border bg-card px-2 py-1.5 text-xs text-foreground resize-none"
                />

                <div className="grid grid-cols-2 gap-2">
                  {["indoor", "outdoor"].map((option) => (
                    <button
                      key={option}
                      type="button"
                      onClick={() => patch(env.id, { physical_setting: env.physical_setting === option ? undefined : option })}
                      className={`py-1.5 rounded-lg border text-xs capitalize transition-colors ${
                        env.physical_setting === option
                          ? "bg-primary text-primary-foreground border-primary"
                          : "bg-card border-border text-muted-foreground hover:border-primary/40"
                      }`}
                    >
                      {option}
                    </button>
                  ))}
                </div>

                <Input
                  value={env.city || ""}
                  onChange={(e) => patch(env.id, { city: e.target.value })}
                  placeholder="City / district this space is in"
                  className="h-8 rounded-lg text-xs"
                />

                <button
                  type="button"
                  onClick={() => setContext(`space_entry:${env.id}`, isEntry ? "" : "true")}
                  className={`w-full flex items-center justify-between px-2 py-1.5 rounded-lg border text-xs transition-colors ${
                    isEntry ? "border-primary/50 bg-primary/10 text-primary" : "border-border bg-card text-muted-foreground"
                  }`}
                >
                  <span>Entry Point (people arrive and leave through here)</span>
                  <span>{isEntry ? "On" : "Off"}</span>
                </button>

                {zoneNames.length > 0 && (
                  <div className="space-y-1.5">
                    <p className="text-[10px] text-muted-foreground uppercase tracking-wider">Rooms / zones of this space</p>
                    <div className="flex flex-wrap gap-1.5">
                      {zoneNames.map((zoneName) => {
                        const assigned = (env.zone_names || []).includes(zoneName);
                        return (
                          <button
                            key={zoneName}
                            type="button"
                            onClick={() => toggleRoom(env.id, zoneName)}
                            className={`px-2.5 py-1 rounded-full text-xs border transition-colors ${
                              assigned
                                ? "bg-primary text-primary-foreground border-primary"
                                : "bg-card border-border text-muted-foreground hover:border-primary/40 hover:text-foreground"
                            }`}
                          >
                            {assigned ? "✓ " : ""}{zoneName}
                          </button>
                        );
                      })}
                    </div>
                  </div>
                )}

                {onChangeZones && (
                  <SpaceZoneCreator
                    onAdd={(name) => {
                      const clean = addZone(name);
                      if (clean) patch(env.id, { zone_names: [...(env.zone_names || []), clean] });
                    }}
                  />
                )}

                {/* The pictures of each room of THIS space. A room assigned here shows its
                    own images, generated or uploaded inside this space's own configuration —
                    the same zone image editor the workspaces and residences already use. */}
                {onAddZoneImage && (
                  <WorkplaceZoneImages
                    workplace={{
                      ...env,
                      description: communalDescription({ resident_housing_context: housingContext }, env.id) || env.description || "",
                    }}
                    locationZones={zones}
                    locationName={locationName}
                    category={category}
                    subtype={subtype}
                    locationDescription={locationDescription}
                    otherWorkplaces={spaces.filter((s) => s.id !== env.id)}
                    onAddImage={(zoneName, url) => onAddZoneImage(env.id, zoneName, url)}
                    onRemoveImage={(zoneName, url) => onRemoveZoneImage?.(env.id, zoneName, url)}
                  />
                )}
              </div>
            );
          })}

          {adding ? (
            <div className="border border-primary/30 rounded-xl p-3 space-y-2.5 bg-primary/5">
              <Input
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="Space name (e.g. Riverside Park, Communal Courtyard)"
                className="h-9 rounded-lg text-sm"
              />
              <textarea
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                placeholder="Description — optional"
                rows={2}
                className="w-full rounded-lg border border-border bg-card px-2 py-1.5 text-xs text-foreground resize-none"
              />
              <div className="grid grid-cols-2 gap-2">
                {["indoor", "outdoor"].map((option) => (
                  <button
                    key={option}
                    type="button"
                    onClick={() => setSetting(setting === option ? "" : option)}
                    className={`py-1.5 rounded-lg border text-xs capitalize transition-colors ${
                      setting === option
                        ? "bg-primary text-primary-foreground border-primary"
                        : "bg-card border-border text-muted-foreground hover:border-primary/40"
                    }`}
                  >
                    {option}
                  </button>
                ))}
              </div>
              <Input
                value={city}
                onChange={(e) => setCity(e.target.value)}
                placeholder="City / district this space is in"
                className="h-8 rounded-lg text-xs"
              />
              <button
                type="button"
                onClick={() => setEntryPoint((v) => !v)}
                className={`w-full flex items-center justify-between px-2 py-1.5 rounded-lg border text-xs transition-colors ${
                  entryPoint ? "border-primary/50 bg-primary/10 text-primary" : "border-border bg-card text-muted-foreground"
                }`}
              >
                <span>Entry Point</span>
                <span>{entryPoint ? "On" : "Off"}</span>
              </button>
              {zoneNames.length > 0 && (
                <div className="space-y-1.5">
                  <p className="text-[10px] text-muted-foreground uppercase tracking-wider">Rooms / zones of this space</p>
                  <div className="flex flex-wrap gap-1.5">
                    {zoneNames.map((zoneName) => {
                      const assigned = rooms.includes(zoneName);
                      return (
                        <button
                          key={zoneName}
                          type="button"
                          onClick={() => setRooms((prev) => (prev.includes(zoneName) ? prev.filter((z) => z !== zoneName) : [...prev, zoneName]))}
                          className={`px-2.5 py-1 rounded-full text-xs border transition-colors ${
                            assigned
                              ? "bg-primary text-primary-foreground border-primary"
                              : "bg-card border-border text-muted-foreground hover:border-primary/40 hover:text-foreground"
                          }`}
                        >
                          {assigned ? "✓ " : ""}{zoneName}
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}
              {onChangeZones && (
                <SpaceZoneCreator
                  onAdd={(name) => {
                    const clean = addZone(name);
                    if (clean) setRooms((prev) => (prev.includes(clean) ? prev : [...prev, clean]));
                  }}
                />
              )}
              <div className="flex gap-2">
                <Button type="button" variant="outline" size="sm" onClick={resetForm} className="flex-1 rounded-lg">
                  Cancel
                </Button>
                <Button type="button" size="sm" onClick={addSpace} disabled={!name.trim()} className="flex-1 rounded-lg">
                  Add Space
                </Button>
              </div>
            </div>
          ) : (
            <button
              type="button"
              onClick={() => setAdding(true)}
              className="w-full flex items-center justify-center gap-2 py-2.5 rounded-xl border border-dashed border-border text-xs text-muted-foreground hover:border-primary/40 hover:text-foreground transition-colors"
            >
              <Plus className="w-3.5 h-3.5" />
              Add Communal / Public Space
            </button>
          )}
        </div>
      )}
    </div>
  );
}