import { useState } from "react";
import { base44 } from "@/api/base44Client";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { Plus, X, Loader2, Wand2, FileText, ChevronDown } from "lucide-react";
import { motion, AnimatePresence } from "framer-motion";
import { Button } from "@/components/ui/button";

const MAX_AVATARS = 4;
// The image API accepts at most 10 reference photographs in one generation.
const MAX_REFERENCE_PHOTOS = 10;

/**
 * UserPhotoUploader — the account holder's own avatar, generated the same way a character's
 * avatar is: reference photographs plus an optional typed appearance description, each an
 * equal source of one new physical identity.
 */
export default function UserPhotoUploader({ referenceImages = [], generatedAvatars = [], initialDescription = "" }) {
  const [uploading, setUploading] = useState(false);
  const [generating, setGenerating] = useState(false);
  const [description, setDescription] = useState(initialDescription || "");
  const [showProof, setShowProof] = useState(false);
  const [lastProof, setLastProof] = useState(null);
  const queryClient = useQueryClient();

  // --- Uploaded reference photos ---
  const uploadMutation = useMutation({
    mutationFn: async (file) => {
      const uploaded = await base44.integrations.Core.UploadFile({ file });
      const user = await base44.auth.me();
      const current = user.reference_image_urls || [];
      await base44.auth.updateMe({ reference_image_urls: [...current, uploaded.file_url] });
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["user"] });
      setUploading(false);
    },
  });

  const deleteReferenceMutation = useMutation({
    mutationFn: async (imageUrl) => {
      const user = await base44.auth.me();
      const updated = (user.reference_image_urls || []).filter(u => u !== imageUrl);
      await base44.auth.updateMe({ reference_image_urls: updated });
    },
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ["user"] }),
  });

  // --- Generated avatars ---
  const deleteAvatarMutation = useMutation({
    mutationFn: async (imageUrl) => {
      const user = await base44.auth.me();
      const updated = (user.generated_avatar_urls || []).filter(u => u !== imageUrl);
      await base44.auth.updateMe({ generated_avatar_urls: updated });
    },
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ["user"] }),
  });

  const handleFileSelect = async (e) => {
    const chosen = Array.from(e.target.files || []);
    if (chosen.length === 0) return;

    const room = MAX_REFERENCE_PHOTOS - referenceImages.length;
    if (room <= 0) {
      e.target.value = "";
      alert(`Up to ${MAX_REFERENCE_PHOTOS} reference photographs can be blended in one generation.`);
      return;
    }

    const files = chosen.slice(0, room);
    if (files.length < chosen.length) {
      alert(`Only ${MAX_REFERENCE_PHOTOS} reference photographs can be blended in one generation — ${files.length} of ${chosen.length} were added.`);
    }

    setUploading(true);
    for (const file of files) {
      await uploadMutation.mutateAsync(file);
    }
  };

  const hasText = description.trim().length > 0;
  const totalSources = referenceImages.length + (hasText ? 1 : 0);
  const weightPercent = totalSources > 0 ? Math.round(100 / totalSources) : 100;

  const handleGenerate = async () => {
    if ((referenceImages.length === 0 && !hasText) || generatedAvatars.length >= MAX_AVATARS) return;
    setGenerating(true);
    setLastProof(null);
    try {
      // Always re-fetch the live user so a photograph uploaded a moment ago is included.
      const liveUser = await base44.auth.me();
      const liveImages = liveUser?.reference_image_urls || [];
      const imagesToUse = liveImages.length > 0 ? liveImages : referenceImages;

      const typed = description.trim();
      if (imagesToUse.length === 0 && !typed) return;

      const response = await base44.functions.invoke("generateBlendedAvatar", {
        descriptor: "this person",
        reference_image_urls: imagesToUse,
        // The typed description is passed through as its own contributing source — it is
        // never collected and then ignored.
        description_text: typed,
      });
      const data = response?.data || response;
      if (!data?.url) throw new Error(data?.error || "Avatar generation failed.");

      setLastProof({
        imageCount: data.references_sent ?? imagesToUse.length,
        weightPerImage: data.weights?.[0]?.weight || "100%",
        descriptionWeight: data.description_weight || null,
        imageUrls: imagesToUse.map((u, i) => `Image ${i + 1}: ${u}`),
        selectedCount: data.references_selected ?? imagesToUse.length,
        omittedCount: data.references_omitted || 0,
      });

      const current = liveUser.generated_avatar_urls || [];
      await base44.auth.updateMe({ generated_avatar_urls: [...current, data.url] });
      queryClient.invalidateQueries({ queryKey: ["user"] });
    } catch (error) {
      alert(error?.response?.data?.error || error?.message || "Avatar generation failed. Please try again.");
    } finally {
      setGenerating(false);
    }
  };

  const canGenerate = (referenceImages.length > 0 || hasText) && generatedAvatars.length < MAX_AVATARS;

  return (
    <div className="space-y-6">

      {/* --- Uploaded Reference Photos --- */}
      <div className="space-y-3">
        <div>
          <p className="text-xs font-medium text-muted-foreground uppercase tracking-wider">
            Your Reference Photos {referenceImages.length > 0 && totalSources > 0 ? `(${referenceImages.length} · ${weightPercent}% each)` : ""}
          </p>
          <p className="text-xs text-muted-foreground mt-1">Upload photos of yourself — each has equal influence on the result</p>
        </div>
        <div className="grid grid-cols-4 gap-2">
          <AnimatePresence>
            {referenceImages.map((url) => (
              <motion.div
                key={url}
                initial={{ opacity: 0, scale: 0.8 }}
                animate={{ opacity: 1, scale: 1 }}
                exit={{ opacity: 0, scale: 0.8 }}
                className="relative group rounded-xl overflow-hidden bg-secondary aspect-square"
              >
                <img src={url} alt="reference" className="w-full h-full object-cover" />
                <button
                  onClick={() => deleteReferenceMutation.mutate(url)}
                  disabled={deleteReferenceMutation.isPending}
                  aria-label="Remove reference photo"
                  className="absolute top-1.5 right-1.5 p-1.5 rounded-full bg-destructive text-destructive-foreground opacity-0 group-hover:opacity-100 focus:opacity-100 transition-opacity"
                >
                  <X className="w-3 h-3" />
                </button>
              </motion.div>
            ))}
          </AnimatePresence>

          <label className="relative rounded-xl border-2 border-dashed border-border hover:border-primary/40 transition-colors cursor-pointer flex items-center justify-center aspect-square bg-card/50">
            <input
              type="file"
              accept="image/*"
              multiple
              onChange={handleFileSelect}
              disabled={uploading}
              className="hidden"
            />
            <div className="flex flex-col items-center gap-1 text-muted-foreground">
              {uploading ? <Loader2 className="w-5 h-5 animate-spin" /> : <Plus className="w-5 h-5" />}
              <span className="text-[10px] font-medium">{uploading ? "Uploading..." : "Add photos"}</span>
            </div>
          </label>
        </div>
        {referenceImages.length >= MAX_REFERENCE_PHOTOS && (
          <p className="text-xs text-muted-foreground">
            {MAX_REFERENCE_PHOTOS} photographs is the most that can be blended in one generation.
          </p>
        )}
      </div>

      {/* --- Appearance Description: one equal source beside each photograph --- */}
      <div className="space-y-1.5">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-1.5">
            <FileText className="w-3.5 h-3.5 text-muted-foreground" />
            <p className="text-xs font-medium text-muted-foreground uppercase tracking-wider">Appearance Description</p>
          </div>
          {hasText && totalSources > 0 ? (
            <span className="text-[10px] text-primary/80 bg-primary/10 px-2 py-0.5 rounded-full">{weightPercent}% influence</span>
          ) : (
            <span className="text-[10px] text-muted-foreground/60 bg-secondary px-2 py-0.5 rounded-full">100% if no photos</span>
          )}
        </div>
        <textarea
          value={description}
          onChange={(e) => setDescription(e.target.value)}
          onBlur={() => {
            const value = description.trim();
            if (value !== (initialDescription || "")) {
              base44.auth.updateMe({ avatar_appearance_description: value }).catch(() => {});
            }
          }}
          rows={3}
          placeholder="Optional — e.g. wearing a fitted red T-shirt, short tapered curls, a neatly trimmed beard and a gold chain."
          className="w-full px-3 py-2.5 rounded-xl bg-secondary border border-border text-sm text-foreground placeholder:text-muted-foreground/60 resize-none outline-none focus:ring-1 focus:ring-primary/50"
        />
        <p className="text-[10px] text-muted-foreground">
          Counts as equal weight to each uploaded photo. Clothing, hair, facial hair, build, accessories and pose you name here are applied to the result.
        </p>
      </div>

      {/* --- Generated Avatars --- */}
      <div className="space-y-3">
        <div>
          <p className="text-xs font-medium text-muted-foreground uppercase tracking-wider">
            Your Generated Avatars <span className="text-primary/70">({generatedAvatars.length}/{MAX_AVATARS})</span>
          </p>
          <p className="text-xs text-muted-foreground mt-1">These are used when a character includes you in a photo</p>
        </div>

        {generatedAvatars.length > 0 && (
          <div className="grid grid-cols-2 gap-3">
            <AnimatePresence>
              {generatedAvatars.map((url) => (
                <motion.div
                  key={url}
                  initial={{ opacity: 0, scale: 0.9 }}
                  animate={{ opacity: 1, scale: 1 }}
                  exit={{ opacity: 0, scale: 0.9 }}
                  className="relative group rounded-xl overflow-hidden bg-secondary aspect-square"
                >
                  <img src={url} alt="generated avatar" className="w-full h-full object-cover" />
                  <button
                    onClick={() => deleteAvatarMutation.mutate(url)}
                    disabled={deleteAvatarMutation.isPending}
                    aria-label="Remove generated avatar"
                    className="absolute top-2 right-2 p-1.5 rounded-full bg-destructive text-destructive-foreground opacity-0 group-hover:opacity-100 focus:opacity-100 transition-opacity"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                </motion.div>
              ))}
            </AnimatePresence>
          </div>
        )}

        {canGenerate && (
          <Button onClick={handleGenerate} disabled={generating} className="w-full gap-2">
            {generating ? (
              <><Loader2 className="w-4 h-4 animate-spin" />Generating Avatar...</>
            ) : (
              <><Wand2 className="w-4 h-4" />Generate Avatar ({generatedAvatars.length}/{MAX_AVATARS})</>
            )}
          </Button>
        )}

        {lastProof && (
          <div className="rounded-xl border border-primary/20 bg-primary/5 overflow-hidden">
            <button
              type="button"
              onClick={() => setShowProof(v => !v)}
              aria-expanded={showProof}
              className="w-full flex items-center justify-between px-3 py-2.5 min-h-[44px] text-left"
            >
              <span className="text-[10px] font-semibold text-primary uppercase tracking-wider">Generation Proof</span>
              <ChevronDown className={`w-3.5 h-3.5 text-primary/70 transition-transform ${showProof ? "rotate-180" : ""}`} />
            </button>
            {showProof && (
              <div className="px-3 pb-3 space-y-1 text-xs">
                <p className="text-muted-foreground">Images used: <span className="text-foreground font-medium">{lastProof.imageCount}</span></p>
                <p className="text-muted-foreground">Weight per image: <span className="text-foreground font-medium">{lastProof.weightPerImage}</span></p>
                {lastProof.descriptionWeight && (
                  <p className="text-muted-foreground">Description weight: <span className="text-foreground font-medium">{lastProof.descriptionWeight}</span></p>
                )}
                <div className="space-y-0.5 mt-1">
                  {lastProof.imageUrls.map((u, i) => (
                    <p key={i} className="text-[10px] text-muted-foreground/70 truncate">{u}</p>
                  ))}
                </div>
                {lastProof.omittedCount > 0 && (
                  <p className="text-[10px] text-muted-foreground pt-1">
                    {lastProof.selectedCount} photographs selected — blended from {lastProof.imageCount}, spread evenly across all of them, because one generation accepts at most {MAX_REFERENCE_PHOTOS}.
                  </p>
                )}
              </div>
            )}
          </div>
        )}

        {generatedAvatars.length >= MAX_AVATARS && (
          <p className="text-xs text-muted-foreground text-center">
            You've reached the maximum of {MAX_AVATARS} avatars. Delete one to generate a new one.
          </p>
        )}

        {referenceImages.length === 0 && !hasText && generatedAvatars.length < MAX_AVATARS && (
          <p className="text-xs text-muted-foreground text-center">
            Upload at least one reference photo, or add an appearance description, to generate an avatar.
          </p>
        )}
      </div>

    </div>
  );
}