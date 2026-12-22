import React, { useCallback, useEffect, useRef, useState } from "react";
import FurnitureShape from "./FurnitureShape";
import { catalogById } from "@/lib/furnishingCatalog";

/**
 * DesignRoomCanvas — the room itself.
 *
 * A back wall and a floor, with every placed piece drawn in its own layer. A piece nearer
 * the front of the room is drawn over one behind it, so the arrangement reads in depth.
 *
 * Every placed piece stays selectable and draggable for as long as the studio is open:
 * the drag is tracked on the window, not on the piece, because a captured pointer would
 * deliver every movement to the piece and the room would never hear it.
 */
export default function DesignRoomCanvas({
  layers = [],
  selectedUid = null,
  onSelect,
  onMove,
  wallColor = "#2b2b33",
  floorColor = "#3f3630",
  readOnly = false,
  className = "",
}) {
  const stageRef = useRef(null);
  const dragRef = useRef(null);
  const [dragging, setDragging] = useState(false);

  const pointToPercent = useCallback((clientX, clientY) => {
    const rect = stageRef.current?.getBoundingClientRect();
    if (!rect) return null;
    return {
      x: ((clientX - rect.left) / rect.width) * 100,
      y: ((clientY - rect.top) / rect.height) * 100,
    };
  }, []);

  const handlePointerDown = (event, layer) => {
    if (readOnly) return;
    event.stopPropagation();
    onSelect?.(layer.uid);
    const point = pointToPercent(event.clientX, event.clientY);
    if (!point) return;
    dragRef.current = { uid: layer.uid, offsetX: layer.x - point.x, offsetY: layer.y - point.y };
    setDragging(true);
  };

  // The drag is followed on the window so it keeps working however the pointer is captured,
  // over the room or outside it.
  useEffect(() => {
    if (!dragging) return;
    const move = (event) => {
      const drag = dragRef.current;
      if (!drag) return;
      const point = pointToPercent(event.clientX, event.clientY);
      if (!point) return;
      onMove?.(drag.uid, {
        x: Math.max(4, Math.min(96, point.x + drag.offsetX)),
        y: Math.max(6, Math.min(94, point.y + drag.offsetY)),
      });
    };
    const up = () => {
      dragRef.current = null;
      setDragging(false);
    };
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", up);
    window.addEventListener("pointercancel", up);
    return () => {
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", up);
      window.removeEventListener("pointercancel", up);
    };
  }, [dragging, onMove, pointToPercent]);

  const ordered = [...layers].sort((a, b) => (a.z || 0) - (b.z || 0));
  const wallFloorLine = 58;

  return (
    <div
      ref={stageRef}
      onPointerDown={readOnly ? undefined : () => onSelect?.(null)}
      className={`relative w-full overflow-hidden rounded-xl border border-border select-none ${readOnly ? "" : "touch-none"} ${className}`}
      style={{ aspectRatio: "16 / 11" }}
    >
      {/* Wall */}
      <div className="absolute inset-0" style={{ background: `linear-gradient(180deg, ${wallColor} 0%, ${shadeHex(wallColor, -12)} 56%, #191a1e 58%)` }} />
      {/* Skirting board, so the wall meets the floor instead of ending */}
      <div className="absolute left-0 right-0" style={{ top: `calc(${wallFloorLine}% - 6px)`, height: "6px", background: shadeHex(wallColor, 16), opacity: 0.5 }} />
      {/* Floor with perspective boards running away from the viewer */}
      <div className="absolute left-0 right-0" style={{ top: `${wallFloorLine}%`, bottom: 0, background: `linear-gradient(180deg, ${floorColor} 0%, ${shadeHex(floorColor, -26)} 100%)` }}>
        <svg viewBox="0 0 100 42" preserveAspectRatio="none" className="w-full h-full">
          {[...Array(7)].map((_, i) => (
            <line
              key={i}
              x1={50 + (i - 3) * 9}
              y1="0"
              x2={50 + (i - 3) * 26}
              y2="42"
              stroke={shadeHex(floorColor, -16)}
              strokeWidth="0.4"
              opacity="0.45"
            />
          ))}
        </svg>
      </div>
      {/* Room light and a soft vignette */}
      <div className="absolute inset-0 pointer-events-none" style={{ background: "radial-gradient(120% 70% at 50% 8%, rgba(255,246,214,0.12), transparent 62%)" }} />
      <div className="absolute inset-0 pointer-events-none" style={{ background: "radial-gradient(130% 100% at 50% 55%, transparent 55%, rgba(0,0,0,0.35) 100%)" }} />

      {ordered.length === 0 && (
        <div className="absolute inset-0 flex items-center justify-center">
          <p className="text-xs text-white/45 px-8 text-center">Choose a piece from the catalogue to begin furnishing this room.</p>
        </div>
      )}

      {ordered.map((layer) => {
        const item = catalogById(layer.item_id);
        if (!item) return null;
        const isSelected = layer.uid === selectedUid && !readOnly;
        // Wide pieces take more of the room's width, tall pieces less, so proportions hold.
        const width = 20 * (layer.scale || 1) * Math.min(1.9, Math.max(0.7, item.ratio / 1.35));
        // A floor piece stands on its anchor point; a wall piece is centred on it.
        const anchorY = item.wall ? -50 : item.floorLayer ? -50 : -88;
        return (
          <div
            key={layer.uid}
            onPointerDown={(event) => handlePointerDown(event, layer)}
            className={`absolute ${readOnly ? "" : dragging ? "cursor-grabbing" : "cursor-grab"}`}
            style={{
              left: `${layer.x}%`,
              top: `${layer.y}%`,
              width: `${width}%`,
              transform: `translate(-50%, ${anchorY}%)`,
              zIndex: 10 + Math.round(layer.y) + Math.round((layer.z || 0) * 2),
              filter: item.floorLayer ? "none" : "drop-shadow(0 5px 8px rgba(0,0,0,0.35))",
              outline: isSelected ? "1.5px dashed hsl(var(--primary))" : "none",
              outlineOffset: 3,
              borderRadius: 4,
            }}
            title={item.name}
          >
            <svg viewBox="0 0 100 100" className="w-full h-auto block" style={{ aspectRatio: String(item.ratio) }}>
              <FurnitureShape type={item.type} color={layer.color || item.defaultColor} />
            </svg>
            {isSelected && (
              <span className="absolute -top-4 left-1/2 -translate-x-1/2 whitespace-nowrap rounded bg-primary px-1.5 py-0.5 text-[9px] font-medium text-primary-foreground">
                drag to move
              </span>
            )}
          </div>
        );
      })}
    </div>
  );
}

function shadeHex(hex, amount) {
  const h = String(hex || "#2b2b33").replace("#", "");
  const n = h.length === 3 ? h.split("").map((c) => c + c).join("") : h;
  const num = parseInt(n, 16);
  const r = Math.max(0, Math.min(255, ((num >> 16) & 255) + amount));
  const g = Math.max(0, Math.min(255, ((num >> 8) & 255) + amount));
  const b = Math.max(0, Math.min(255, (num & 255) + amount));
  return `#${((r << 16) | (g << 8) | b).toString(16).padStart(6, "0")}`;
}