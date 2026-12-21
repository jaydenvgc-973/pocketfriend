import React, { useEffect, useMemo, useState } from "react";
import { useSearchParams } from "react-router-dom";
import { ArrowLeft, Check, Loader2, Save, Sparkles, Wallet } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useToast } from "@/components/ui/use-toast";
import { base44 } from "@/api/base44Client";
import DesignRoomCanvas from "@/components/design/DesignRoomCanvas";
import DesignCatalogPanel from "@/components/design/DesignCatalogPanel";
import DesignItemInspector from "@/components/design/DesignItemInspector";
import DesignSpacePicker from "@/components/design/DesignSpacePicker";
import DesignScoreCard from "@/components/design/DesignScoreCard";
import { DESIGN_STYLES, ROOM_PURPOSES, catalogById, styleByKey } from "@/lib/furnishingCatalog";
import { canEditLocation } from "@/lib/locationEditingAuthority";

/**
 * DesignStudio — the room design experience.
 *
 * One studio serves both decorating an actual space and a recreational challenge, so the same
 * pieces, the same rendering and the same judging are used in both. Nothing here changes a
 * location, charges anyone or writes a record until a button is deliberately pressed:
 * previewing is always free.
 */
const uid = () => `l_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;

export default function DesignStudio() {
  const [searchParams] = useSearchParams();
  const mode = searchParams.get("mode") === "recreation" ? "recreation" : "personal";
  const { toast } = useToast();

  const [user, setUser] = useState(null);
  const [locations, setLocations] = useState([]);
  const [characters, setCharacters] = useState([]);
  const [belongings, setBelongings] = useState([]);
  const [loading, setLoading] = useState(true);

  const [space, setSpace] = useState({ locationId: "", spaceId: "", spaceName: "" });
  const [payerId, setPayerId] = useState("");
  const [purpose, setPurpose] = useState("living");
  const [style, setStyle] = useState("contemporary");
  const [title, setTitle] = useState("New room design");
  const [layers, setLayers] = useState([]);
  const [selectedUid, setSelectedUid] = useState(null);
  const [panel, setPanel] = useState("catalog");
  const [scores, setScores] = useState(null);
  const [busy, setBusy] = useState(null);

  useEffect(() => {
    const load = async () => {
      const me = await base44.auth.me().catch(() => null);
      if (!me) return;
      setUser(me);
      const [locs, chars, owns] = await Promise.all([
        base44.entities.LocationReference.filter({}, "-created_date", 200).catch(() => []),
        base44.entities.Character.filter({ owner_email: me.email, status: "active" }, "-created_date", 100).catch(() => []),
        base44.entities.OwnerBelongings.filter({ owner_email: me.email }, null, 50).catch(() => []),
      ]);
      setLocations(locs);
      setCharacters(chars);
      setBelongings(owns);
      setPayerId(chars[0]?.id || "user");
      setLoading(false);
    };
    load();
  }, []);

  const selectedLocation = useMemo(
    () => locations.find((l) => l.id === space.locationId) || null,
    [locations, space.locationId]
  );
  const editable = canEditLocation(selectedLocation, user);

  const ownedPieces = useMemo(() => {
    const ownerType = payerId === "user" ? "user" : "character";
    const ownerId = payerId === "user" ? user?.id : payerId;
    const row = belongings.find((b) => b.owner_type === ownerType && b.owner_id === ownerId);
    return row?.furniture || [];
  }, [belongings, payerId, user]);

  const ownedItemIds = ownedPieces.filter((p) => !p.stored).map((p) => p.item_id);

  const selectedLayer = layers.find((l) => l.uid === selectedUid) || null;

  const addPiece = (item) => {
    const ownedPiece = ownedPieces.find((p) => p.item_id === item.id && !p.stored);
    const layer = {
      uid: uid(),
      item_id: item.id,
      item_type: item.type,
      name: item.name,
      color: item.defaultColor,
      x: 30 + Math.random() * 40,
      y: item.wall ? 22 : 52 + Math.random() * 20,
      scale: 1,
      z: item.floorLayer ? -2 : item.wall ? 12 : 0,
      owned_item_id: ownedPiece?.belonging_id || null,
    };
    setLayers((prev) => [...prev, layer]);
    setSelectedUid(layer.uid);
    setPanel("inspector");
  };

  const updateLayer = (patch) => {
    if (!selectedUid) return;
    setLayers((prev) => prev.map((l) => (l.uid === selectedUid ? { ...l, ...patch } : l)));
  };

  const moveLayer = (uidValue, position) => {
    setLayers((prev) => prev.map((l) => (l.uid === uidValue ? { ...l, ...position } : l)));
  };

  const removeLayer = () => {
    setLayers((prev) => prev.filter((l) => l.uid !== selectedUid));
    setSelectedUid(null);
  };

  const storeLayer = async () => {
    if (!selectedLayer?.owned_item_id) return;
    const row = belongings.find((b) => (b.furniture || []).some((f) => f.belonging_id === selectedLayer.owned_item_id));
    if (!row) return;
    const furniture = row.furniture.map((f) => (f.belonging_id === selectedLayer.owned_item_id ? { ...f, stored: true } : f));
    await base44.entities.OwnerBelongings.update(row.id, { furniture });
    setBelongings((prev) => prev.map((b) => (b.id === row.id ? { ...b, furniture } : b)));
    removeLayer();
    toast({ title: "Piece stored", description: "It stays yours and can be used again." });
  };

  const judge = async () => {
    setBusy("judge");
    try {
      const res = await base44.functions.invoke("judgeDesignProject", {
        layers,
        purpose,
        brief: mode === "recreation" ? { text: `${styleByKey(style)?.label} ${purpose} room`, style, required_types: [] } : null,
        character_ids: characters.slice(0, 2).map((c) => c.id),
      });
      setScores(res.data);
    } finally {
      setBusy(null);
    }
  };

  const saveDesign = async () => {
    setBusy("save");
    try {
      await base44.entities.DesignProject.create({
        mode,
        owner_email: user.email,
        character_id: payerId === "user" ? null : payerId,
        character_name: characters.find((c) => c.id === payerId)?.name || user.full_name || null,
        location_id: mode === "personal" ? space.locationId || null : null,
        location_name: mode === "personal" ? selectedLocation?.name || null : null,
        space_id: mode === "personal" ? space.spaceId || null : null,
        space_name: mode === "personal" ? space.spaceName || null : null,
        title,
        purpose,
        style,
        layers,
        automated_score: scores?.automated?.total ?? null,
        automated_criteria: scores?.automated?.criteria ?? null,
        character_scores: scores?.character_scores || [],
        status: "draft",
        created_by_email: user.email,
        updated_at: new Date().toISOString(),
      });
      toast({ title: "Design saved", description: "You can come back to it whenever you like." });
    } catch (error) {
      toast({ title: "Could not save", description: error?.message || "Please try again.", variant: "destructive" });
    } finally {
      setBusy(null);
    }
  };

  const commit = async () => {
    if (!space.locationId || !space.spaceId) {
      toast({ title: "Choose a space first", description: "Pick the place and the room you are decorating.", variant: "destructive" });
      return;
    }
    if (!editable) {
      toast({ title: "Not your place", description: "Only the account that owns this place can save its decoration.", variant: "destructive" });
      return;
    }
    setBusy("commit");
    try {
      // Pieces the owner already has are never bought again; only new ones are purchased.
      const toBuy = layers.filter((l) => {
        const owned = ownedPieces.some((p) => p.item_id === l.item_id);
        return !owned && !l.owned_item_id;
      });
      const total = toBuy.reduce((sum, l) => sum + (catalogById(l.item_id)?.price || 0), 0);
      const payerType = payerId === "user" ? "user" : "character";
      let finalLayers = layers;
      if (total > 0) {
        const confirmed = window.confirm(`Buy ${toBuy.length} new piece${toBuy.length === 1 ? "" : "s"} for $${total}?`);
        if (!confirmed) { setBusy(null); return; }
        const bought = [];
        for (const layer of toBuy) {
          const res = await base44.functions.invoke("purchaseFurniture", {
            payer_type: payerType,
            payer_id: payerId === "user" ? user.id : payerId,
            item_id: layer.item_id,
            color: layer.color,
            location_id: space.locationId,
            location_name: selectedLocation?.name,
          });
          if (res.data?.error) throw new Error(res.data.error);
          bought.push({ uid: layer.uid, belonging_id: res.data.belonging?.belonging_id });
        }
        finalLayers = layers.map((l) => {
          const match = bought.find((b) => b.uid === l.uid);
          return match ? { ...l, owned_item_id: match.belonging_id } : l;
        });
        setLayers(finalLayers);
      }

      const summary = finalLayers.map((l) => `${l.item_type.replace(/_/g, " ")} (${(l.color || "").trim()})`).join(", ");
      const res = await base44.functions.invoke("commitSpaceDecoration", {
        location_id: space.locationId,
        space_id: space.spaceId,
        space_name: space.spaceName,
        layers: finalLayers,
        style,
        palette: [...new Set(finalLayers.map((l) => l.color).filter(Boolean))],
        purpose,
        summary,
        is_shared_space: (selectedLocation?.residents || []).length > 1,
      });
      if (res.data?.error) throw new Error(res.data.error);
      toast({ title: "Saved to the space", description: "This room's decoration is now part of the place." });
      setBelongings(await base44.entities.OwnerBelongings.filter({ owner_email: user.email }, null, 50).catch(() => belongings));
    } catch (error) {
      toast({ title: "Could not save the room", description: error?.message || "Please try again.", variant: "destructive" });
    } finally {
      setBusy(null);
    }
  };

  if (loading) {
    return (
      <div className="fixed inset-0 flex items-center justify-center bg-background">
        <Loader2 className="w-6 h-6 animate-spin text-primary" />
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-background pb-24">
      <div className="sticky top-0 z-20 bg-background/95 backdrop-blur border-b border-border">
        <div className="max-w-3xl mx-auto px-4 py-3 flex items-center gap-2">
          <Button variant="ghost" size="icon" onClick={() => window.history.back()} className="h-8 w-8">
            <ArrowLeft className="w-4 h-4" />
          </Button>
          <div className="flex-1 min-w-0">
            <p className="text-sm font-semibold text-foreground truncate">
              {mode === "recreation" ? "Design challenge" : "Decorate a space"}
            </p>
            <p className="text-[11px] text-muted-foreground truncate">
              {mode === "recreation" ? "Free — nothing is purchased or changed" : "Preview freely · you only pay for pieces you keep"}
            </p>
          </div>
        </div>
      </div>

      <div className="max-w-3xl mx-auto px-4 py-3 space-y-3">
        {mode === "personal" && (
          <div className="rounded-lg border border-border bg-card p-3 space-y-3">
            <DesignSpacePicker locations={locations} user={user} value={space} onChange={setSpace} />
            <div>
              <label className="text-[11px] text-muted-foreground">Whose room · who pays for new pieces</label>
              <select
                value={payerId}
                onChange={(e) => setPayerId(e.target.value)}
                className="w-full h-9 mt-1 rounded-md border border-input bg-transparent px-2 text-xs text-foreground"
              >
                <option value="user">Me ({user?.full_name || user?.email})</option>
                {characters.map((c) => (
                  <option key={c.id} value={c.id}>{c.name}</option>
                ))}
              </select>
            </div>
          </div>
        )}

        <DesignRoomCanvas
          layers={layers}
          selectedUid={selectedUid}
          onSelect={setSelectedUid}
          onMove={moveLayer}
          wallColor={styleByKey(style)?.palette?.[2] || "#2b2b33"}
          floorColor={styleByKey(style)?.palette?.[3] || "#3f3630"}
        />

        <div className="flex flex-wrap items-center gap-2">
          <input
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            className="flex-1 min-w-[140px] h-8 rounded-md border border-input bg-transparent px-2 text-xs text-foreground"
            placeholder="Room name"
          />
          <select value={purpose} onChange={(e) => setPurpose(e.target.value)} className="h-8 rounded-md border border-input bg-transparent px-2 text-xs text-foreground">
            {ROOM_PURPOSES.map((p) => (
              <option key={p.key} value={p.key}>{p.label}</option>
            ))}
          </select>
          <select value={style} onChange={(e) => setStyle(e.target.value)} className="h-8 rounded-md border border-input bg-transparent px-2 text-xs text-foreground">
            {DESIGN_STYLES.map((s) => (
              <option key={s.key} value={s.key}>{s.label}</option>
            ))}
          </select>
        </div>

        <div className="rounded-lg border border-border bg-card overflow-hidden">
          <div className="flex border-b border-border">
            <button
              onClick={() => setPanel("catalog")}
              className={`flex-1 py-2 text-[11px] font-medium ${panel === "catalog" ? "text-primary border-b-2 border-primary" : "text-muted-foreground"}`}
            >
              Catalogue
            </button>
            <button
              onClick={() => setPanel("inspector")}
              className={`flex-1 py-2 text-[11px] font-medium ${panel === "inspector" ? "text-primary border-b-2 border-primary" : "text-muted-foreground"}`}
            >
              Selected piece
            </button>
          </div>
          <div className="h-[280px]">
            {panel === "catalog" ? (
              <DesignCatalogPanel ownedItemIds={ownedItemIds} onAdd={addPiece} canBuy />
            ) : (
              <DesignItemInspector layer={selectedLayer} onChange={updateLayer} onRemove={removeLayer} onStore={storeLayer} />
            )}
          </div>
        </div>

        {scores && <DesignScoreCard automated={scores.automated} characterScores={scores.character_scores} showCombined={mode === "recreation"} />}

        <div className="grid grid-cols-2 gap-2">
          <Button variant="outline" size="sm" onClick={judge} disabled={busy === "judge" || !layers.length}>
            {busy === "judge" ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Sparkles className="w-3.5 h-3.5" />}
            Judge this room
          </Button>
          <Button variant="outline" size="sm" onClick={saveDesign} disabled={busy === "save" || !layers.length}>
            {busy === "save" ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Save className="w-3.5 h-3.5" />}
            Save design
          </Button>
        </div>

        {mode === "personal" && (
          <Button className="w-full" onClick={commit} disabled={busy === "commit" || !layers.length}>
            {busy === "commit" ? <Loader2 className="w-4 h-4 animate-spin" /> : <Check className="w-4 h-4" />}
            Save this room to the space
          </Button>
        )}
        {mode === "personal" && (
          <p className="flex items-center justify-center gap-1.5 text-[11px] text-muted-foreground">
            <Wallet className="w-3 h-3" /> Pieces you already own are reused free. Only new pieces are bought.
          </p>
        )}
      </div>
    </div>
  );
}