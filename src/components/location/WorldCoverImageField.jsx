import React, { useRef, useState } from "react";
import { base44 } from "@/api/base44Client";
import { ImagePlus, Loader2, RefreshCw, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";

/**
 * WorldCoverImageField — the World's own cover image.
 *
 * One picture that represents the entire environment, used on the World's card.
 * It is stored on the World record itself and is never taken from, or written into,
 * any zone's image list — the categories and zones inside the World keep their own
 * reference images untouched.
 */
export default function WorldCoverImageField({ value, onChange, readOnly = false }) {
  const inputRef = useRef(null);
  const [uploading, setUploading] = useState(false);
  const [error, setError] = useState("");

  const handleFile = async (event) => {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file) return;
    setUploading(true);
    setError("");
    try {
      const res = await base44.integrations.Core.UploadPublicFile({ file });
      if (!res?.file_url) throw new Error("The image could not be uploaded.");
      onChange(res.file_url);
    } catch (err) {
      setError(err?.message || "The image could not be uploaded.");
    } finally {
      setUploading(false);
    }
  };

  return (
    <div className="space-y-2">
      <label className="text-xs text-muted-foreground uppercase tracking-wider block">World Cover Image</label>
      <p className="text-[11px] text-muted-foreground">
        The picture that represents this whole World. It is kept separate from the images of its
        categories and zones.
      </p>

      <div className="w-full aspect-[16/9] rounded-xl overflow-hidden border border-border bg-secondary/30 flex items-center justify-center">
        {value ? (
          <img src={value} alt="World cover" className="w-full h-full object-cover" />
        ) : (
          <div className="flex flex-col items-center gap-1 text-muted-foreground">
            <span className="text-2xl">🌍</span>
            <span className="text-[11px]">No cover image yet</span>
          </div>
        )}
      </div>

      {!readOnly && (
        <div className="flex gap-2">
          <input ref={inputRef} type="file" accept="image/*" onChange={handleFile} className="hidden" />
          <Button
            type="button"
            size="sm"
            variant={value ? "outline" : "default"}
            onClick={() => inputRef.current?.click()}
            disabled={uploading}
            className="h-8 rounded-lg gap-1 text-xs"
          >
            {uploading ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : value ? <RefreshCw className="w-3.5 h-3.5" /> : <ImagePlus className="w-3.5 h-3.5" />}
            {uploading ? "Uploading..." : value ? "Replace" : "Upload Image"}
          </Button>
          {value && (
            <Button
              type="button"
              size="sm"
              variant="outline"
              onClick={() => onChange("")}
              disabled={uploading}
              className="h-8 rounded-lg gap-1 text-xs text-destructive hover:text-destructive"
            >
              <Trash2 className="w-3.5 h-3.5" /> Remove
            </Button>
          )}
        </div>
      )}

      {error && <p className="text-xs text-destructive bg-destructive/10 rounded-lg px-2 py-1.5">{error}</p>}
    </div>
  );
}