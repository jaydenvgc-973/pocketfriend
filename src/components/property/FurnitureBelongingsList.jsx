import React from "react";
import { Package, Sofa } from "lucide-react";
import { catalogById } from "@/lib/furnishingCatalog";

/**
 * FurnitureBelongingsList — the furnishings an owner actually owns.
 *
 * A piece stays in this list whether it is standing in a room or in storage: ownership is not
 * affected by where a piece currently is. This is the record Interior Design reads when it
 * decides which furnishings a person already has and can put in a room without buying again.
 */
export default function FurnitureBelongingsList({ furniture = [] }) {
  if (!furniture.length) {
    return (
      <p className="text-[10px] text-muted-foreground">
        No furnishings yet. Anything bought while decorating a room appears here.
      </p>
    );
  }

  const placed = furniture.filter((f) => !f.stored);
  const stored = furniture.filter((f) => f.stored);

  const Row = ({ piece }) => {
    const item = catalogById(piece.item_id);
    return (
      <div className="flex items-center gap-2 py-1.5 border-b border-border/60 last:border-0">
        <span
          className="w-4 h-4 rounded-sm border border-border flex-shrink-0"
          style={{ background: piece.color || item?.defaultColor || "#8b9c86" }}
        />
        <span className="flex-1 min-w-0">
          <span className="block text-[11px] text-foreground capitalize truncate">
            {piece.name || item?.name || String(piece.item_id || "").replace(/_/g, " ")}
          </span>
          <span className="block text-[10px] text-muted-foreground">
            {piece.stored ? "In storage" : "In a room"}
            {piece.price_paid ? ` · $${piece.price_paid}` : ""}
          </span>
        </span>
      </div>
    );
  };

  return (
    <div className="space-y-1">
      <div className="flex items-center gap-2 text-[11px] text-muted-foreground">
        <Sofa className="w-3.5 h-3.5" />
        {furniture.length} piece{furniture.length === 1 ? "" : "s"} · {placed.length} in a room
        {stored.length > 0 && (
          <span className="flex items-center gap-1">
            <Package className="w-3 h-3" /> {stored.length} stored
          </span>
        )}
      </div>
      <div>
        {furniture.map((piece) => (
          <Row key={piece.belonging_id || `${piece.item_id}-${piece.acquired_at}`} piece={piece} />
        ))}
      </div>
    </div>
  );
}