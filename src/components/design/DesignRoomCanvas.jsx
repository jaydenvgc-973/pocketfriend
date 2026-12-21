import React, { useCallback, useEffect, useRef, useState } from "react";
import FurnitureShape from "./FurnitureShape";
import { catalogById } from "@/lib/furnishingCatalog";

/**
 * DesignRoomCanvas — the room itself.
 *
 * A back wall and a floor, with every placed piece drawn in its own layer. A piece nearer
 * the front of the room is drawn over one behind it, so the arrangement reads in depth.
 * Everything here is the design being worked on: nothing on this canvas touches a saved
 * room, a location record or a character's money.
 */
export default function DesignRoomCanvas({
  layers = [],
  selectedUid = null,
  onSelect,
  onMove,
  wallColor = "#2b2b33",
  floorColor = "#3f3630",
  className = "",
}) {
  const stageRef = useRef(null);
  const dragRef = useRef(null);
  const [dragging, setDragging] = useState(false);

  const pointToPercent = useCallback((clientX, clientY) => {
    const rect = stageRef.current?.getBoundingClientRect();
    if (!rect) return null;
    return {
      x: Math.max(2, Math.min(98, ((clientX - rect.left) / rect.width) * 100)),
      y: Math.max(6, Math.min(98, ((clientY - rect.top) / rect.height) * 100)),
    };
  }, []);

  const handlePointerDown = (event, layer) => {
    event.stopPropagation();
    onSelect?.(layer.uid);
    const point = pointToPercent(event.clientX, event.clientY);
    if (!point) return;
    dragRef.current = { uid: layer.uid, offsetX: layer.x - point.x, offsetY: layer.y - point.y };
    setDragging(true);
    event.currentTarget.setPointerCapture?.(event.pointerId);
  };

  const handlePointerMove = (event) => {
    if (!dragRef.current) return;
    const point = pointToPercent(event.clientX, event.clientY);
    if (!point) return;
    onMove?.(dragRef.current.uid, {
      x: Math.max(2, Math.min(98, point.x + dragRef.current.offsetX)),
      y: Math.max(6, Math.min(98, point.y + dragRef.current.offsetY)),
    });
  };

  const endDrag = () => {
    dragRef.current = null;
    setDragging(false);
  };

  useEffect(() => {
    if (!dragging) return;
    const up = () => endDrag();
    window.addEventListener("pointerup", up);
    window.addEventListener("pointercancel", up);
    return () => {
      window.removeEventListener("pointerup", up);
      window.removeEventListener("pointercancel", up);
    };
  }, [dragging]);

  const ordered = [...layers].sort((a, b) => (a.z || 0) - (b.z || 0));

  return (
    <div
      ref={stageRef}
      onPointerMove={handlePointerMove}
      onPointerUp={endDrag}
      onClick={() => onSelect?.(null)}
      className={`relative w-full overflow-hidden rounded-xl border border-border select-none touch-none ${className}`}
      style={{ aspectRatio: "16 / 11" }}
    >
      {/* Back wall */}
      <div className="absolute inset-0" style={{ background: `linear-gradient(180deg, ${wallColor} 0%, ${wallColor} 58%, #1b1b20 58%)` }} />
      {/* Wall/floor seam and floor, giving the room its depth */}
      <div className="absolute left-0 right-0" style={{ top: "58%", bottom: 0, background: `linear-gradient(180deg, ${floorColor} 0%, #241f1b 100%)` }} />
      <div className="absolute left-0 right-0" style={{ top: "58%", height: "2px", background: "rgba(255,255,255,0.08)" }} />
      {/* Light fall-off from the room's own light sources */}
      <div className="absolute inset-0 pointer-events-none" style={{ background: "radial-gradient(120% 70% at 50% 10%, rgba(255,246,214,0.10), transparent 60%)" }} />

      {ordered.length === 0 && (
        <div className="absolute inset-0 flex items-center justify-center">
          <p className="text-xs text-white/45 px-8 text-center">Choose a piece from the catalogue to begin furnishing this room.</p>
        </div>
      )}

      {ordered.map((layer) => {
        const item = catalogById(layer.item_id);
        if (!item) return null;
        const width = 22 * (layer.scale || 1) * (item.ratio > 1.6 ? 1.25 : 1);
        const isSelected = layer.uid === selectedUid;
        return (
          <div
            key={layer.uid}
            onPointerDown={(e) => handlePointerDown(e, layer)}
            onClick={(e) => e.stopPropagation()}
            className={`absolute ${dragging ? "cursor-grabbing" : "cursor-grab"}`}
            style={{
              left: `${layer.x}%`,
              top: `${layer.y}%`,
              width: `${width}%`,
              transform: "translate(-50%, -78%)",
              zIndex: 10 + Math.round(layer.z || 0),
              filter: item.floorLayer ? "none" : "drop-shadow(0 6px 10px rgba(0,0,0,0.45))",
              outline: isSelected ? "1.5px dashed hsl(var(--primary))" : "none",
              outlineOffset: 4,
              borderRadius: 4,
            }}
            title={item.name}
          >
            <svg viewBox="0 0 100 100" className="w-full h-auto block" style={{ aspectRatio: String(item.ratio) }}>
              <FurnitureShape type={item.type} color={layer.color || item.defaultColor} />
            </svg>
          </div>
        );
      })}
    </div>
  );
}