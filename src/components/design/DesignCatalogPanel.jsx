import React, { useMemo, useState } from "react";
import { Plus, Search } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { FURNISHING_CATALOG, DESIGN_STYLES } from "@/lib/furnishingCatalog";
import FurnitureShape from "./FurnitureShape";

/**
 * DesignCatalogPanel — the catalogue a room is furnished from.
 *
 * Every design direction carries affordable pieces across the whole room, so a coordinated
 * room never depends on the most expensive items. Pieces the owner already has are shown as
 * owned: placing one again costs nothing.
 */
export default function DesignCatalogPanel({ ownedItemIds = [], onAdd, canBuy = true }) {
  const [style, setStyle] = useState("all");
  const [query, setQuery] = useState("");

  const items = useMemo(() => {
    const q = query.trim().toLowerCase();
    return FURNISHING_CATALOG.filter((i) => {
      if (style !== "all" && i.style !== style) return false;
      if (q && !i.name.toLowerCase().includes(q) && !i.group.toLowerCase().includes(q)) return false;
      return true;
    });
  }, [style, query]);

  const owned = new Set(ownedItemIds);

  return (
    <div className="flex flex-col min-h-0 h-full">
      <div className="p-3 space-y-2 border-b border-border">
        <div className="relative">
          <Search className="w-3.5 h-3.5 absolute left-2.5 top-1/2 -translate-y-1/2 text-muted-foreground" />
          <Input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Search furnishings" className="h-8 pl-8 text-xs" />
        </div>
        <div className="flex gap-1.5 overflow-x-auto scrollbar-hide pb-1">
          <button
            onClick={() => setStyle("all")}
            className={`px-2.5 py-1 rounded-full text-[11px] whitespace-nowrap border ${style === "all" ? "bg-primary text-primary-foreground border-primary" : "border-border text-muted-foreground"}`}
          >
            All styles
          </button>
          {DESIGN_STYLES.map((s) => (
            <button
              key={s.key}
              onClick={() => setStyle(s.key)}
              className={`px-2.5 py-1 rounded-full text-[11px] whitespace-nowrap border ${style === s.key ? "bg-primary text-primary-foreground border-primary" : "border-border text-muted-foreground"}`}
            >
              {s.label}
            </button>
          ))}
        </div>
      </div>

      <div className="flex-1 min-h-0 overflow-y-auto divide-y divide-border/60">
        {items.map((item) => {
          const isOwned = owned.has(item.id);
          return (
            <div key={item.id} className="flex items-center gap-2 px-3 py-2">
              <div className="w-10 h-8 flex items-center justify-center bg-secondary/60 rounded overflow-hidden">
                <svg viewBox="0 0 100 100" className="w-9 h-8">
                  <FurnitureShape type={item.type} color={item.defaultColor} />
                </svg>
              </div>
              <div className="min-w-0 flex-1">
                <p className="text-xs font-medium text-foreground truncate capitalize">{item.name}</p>
                <p className="text-[11px] text-muted-foreground">
                  {isOwned ? "Owned" : `$${item.price}`}
                  <span className="text-muted-foreground/60"> · {item.group}</span>
                </p>
              </div>
              <Button
                size="sm"
                variant={isOwned ? "secondary" : "default"}
                className="h-7 px-2 text-[11px]"
                disabled={!canBuy}
                onClick={() => onAdd(item)}
              >
                <Plus className="w-3 h-3" />
                {isOwned ? "Use" : "Buy"}
              </Button>
            </div>
          );
        })}
        {items.length === 0 && <p className="text-xs text-muted-foreground p-4 text-center">No pieces match that search.</p>}
      </div>
    </div>
  );
}