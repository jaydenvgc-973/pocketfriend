import React from "react";
import { ArrowDown, ArrowUp, Minus, Plus, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { FINISHES, catalogById } from "@/lib/furnishingCatalog";

/**
 * DesignItemInspector — the piece currently selected in the room.
 *
 * Finish, size and layer order are all changed here, and every change is only the design
 * being worked on until it is deliberately saved.
 */
export default function DesignItemInspector({ layer, onChange, onRemove, onStore }) {
  const item = layer ? catalogById(layer.item_id) : null;
  if (!layer || !item) {
    return (
      <div className="p-4 text-xs text-muted-foreground">
        Select a piece in the room to change its finish, size or layer.
      </div>
    );
  }

  return (
    <div className="p-3 space-y-3">
      <div>
        <p className="text-xs font-semibold text-foreground capitalize">{item.name}</p>
        <p className="text-[11px] text-muted-foreground">
          {layer.owned_item_id ? "From your belongings" : `$${item.price}`}
        </p>
      </div>

      <div>
        <p className="text-[11px] text-muted-foreground mb-1.5">Finish</p>
        <div className="flex flex-wrap gap-1.5">
          {FINISHES.map((f) => (
            <button
              key={f.key}
              title={f.label}
              onClick={() => onChange({ color: f.hex })}
              className={`w-6 h-6 rounded-full border-2 ${layer.color === f.hex ? "border-primary" : "border-border"}`}
              style={{ background: f.hex }}
            />
          ))}
        </div>
      </div>

      <div className="flex items-center gap-2">
        <p className="text-[11px] text-muted-foreground flex-1">Size</p>
        <Button size="sm" variant="outline" className="h-7 w-7 p-0" onClick={() => onChange({ scale: Math.max(0.6, (layer.scale || 1) - 0.1) })}>
          <Minus className="w-3 h-3" />
        </Button>
        <span className="text-[11px] text-foreground w-9 text-center">{Math.round((layer.scale || 1) * 100)}%</span>
        <Button size="sm" variant="outline" className="h-7 w-7 p-0" onClick={() => onChange({ scale: Math.min(1.8, (layer.scale || 1) + 0.1) })}>
          <Plus className="w-3 h-3" />
        </Button>
      </div>

      <div className="flex items-center gap-2">
        <p className="text-[11px] text-muted-foreground flex-1">Layer</p>
        <Button size="sm" variant="outline" className="h-7 px-2 text-[11px]" onClick={() => onChange({ z: (layer.z || 0) - 1 })}>
          <ArrowDown className="w-3 h-3" /> Back
        </Button>
        <Button size="sm" variant="outline" className="h-7 px-2 text-[11px]" onClick={() => onChange({ z: (layer.z || 0) + 1 })}>
          <ArrowUp className="w-3 h-3" /> Front
        </Button>
      </div>

      <div className="flex gap-2 pt-1">
        {layer.owned_item_id && (
          <Button size="sm" variant="secondary" className="h-7 flex-1 text-[11px]" onClick={onStore}>
            Store piece
          </Button>
        )}
        <Button size="sm" variant="outline" className="h-7 flex-1 text-[11px] text-destructive" onClick={onRemove}>
          <Trash2 className="w-3 h-3" /> Remove
        </Button>
      </div>
    </div>
  );
}