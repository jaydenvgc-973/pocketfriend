import { useState } from "react";
import { base44 } from "@/api/base44Client";
import { Shirt, Plus, X, Star, Loader2, Wand2, Camera, ChevronDown, ChevronUp, Pencil, ZoomIn, Hash, AlertTriangle, RefreshCw, Lock, Package } from "lucide-react";
import { useUserActiveOutfit, applyUserManualCategoryOverride, clearUserCategoryOverride, getTodayUserOverrides } from "@/lib/activeOutfitResolver";
import { AddPieceForm, PieceCard, PIECE_TYPES } from "@/components/character/CharacterClosetPanel";
import OutfitEditModal from "@/components/character/OutfitEditModal";
import ClosetImagePreviewModal from "@/components/character/ClosetImagePreviewModal";
import { generateClosetImage } from "@/lib/closetImageGeneration";
import { nextOutfitRotationNumber } from "@/lib/closetImageAutofill";
import { buildOutfitSeedFromPieces } from "@/lib/outfitFromPieces";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";

// Canonical approved categories — mirrors CharacterClosetPanel and outfitRotationEngine
const OUTFIT_CATEGORIES = [
  { value: "lounge",        label: "Lounge / Home",       emoji: "🛋️" },
  { value: "sleepwear",     label: "Sleepwear",           emoji: "😴" },
  { value: "bath",          label: "Bath / Robe",         emoji: "🛁" },
  { value: "daily_casual",  label: "Daily Casual",        emoji: "👕" },
  { value: "work",          label: "Work",                emoji: "👔" },
  { value: "school",        label: "School",              emoji: "🎒" },
  { value: "outdoor",       label: "Outdoor / Errands",   emoji: "🌳" },
  { value: "nightlife",     label: "Nightlife / Party",   emoji: "🌃" },
  { value: "formal",        label: "Formal",              emoji: "🎩" },
  { value: "date_night",    label: "Date Night",          emoji: "💘" },
  { value: "church",        label: "Church / Religious",  emoji: "🛐" },
  { value: "special",       label: "Special / Statement", emoji: "✨" },
  { value: "gym",           label: "Gym / Workout",       emoji: "🏋️" },
  { value: "swimwear",      label: "Swimwear",            emoji: "🏊" },
  { value: "on_stage",      label: "On Stage Appearance", emoji: "🎤" },
];

function generateId() {
  return `outfit_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
}

function OutfitCard({ outfit, isActive, isSlotSelected, onSetActive, onClearActive, onClearSlot, onDelete, onToggleFavorite, onEdit, hasRotationConflict, rotationEnabled }) {
  const [expanded, setExpanded] = useState(false);
  const catDef = OUTFIT_CATEGORIES.find(c => c.value === outfit.category) || OUTFIT_CATEGORIES[0];
  const highlighted = isActive || isSlotSelected;

  return (
    <div className={`relative rounded-xl border p-3 space-y-2 transition-colors ${highlighted ? 'border-primary bg-primary/5' : 'border-border bg-card'}`}>
      {isActive && (
        <div className="absolute top-2 right-8 text-[9px] text-primary font-bold uppercase tracking-wider bg-primary/10 px-1.5 py-0.5 rounded-full">
          Wearing
        </div>
      )}
      {!isActive && isSlotSelected && (
        <div className="absolute top-2 right-8 text-[9px] text-primary/70 font-bold uppercase tracking-wider bg-primary/10 px-1.5 py-0.5 rounded-full">
          Today
        </div>
      )}
      <div className="flex items-start justify-between gap-2">
        <div className="flex items-center gap-2">
          <span className="text-base">{catDef.emoji}</span>
          <div>
            <p className="text-sm font-medium text-foreground">{outfit.label}</p>
            <div className="flex items-center gap-1.5 flex-wrap">
              <p className="text-[10px] text-muted-foreground capitalize">{catDef.label}</p>
              {outfit.rotation_number != null && outfit.rotation_number !== "" && (
                <span className={`inline-flex items-center gap-0.5 text-[9px] font-bold px-1.5 py-0.5 rounded-full ${hasRotationConflict ? 'bg-amber-500/20 text-amber-400' : 'bg-primary/15 text-primary'}`}>
                  #{outfit.rotation_number}
                  {hasRotationConflict && <span title="Duplicate rotation number in this category">⚠</span>}
                </span>
              )}
            </div>
          </div>
        </div>
        <div className="flex items-center gap-1 flex-shrink-0">
          <button onClick={() => onToggleFavorite(outfit.outfit_id)} className={`p-1 rounded transition-colors ${outfit.is_favorite ? 'text-amber-400' : 'text-muted-foreground hover:text-amber-400'}`}>
            <Star className="w-3.5 h-3.5" fill={outfit.is_favorite ? "currentColor" : "none"} />
          </button>
          <button onClick={() => onEdit(outfit)} className="p-1 text-muted-foreground hover:text-primary rounded transition-colors" title="Edit outfit">
            <Pencil className="w-3.5 h-3.5" />
          </button>
          <button onClick={() => setExpanded(v => !v)} className="p-1 text-muted-foreground hover:text-foreground rounded transition-colors">
            {expanded ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
          </button>
          <button onClick={() => onDelete(outfit.outfit_id)} className="p-1 text-muted-foreground hover:text-destructive rounded transition-colors">
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>

      {outfit.image_url && (
        <img src={outfit.image_url} alt={outfit.label} className="w-full h-32 object-cover rounded-lg" />
      )}

      {expanded && (
        <div className="text-xs space-y-0.5 pt-1 border-t border-border">
          {outfit.top && <p className="text-muted-foreground">👕 {outfit.top}</p>}
          {outfit.bottom && <p className="text-muted-foreground">👖 {outfit.bottom}</p>}
          {outfit.shoes && <p className="text-muted-foreground">👟 {outfit.shoes}</p>}
          {outfit.outerwear && <p className="text-muted-foreground">🧥 {outfit.outerwear}</p>}
          {outfit.accessories && <p className="text-muted-foreground">💍 {outfit.accessories}</p>}
          {outfit.hair_state && <p className="text-muted-foreground">💇 {outfit.hair_state}</p>}
          {outfit.full_description && (
            <p className="text-muted-foreground leading-relaxed mt-1 pt-1 border-t border-border">{outfit.full_description}</p>
          )}
        </div>
      )}

      {/* Single action area — adapts to mode and state */}
      {rotationEnabled ? (
        isSlotSelected ? (
          <button
            onClick={() => onClearSlot(outfit.category)}
            className="w-full text-xs text-muted-foreground border border-border hover:border-destructive/50 hover:text-destructive rounded-lg py-1.5 transition-colors font-medium"
          >
            Deselect Today
          </button>
        ) : (
          <button
            onClick={() => onSetActive(outfit)}
            className="w-full text-xs text-primary border border-primary/30 hover:bg-primary/10 rounded-lg py-1.5 transition-colors font-medium"
          >
            Wear Today
          </button>
        )
      ) : (
        isActive ? (
          <button
            onClick={() => onClearActive()}
            className="w-full text-xs text-muted-foreground border border-border hover:border-destructive/50 hover:text-destructive rounded-lg py-1.5 transition-colors font-medium"
          >
            Deselect
          </button>
        ) : (
          <button
            onClick={() => onSetActive(outfit)}
            className="w-full text-xs text-primary border border-primary/30 hover:bg-primary/10 rounded-lg py-1.5 transition-colors font-medium"
          >
            Set as Current Outfit
          </button>
        )
      )}

    </div>
  );
}

function AddOutfitForm({ displayName, gender, userEmail, closet = [], onSave, onCancel, initialValues = null }) {
  const [form, setForm] = useState({
    // A new outfit continues the closet's rotation sequence: three outfits already in
    // the closet make this the fourth. An outfit built from existing pieces keeps those
    // pieces' own descriptions as its itemized components.
    label: initialValues?.label || "",
    category: initialValues?.category || "daily_casual",
    rotation_number: nextOutfitRotationNumber(closet, null, initialValues?.category || "daily_casual"),
    top: initialValues?.top || "",
    bottom: initialValues?.bottom || "",
    shoes: initialValues?.shoes || "",
    outerwear: initialValues?.outerwear || "",
    accessories: initialValues?.accessories || "",
    hair_state: initialValues?.hair_state || "",
    full_description: initialValues?.full_description || "",
    is_favorite: initialValues?.is_favorite || false,
  });
  const [genPrompt, setGenPrompt] = useState("");
  const [generating, setGenerating] = useState(false);
  const [generatingImage, setGeneratingImage] = useState(false);
  const [genError, setGenError] = useState(null);
  const [saving, setSaving] = useState(false);
  const [generatedImageUrl, setGeneratedImageUrl] = useState("");
  const [uploading, setUploading] = useState(false);
  const [uploadedImageUrl, setUploadedImageUrl] = useState("");
  const [previewModal, setPreviewModal] = useState(null); // { url, type }

  const update = (f, v) => setForm(p => ({ ...p, [f]: v }));

  const handleGenerate = async () => {
    if (!genPrompt.trim()) return;
    setGenerating(true);
    try {
      const res = await base44.integrations.Core.InvokeLLM({
        prompt: `Generate a detailed outfit for ${displayName || "the user"} (${gender || "unspecified gender"}).
User request: "${genPrompt}"

Return JSON:
{
  "label": "Short outfit name (2-4 words)",
  "category": "daily_casual|work|gym|church|nightlife|formal|sleepwear|lounge|outdoor|special",
  "top": "Specific top",
  "bottom": "Specific bottom",
  "shoes": "Specific shoes",
  "outerwear": "Jacket/hoodie or empty string",
  "accessories": "Accessories or empty string",
  "hair_state": "Hair description or empty string",
  "full_description": "Full vivid outfit prompt for image generation (50-80 words, include all pieces)"
}`,
        response_json_schema: {
          type: "object",
          properties: {
            label: { type: "string" }, category: { type: "string" },
            top: { type: "string" }, bottom: { type: "string" }, shoes: { type: "string" },
            outerwear: { type: "string" }, accessories: { type: "string" },
            hair_state: { type: "string" }, full_description: { type: "string" },
          }
        }
      });
      if (res) setForm(prev => ({ ...prev, ...res }));
      setGenPrompt("");
    } catch (e) {
      console.error("Outfit generation failed:", e);
    }
    setGenerating(false);
  };

  const handleUpload = async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setUploading(true);
    const res = await base44.integrations.Core.UploadFile({ file });
    if (res?.file_url) setUploadedImageUrl(res.file_url);
    setUploading(false);
  };

  const handleAiFill = async () => {
    if (!uploadedImageUrl) return;
    setGenerating(true);
    try {
      const res = await base44.integrations.Core.InvokeLLM({
        prompt: `Analyze this outfit image and extract all clothing details. Return JSON:
{
  "label": "Short outfit name (2-4 words)",
  "category": "daily_casual|work|gym|church|nightlife|formal|sleepwear|lounge|outdoor|special",
  "top": "Describe the top/shirt/sweater visible",
  "bottom": "Describe the pants/shorts/skirt visible",
  "shoes": "Describe the shoes/sneakers visible",
  "outerwear": "Describe any jacket/coat/hoodie, or empty string if none",
  "accessories": "Describe any accessories (hat, bag, jewelry, etc.), or empty string if none",
  "hair_state": "Describe the hair style/state if visible, or empty string",
  "full_description": "Full vivid outfit description for image generation (50-80 words)"
}`,
        file_urls: [uploadedImageUrl],
        response_json_schema: {
          type: "object",
          properties: {
            label: { type: "string" }, category: { type: "string" },
            top: { type: "string" }, bottom: { type: "string" }, shoes: { type: "string" },
            outerwear: { type: "string" }, accessories: { type: "string" },
            hair_state: { type: "string" }, full_description: { type: "string" },
          }
        }
      });
      if (res) setForm(prev => ({ ...prev, ...res }));
    } catch (e) {
      console.error("AI fill failed:", e);
    }
    setGenerating(false);
  };

  const handleGenerateOutfitImage = async () => {
    const description = form.full_description || [form.top, form.bottom, form.shoes, form.outerwear, form.accessories].filter(Boolean).join(", ");
    if (!description) return;
    setGeneratingImage(true);
    setGenError(null);
    try {
      // This closet belongs to the account holder — the image shows them wearing it.
      // An outfit built from existing pieces carries those pieces' own photographs: they
      // are the visual authority for the clothing, not the written description alone.
      const url = await generateClosetImage({
        ownerKind: "user",
        userEmail,
        ownerName: displayName,
        description,
        garmentReferenceUrls: initialValues?.reference_image_urls || [],
      });
      setGeneratedImageUrl(url);
    } catch (e) {
      console.error("Image generation failed:", e);
      setGenError(e?.message || "The image could not be generated. Try again.");
    }
    setGeneratingImage(false);
  };

  const handleSave = async () => {
    if (!form.label.trim()) return;
    setSaving(true);
    try {
      const rawRot = form.rotation_number;
      // Parse to integer; treat empty/null/non-numeric as null. Never NaN.
      const rotNum = (rawRot === "" || rawRot == null)
        ? null
        : (Number.isFinite(parseInt(String(rawRot), 10)) ? parseInt(String(rawRot), 10) : null);
      await onSave({
        outfit_id: generateId(),
        created_at: new Date().toISOString(),
        label: form.label,
        category: form.category,
        top: form.top,
        bottom: form.bottom,
        shoes: form.shoes,
        outerwear: form.outerwear,
        accessories: form.accessories,
        hair_state: form.hair_state,
        full_description: form.full_description,
        is_favorite: form.is_favorite,
        rotation_number: rotNum,   // explicit integer or null — never a string
        image_url: uploadedImageUrl || generatedImageUrl || "",
      });
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="border border-border rounded-xl bg-secondary/20 p-4 space-y-3">
      <p className="text-xs font-semibold text-foreground uppercase tracking-wider">New Outfit</p>

      <div className="flex gap-2">
        <Input
          value={genPrompt}
          onChange={e => setGenPrompt(e.target.value)}
          placeholder="Describe the vibe (e.g. 'brunch fit', 'night out look')..."
          className="h-9 text-sm rounded-xl flex-1"
          onKeyDown={e => e.key === "Enter" && handleGenerate()}
        />
        <Button size="sm" onClick={handleGenerate} disabled={generating || !genPrompt.trim()} className="rounded-xl gap-1 shrink-0">
          {generating ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Wand2 className="w-3.5 h-3.5" />}
          AI
        </Button>
      </div>

      <div className="grid grid-cols-2 gap-2">
        <div className="col-span-2">
          <Input value={form.label} onChange={e => update("label", e.target.value)} placeholder="Outfit name *" className="h-9 text-sm rounded-xl" />
        </div>
        <div className="col-span-2">
          <select
            value={form.category}
            onChange={e => {
              // The number follows the type the outfit is filed under.
              const nextCategory = e.target.value;
              setForm(f => {
                const previousSuggestion = nextOutfitRotationNumber(closet, null, f.category);
                const untouched = String(f.rotation_number) === String(previousSuggestion);
                return {
                  ...f,
                  category: nextCategory,
                  rotation_number: untouched ? nextOutfitRotationNumber(closet, null, nextCategory) : f.rotation_number,
                };
              });
            }}
            className="w-full h-9 px-3 rounded-xl bg-input border border-border text-foreground text-sm"
          >
            {OUTFIT_CATEGORIES.map(c => <option key={c.value} value={c.value}>{c.emoji} {c.label}</option>)}
          </select>
        </div>
        <div className="col-span-2">
          <Input
            type="number"
            min="1"
            max="99"
            value={form.rotation_number}
            onChange={e => update("rotation_number", e.target.value)}
            placeholder="# Rotation number (optional, e.g. 1, 2, 3)"
            className="h-9 text-sm rounded-xl"
          />
        </div>
        <Input value={form.top} onChange={e => update("top", e.target.value)} placeholder="Top" className="h-9 text-sm rounded-xl" />
        <Input value={form.bottom} onChange={e => update("bottom", e.target.value)} placeholder="Bottom" className="h-9 text-sm rounded-xl" />
        <Input value={form.shoes} onChange={e => update("shoes", e.target.value)} placeholder="Shoes" className="h-9 text-sm rounded-xl" />
        <Input value={form.outerwear} onChange={e => update("outerwear", e.target.value)} placeholder="Outerwear (optional)" className="h-9 text-sm rounded-xl" />
        <div className="col-span-2">
          <Input value={form.accessories} onChange={e => update("accessories", e.target.value)} placeholder="Accessories (optional)" className="h-9 text-sm rounded-xl" />
        </div>
        <div className="col-span-2">
          <Input value={form.hair_state} onChange={e => update("hair_state", e.target.value)} placeholder="Hair (optional)" className="h-9 text-sm rounded-xl" />
        </div>
        <div className="col-span-2">
          <Textarea
            value={form.full_description}
            onChange={e => update("full_description", e.target.value)}
            placeholder="Full outfit description for image generation..."
            className="text-sm rounded-xl min-h-[60px] resize-none"
            rows={2}
          />
        </div>
      </div>

      <Button size="sm" variant="outline" onClick={handleGenerateOutfitImage} disabled={generatingImage || (!form.full_description && !form.top)} className="w-full rounded-xl gap-1.5">
        {generatingImage ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Wand2 className="w-3.5 h-3.5" />}
        {generatingImage ? "Generating preview..." : "Generate Outfit Preview"}
      </Button>
      {genError && <p className="text-[10px] text-amber-400">{genError}</p>}
      {generatedImageUrl && (
        <div className="relative group cursor-pointer" onClick={() => setPreviewModal({ url: generatedImageUrl, type: "generated_preview" })}>
          <img src={generatedImageUrl} alt="Generated outfit" className="w-full h-48 object-cover rounded-xl" />
          <div className="absolute inset-0 bg-black/0 group-hover:bg-black/30 rounded-xl transition-colors flex items-center justify-center">
            <ZoomIn className="w-6 h-6 text-white opacity-0 group-hover:opacity-100 transition-opacity" />
          </div>
          <p className="text-[10px] text-muted-foreground text-center mt-1">Tap to preview · will be saved with outfit</p>
        </div>
      )}

      <label className="flex items-center gap-2 cursor-pointer px-3 py-2 rounded-xl border border-dashed border-border hover:border-primary/40 transition-colors text-xs text-muted-foreground">
        <input type="file" accept="image/*" onChange={handleUpload} className="hidden" />
        {uploading ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Camera className="w-3.5 h-3.5" />}
        {uploadedImageUrl ? "Photo uploaded ✓" : "Upload outfit photo (optional)"}
      </label>
      {uploadedImageUrl && (
        <div className="space-y-2">
          <div className="relative group cursor-pointer" onClick={() => setPreviewModal({ url: uploadedImageUrl, type: "uploaded_reference" })}>
            <img src={uploadedImageUrl} alt="Outfit" className="w-full h-28 object-cover rounded-xl" />
            <div className="absolute inset-0 bg-black/0 group-hover:bg-black/30 rounded-xl transition-colors flex items-center justify-center">
              <ZoomIn className="w-5 h-5 text-white opacity-0 group-hover:opacity-100 transition-opacity" />
            </div>
          </div>
          <Button size="sm" onClick={handleAiFill} disabled={generating} className="w-full rounded-xl gap-1.5">
            {generating ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Wand2 className="w-3.5 h-3.5" />}
            {generating ? "Analyzing outfit..." : "AI Fill from Photo"}
          </Button>
        </div>
      )}

      <div className="flex gap-2">
        <Button variant="outline" size="sm" onClick={onCancel} className="flex-1 rounded-xl">Cancel</Button>
        <Button size="sm" onClick={handleSave} disabled={!form.label.trim() || saving} className="flex-1 rounded-xl">
          {saving ? <Loader2 className="w-3.5 h-3.5 animate-spin mr-1" /> : null}
          Save Outfit
        </Button>
      </div>

      {previewModal && (
        <ClosetImagePreviewModal
          imageUrl={previewModal.url}
          imageType={previewModal.type}
          onClose={() => setPreviewModal(null)}
          onDelete={() => {
            console.log(`[UserCloset] DELETE | type: ${previewModal.type} | url: ${previewModal.url}`);
            if (previewModal.type === "generated_preview") {
              setGeneratedImageUrl("");
              console.log("[UserCloset] generatedImageUrl cleared | form preserved");
            } else {
              setUploadedImageUrl("");
              console.log("[UserCloset] uploadedImageUrl cleared | form preserved");
            }
            setPreviewModal(null);
          }}
        />
      )}
    </div>
  );
}

export default function UserClosetPanel({ settings, onUpdate, displayName, gender }) {
  const [showAddForm, setShowAddForm] = useState(false);
  const [editingOutfit, setEditingOutfit] = useState(null);
  const [saving, setSaving] = useState(false);
  const [tab, setTab] = useState("outfits"); // "outfits" | "pieces"
  const [showAddPiece, setShowAddPiece] = useState(false);
  const [editingPiece, setEditingPiece] = useState(null);
  // Pieces chosen to be combined into one new outfit. The pieces are never changed or
  // consumed — the selection only seeds a new outfit.
  const [selectedPieceIds, setSelectedPieceIds] = useState([]);
  const [outfitPrefill, setOutfitPrefill] = useState(null);

  // Local optimistic state — mirrors the persisted fields so UI updates immediately
  // without waiting for the parent to re-render with updated settings prop.
  const [localCurrentOutfit, setLocalCurrentOutfit] = useState(undefined); // undefined = use settings
  const [localTodayOverrides, setLocalTodayOverrides] = useState(undefined); // undefined = use settings

  const closet = settings?.user_closet || [];

  // ── PIECES — the same Items concept the Character Closet has, on the user's own
  // settings record. Grouped by individual clothing/accessory type, never by outfit
  // category, and never consumed when an outfit is built from them.
  const pieces = settings?.user_closet_pieces || [];
  const groupedPieces = PIECE_TYPES.reduce((acc, type) => {
    const items = pieces.filter(p => p.piece_type === type.value);
    if (items.length > 0) acc[type.value] = items;
    return acc;
  }, {});

  const savePieces = async (newPieces) => {
    setSaving(true);
    try { await onUpdate({ user_closet_pieces: newPieces }); } finally { setSaving(false); }
  };
  const handleSavePiece = async (piece) => { await savePieces([...pieces, piece]); setShowAddPiece(false); };
  const handleUpdatePiece = async (piece) => {
    await savePieces(pieces.map(p => (p.piece_id === piece.piece_id ? { ...piece, pending_details: false } : p)));
    setEditingPiece(null);
  };
  const handleDeletePiece = async (piece_id) => { await savePieces(pieces.filter(p => p.piece_id !== piece_id)); };
  const handleToggleFavoritePiece = async (piece_id) => {
    await savePieces(pieces.map(p => (p.piece_id === piece_id ? { ...p, is_favorite: !p.is_favorite } : p)));
  };
  const handleToggleAlwaysWearPiece = async (piece_id) => {
    await savePieces(pieces.map(p => (p.piece_id === piece_id ? { ...p, is_always_wear: !p.is_always_wear } : p)));
  };
  // Use local state when set (after a mutation), fall back to settings prop
  const currentOutfit = localCurrentOutfit !== undefined ? localCurrentOutfit : (settings?.user_current_outfit || null);
  const rotationEnabled = settings?.user_outfit_rotation_enabled === true;

  // Sync local state back to settings when settings prop changes (parent re-rendered)
  // This prevents permanent local override after parent refreshes
  const [prevSettings, setPrevSettings] = useState(settings);
  if (settings !== prevSettings) {
    setPrevSettings(settings);
    setLocalCurrentOutfit(undefined);
    setLocalTodayOverrides(undefined);
  }

  // Compute todayOverrides from local state first, then settings
  const todayOverridesFromSettings = rotationEnabled ? getTodayUserOverrides(settings) : {};
  const todayOverrides = rotationEnabled
    ? (localTodayOverrides !== undefined ? localTodayOverrides : todayOverridesFromSettings)
    : {};

  // Build an effective settings object that merges local overrides for the active outfit resolver
  const etNow = new Date(new Date().toLocaleString('en-US', { timeZone: 'America/New_York' }));
  const etTodayStr = `${etNow.getFullYear()}-${String(etNow.getMonth() + 1).padStart(2, '0')}-${String(etNow.getDate()).padStart(2, '0')}`;
  const effectiveSettings = localCurrentOutfit !== undefined || localTodayOverrides !== undefined
    ? {
        ...settings,
        user_current_outfit: localCurrentOutfit !== undefined ? localCurrentOutfit : settings?.user_current_outfit,
        user_today_category_outfit_overrides: localTodayOverrides !== undefined
          ? (Object.keys(localTodayOverrides).length > 0 ? { date: etTodayStr, overrides: localTodayOverrides } : null)
          : settings?.user_today_category_outfit_overrides,
      }
    : settings;

  const activeResult = useUserActiveOutfit(effectiveSettings);
  const activeOutfit = activeResult?.outfit || null;

  const saveRotationSetting = async (enabled) => {
    await onUpdate({ user_outfit_rotation_enabled: enabled });
  };

  const saveCloset = async (newCloset, currentOutfitUpdate = null) => {
    setSaving(true);
    try {
      const updates = { user_closet: newCloset };
      if (currentOutfitUpdate !== null && !rotationEnabled) updates.user_current_outfit = currentOutfitUpdate;
      // Optimistic local update immediately
      if (currentOutfitUpdate !== null && !rotationEnabled) {
        setLocalCurrentOutfit(currentOutfitUpdate && Object.keys(currentOutfitUpdate).length > 0 ? currentOutfitUpdate : null);
      }
      await onUpdate(updates);
    } finally {
      setSaving(false);
    }
  };

  const handleSaveOutfit = async (outfit) => {
    await saveCloset([...closet, outfit]);
    setShowAddForm(false);
    setOutfitPrefill(null);
    setSelectedPieceIds([]);
  };

  const togglePieceSelection = (pieceId) => {
    setSelectedPieceIds(prev => prev.includes(pieceId) ? prev.filter(id => id !== pieceId) : [...prev, pieceId]);
  };

  // Open the existing outfit form, seeded with the chosen pieces. Saving it adds one more
  // ordinary outfit; every piece stays in the Pieces section for reuse.
  const createOutfitFromSelected = () => {
    const chosen = pieces.filter(p => selectedPieceIds.includes(p.piece_id));
    if (!chosen.length) return;
    setOutfitPrefill(buildOutfitSeedFromPieces(chosen));
    setShowAddPiece(false);
    setTab("outfits");
    setShowAddForm(true);
  };

  const handleEditOutfit = async (updatedOutfit) => {
    const rawRot = updatedOutfit.rotation_number;
    const parsedRot = (rawRot === "" || rawRot == null)
      ? null
      : (parseInt(String(rawRot), 10) || null);
    const normalized = { ...updatedOutfit, rotation_number: parsedRot };
    const newCloset = closet.map(o => o.outfit_id === normalized.outfit_id ? normalized : o);
    const isCurrentlyWorn = currentOutfit?.outfit_id === normalized.outfit_id;
    const currentOutfitUpdate = isCurrentlyWorn
      ? { ...normalized, last_changed_at: currentOutfit?.last_changed_at }
      : null;
    await saveCloset(newCloset, currentOutfitUpdate);
    setEditingOutfit(null);
  };

  const handleDelete = async (outfit_id) => {
    const newCloset = closet.filter(o => o.outfit_id !== outfit_id);
    const isCurrentSelected = !rotationEnabled && currentOutfit?.outfit_id === outfit_id;
    if (isCurrentSelected) {
      setLocalCurrentOutfit(null); // optimistic immediate clear
    }
    // Pass null for currentOutfitUpdate when rotation is ON (no current_outfit authority)
    // Pass null (not {}) to persist a proper null to DB when rotation is OFF
    const updates = { user_closet: newCloset };
    if (isCurrentSelected) updates.user_current_outfit = null;
    setSaving(true);
    try {
      await onUpdate(updates);
    } finally {
      setSaving(false);
    }
  };

  const handleSetActive = async (outfit) => {
    if (rotationEnabled) {
      // Optimistically update local today overrides immediately
      const newOverrides = { ...todayOverrides, [outfit.category]: outfit.outfit_id };
      setLocalTodayOverrides(newOverrides);
      const patch = applyUserManualCategoryOverride(settings, outfit.category, outfit.outfit_id);
      await onUpdate(patch);
    } else {
      const newOutfit = { ...outfit, last_changed_at: new Date().toISOString() };
      setLocalCurrentOutfit(newOutfit);
      await saveCloset(closet, newOutfit);
    }
  };

  const handleToggleFavorite = async (outfit_id) => {
    await saveCloset(closet.map(o => o.outfit_id === outfit_id ? { ...o, is_favorite: !o.is_favorite } : o));
  };

  // Rotation OFF: clear the manually selected outfit — optimistic + persisted
  const handleClearActive = async () => {
    if (rotationEnabled) return;
    setLocalCurrentOutfit(null); // optimistic — immediate UI update
    await onUpdate({ user_current_outfit: null });
  };

  // Rotation ON: clear today's override for one category slot — optimistic + persisted
  const handleClearSlot = async (category) => {
    if (!rotationEnabled) return;
    // Optimistically remove just this category key
    const newOverrides = { ...todayOverrides };
    delete newOverrides[category];
    setLocalTodayOverrides(newOverrides);
    const patch = clearUserCategoryOverride(settings, category);
    await onUpdate(patch);
  };

  const groupedOutfits = OUTFIT_CATEGORIES.reduce((acc, cat) => {
    const items = closet.filter(o => o.category === cat.value);
    if (items.length > 0) acc[cat.value] = items;
    return acc;
  }, {});

  // Detect duplicate rotation numbers within the same category
  const rotationConflictIds = new Set();
  for (const items of Object.values(groupedOutfits)) {
    const numCounts = {};
    for (const o of items) {
      const n = o.rotation_number;
      if (n == null || n === "") continue;
      numCounts[n] = (numCounts[n] || 0) + 1;
    }
    for (const o of items) {
      const n = o.rotation_number;
      if (n != null && n !== "" && numCounts[n] > 1) rotationConflictIds.add(o.outfit_id);
    }
  }

  return (
    <div className="bg-card border border-border rounded-2xl p-4 space-y-4">
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-2">
          <Shirt className="w-4 h-4 text-primary" />
          <p className="text-xs font-semibold text-foreground uppercase tracking-wider">Your Closet</p>
        </div>
        <div className="flex items-center gap-2">
          {saving && <Loader2 className="w-3.5 h-3.5 text-muted-foreground animate-spin" />}
          <button
            onClick={() => (tab === "outfits" ? setShowAddForm(v => !v) : setShowAddPiece(v => !v))}
            className="flex items-center gap-1 text-xs text-primary font-medium hover:opacity-80 transition-opacity"
          >
            <Plus className="w-3.5 h-3.5" /> {tab === "outfits" ? "Add Outfit" : "Add Piece"}
          </button>
        </div>
      </div>

      {/* Outfits / Pieces — the same two sections the Character Closet has */}
      <div className="flex gap-1 bg-secondary/40 p-1 rounded-xl">
        <button
          onClick={() => setTab("outfits")}
          className={`flex-1 py-1.5 text-xs font-medium rounded-lg transition-colors flex items-center justify-center gap-1 ${tab === "outfits" ? "bg-card text-foreground shadow-sm" : "text-muted-foreground hover:text-foreground"}`}
        >
          <Shirt className="w-3 h-3" /> Outfits ({closet.length})
        </button>
        <button
          onClick={() => setTab("pieces")}
          className={`flex-1 py-1.5 text-xs font-medium rounded-lg transition-colors flex items-center justify-center gap-1 ${tab === "pieces" ? "bg-card text-foreground shadow-sm" : "text-muted-foreground hover:text-foreground"}`}
        >
          <Package className="w-3 h-3" /> Pieces ({pieces.length})
        </button>
      </div>

      {/* Rotation toggle — mirrors Character Closet behavior */}
      <div className="flex items-center justify-between bg-secondary/40 rounded-xl px-3 py-2">
        <div className="flex items-center gap-2">
          {rotationEnabled
            ? <RefreshCw className="w-3.5 h-3.5 text-primary" />
            : <Lock className="w-3.5 h-3.5 text-amber-400" />}
          <div>
            <p className="text-xs font-medium text-foreground">
              {rotationEnabled ? "Outfit Rotation: On" : "Outfit Rotation: Off"}
            </p>
            <p className="text-[10px] text-muted-foreground">
              {rotationEnabled
                ? "Computes the right outfit for the occasion"
                : "Always wears the currently selected outfit"}
            </p>
          </div>
        </div>
        <button
          onClick={() => saveRotationSetting(!rotationEnabled)}
          className={`relative inline-flex h-5 w-9 items-center rounded-full transition-colors focus:outline-none ${rotationEnabled ? 'bg-primary' : 'bg-muted'}`}
        >
          <span className={`inline-block h-3.5 w-3.5 transform rounded-full bg-white shadow transition-transform ${rotationEnabled ? 'translate-x-4' : 'translate-x-1'}`} />
        </button>
      </div>

      {/* Currently Wearing — hide when rotation OFF and no manual selection */}
      {activeOutfit?.label && (rotationEnabled || currentOutfit) && (
        <div className="bg-primary/5 border border-primary/20 rounded-xl p-3">
          <div className="flex items-center justify-between mb-1">
            <p className="text-[10px] text-primary font-semibold uppercase tracking-wider">Currently Wearing</p>
            <div className="flex items-center gap-2">
              <span className="text-[9px] text-primary/70 font-medium capitalize">
                {rotationEnabled ? `Rotation · ${activeResult?.category || ''}` : 'Manual'}
              </span>
              {!rotationEnabled && currentOutfit && (
                <button
                  onClick={handleClearActive}
                  className="text-[9px] text-muted-foreground hover:text-destructive font-medium transition-colors"
                  title="Clear manual outfit selection"
                >
                  Clear
                </button>
              )}
            </div>
          </div>
          <p className="text-sm font-medium text-foreground">{activeOutfit.label}</p>
          <div className="text-xs text-muted-foreground mt-1 space-y-0.5">
            {activeOutfit.top && <p>👕 {activeOutfit.top}</p>}
            {activeOutfit.bottom && <p>👖 {activeOutfit.bottom}</p>}
            {activeOutfit.shoes && <p>👟 {activeOutfit.shoes}</p>}
            {!activeOutfit.top && activeOutfit.full_description && <p>{activeOutfit.full_description}</p>}
          </div>
        </div>
      )}

      {showAddForm && (
        <AddOutfitForm
          displayName={displayName}
          gender={gender}
          userEmail={settings?.owner_email}
          closet={closet}
          initialValues={outfitPrefill}
          onSave={handleSaveOutfit}
          onCancel={() => { setShowAddForm(false); setOutfitPrefill(null); }}
        />
      )}

      {tab === "outfits" && (closet.length === 0 && !showAddForm ? (
        <p className="text-sm text-muted-foreground italic">No outfits saved yet. Add outfits to use them in image generation.</p>
      ) : (
        Object.entries(groupedOutfits).map(([cat, items]) => {
          const catDef = OUTFIT_CATEGORIES.find(c => c.value === cat);
          return (
            <div key={cat}>
              <p className="text-[10px] text-muted-foreground font-semibold uppercase tracking-wider mb-2">
                {catDef?.emoji} {catDef?.label}
              </p>
              <div className="grid gap-2">
                {items.map(outfit => (
                 <OutfitCard
                   key={outfit.outfit_id}
                   outfit={outfit}
                   isActive={!rotationEnabled && currentOutfit?.outfit_id === outfit.outfit_id}
                   isSlotSelected={rotationEnabled
                     ? todayOverrides[outfit.category] === outfit.outfit_id
                     : false}
                   onSetActive={handleSetActive}
                   onClearActive={handleClearActive}
                   onClearSlot={handleClearSlot}
                   onDelete={handleDelete}
                   onToggleFavorite={handleToggleFavorite}
                   onEdit={setEditingOutfit}
                   hasRotationConflict={rotationConflictIds.has(outfit.outfit_id)}
                   rotationEnabled={rotationEnabled}
                 />
                ))}
              </div>
            </div>
          );
        })
      ))}

      {tab === "pieces" && (
        <div className="space-y-4">
          {pieces.length > 0 && (
            <div className="flex items-center justify-between gap-2 rounded-xl border border-border bg-secondary/30 px-3 py-2">
              <p className="text-[10px] text-muted-foreground">
                {selectedPieceIds.length > 0
                  ? `${selectedPieceIds.length} piece${selectedPieceIds.length !== 1 ? 's' : ''} selected`
                  : 'Select pieces to build an outfit'}
              </p>
              <div className="flex items-center gap-2">
                {selectedPieceIds.length > 0 && (
                  <button onClick={() => setSelectedPieceIds([])} className="text-[10px] text-muted-foreground hover:text-foreground transition-colors">
                    Clear
                  </button>
                )}
                <button
                  onClick={createOutfitFromSelected}
                  disabled={selectedPieceIds.length === 0}
                  className="text-[10px] font-semibold text-primary disabled:text-muted-foreground/50 transition-colors"
                >
                  Create outfit
                </button>
              </div>
            </div>
          )}
          {showAddPiece && (
            <AddPieceForm
              character={null}
              onSave={handleSavePiece}
              onCancel={() => setShowAddPiece(false)}
            />
          )}
          {editingPiece && (
            <AddPieceForm
              character={null}
              initialValues={editingPiece}
              initialImageUrl={editingPiece.image_url || ""}
              heading="Edit Item"
              submitLabel="Save Item"
              onSave={handleUpdatePiece}
              onCancel={() => setEditingPiece(null)}
            />
          )}
          {pieces.length === 0 && !showAddPiece ? (
            <div className="space-y-2">
              <p className="text-sm text-muted-foreground italic">No clothing pieces saved yet.</p>
              <p className="text-xs text-muted-foreground/70">Upload or describe individual items — shirts, sneakers, jackets, jewelry — to build your own wardrobe inventory. Pieces stay here and can be reused in any outfit.</p>
            </div>
          ) : (
            Object.entries(groupedPieces).map(([type, items]) => {
              const typeDef = PIECE_TYPES.find(t => t.value === type);
              return (
                <div key={type}>
                  <p className="text-[10px] text-muted-foreground font-semibold uppercase tracking-wider mb-2">
                    {typeDef?.emoji} {typeDef?.label}
                  </p>
                  <div className="grid gap-2">
                    {items.map(piece => (
                      <PieceCard
                        key={piece.piece_id}
                        piece={piece}
                        selectable
                        selected={selectedPieceIds.includes(piece.piece_id)}
                        onToggleSelect={togglePieceSelection}
                        onDelete={handleDeletePiece}
                        onToggleFavorite={handleToggleFavoritePiece}
                        onToggleAlwaysWear={handleToggleAlwaysWearPiece}
                        onEdit={setEditingPiece}
                      />
                    ))}
                  </div>
                </div>
              );
            })
          )}
        </div>
      )}

      {editingOutfit && (
        <OutfitEditModal
          outfit={editingOutfit}
          owner={{ kind: "user", name: displayName, userEmail: settings?.owner_email }}
          onSave={handleEditOutfit}
          onCancel={() => setEditingOutfit(null)}
        />
      )}
    </div>
  );
}