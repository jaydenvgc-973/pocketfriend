import React, { useEffect, useRef, useState } from "react";
import { AnimatePresence, motion } from "framer-motion";
import { ChevronLeft, ChevronRight, Play } from "lucide-react";

/**
 * FeaturedProgrammingSlideshow — what is on tonight, across the top of the channel.
 *
 * One large landscape still at a time, taken from the programming itself, with the title, the
 * person it belongs to and its type over a soft gradient. The whole still is the control:
 * selecting it opens that program in this same space, which the Television page does by
 * putting its player where this strip sits.
 *
 * The strip advances on its own and holds still while it is being looked at or touched. It
 * never starts playing anything by itself — becoming visible is not a request to play.
 */

const ROTATION_MS = 6500;

export default function FeaturedProgrammingSlideshow({ items = [], onPlay }) {
  const [index, setIndex] = useState(0);
  const [paused, setPaused] = useState(false);
  const touchStart = useRef(null);

  // The strip can shrink while it is on screen (a video unpublished, a broadcast removed).
  useEffect(() => {
    setIndex((current) => Math.min(current, Math.max(0, items.length - 1)));
  }, [items.length]);

  // Each slide gets its own full turn. The timer is cleared whenever the slide changes or the
  // component goes away, so nothing keeps running in the background.
  useEffect(() => {
    if (paused || items.length < 2) return undefined;
    const timer = setTimeout(() => setIndex((current) => (current + 1) % items.length), ROTATION_MS);
    return () => clearTimeout(timer);
  }, [index, paused, items.length]);

  if (items.length === 0) return null;

  const item = items[index] || items[0];
  const step = (delta) => setIndex((current) => (current + delta + items.length) % items.length);

  return (
    <section className="space-y-2" aria-label="Featured programming">
      <div
        className="relative rounded-2xl overflow-hidden border border-border bg-black aspect-[16/9]"
        onMouseEnter={() => setPaused(true)}
        onMouseLeave={() => setPaused(false)}
        onTouchStart={(event) => {
          touchStart.current = event.touches?.[0]?.clientX ?? null;
          setPaused(true);
        }}
        onTouchEnd={(event) => {
          const start = touchStart.current;
          const end = event.changedTouches?.[0]?.clientX ?? null;
          touchStart.current = null;
          setPaused(false);
          if (start === null || end === null) return;
          const moved = end - start;
          if (Math.abs(moved) > 40) step(moved < 0 ? 1 : -1);
        }}
      >
        <AnimatePresence initial={false}>
          <motion.button
            key={item.key}
            type="button"
            onClick={() => onPlay?.(item)}
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.45, ease: "easeOut" }}
            className="absolute inset-0 w-full h-full text-left"
            aria-label={`Play ${item.title}`}
          >
            <img src={item.image} alt="" className="absolute inset-0 w-full h-full object-cover" />
            <div className="absolute inset-0 bg-gradient-to-t from-black via-black/35 to-black/5" />

            <div className="absolute inset-x-0 bottom-0 p-3 sm:p-4">
              <p className="text-xs uppercase tracking-widest text-primary/90">{item.badge}</p>
              <p className="mt-0.5 text-lg sm:text-xl font-bold text-white leading-tight line-clamp-2">
                {item.title}
              </p>
              {item.subtitle && (
                <p className="mt-0.5 text-sm text-white/70 line-clamp-1">{item.subtitle}</p>
              )}
              <span className="mt-2 inline-flex items-center gap-1.5 rounded-lg bg-primary px-3 min-h-11 text-sm font-semibold text-primary-foreground">
                <Play className="w-4 h-4" fill="currentColor" /> Play
              </span>
            </div>
          </motion.button>
        </AnimatePresence>

        {items.length > 1 && (
          <>
            <button
              type="button"
              onClick={() => step(-1)}
              aria-label="Previous featured program"
              className="absolute left-1.5 top-1/2 -translate-y-1/2 z-10 min-h-11 min-w-11 flex items-center justify-center rounded-full bg-black/45 text-white/85 hover:text-white"
            >
              <ChevronLeft className="w-5 h-5" />
            </button>
            <button
              type="button"
              onClick={() => step(1)}
              aria-label="Next featured program"
              className="absolute right-1.5 top-1/2 -translate-y-1/2 z-10 min-h-11 min-w-11 flex items-center justify-center rounded-full bg-black/45 text-white/85 hover:text-white"
            >
              <ChevronRight className="w-5 h-5" />
            </button>
          </>
        )}
      </div>

      {items.length > 1 && (
        <div className="flex items-center justify-center">
          {items.map((entry, position) => (
            <button
              key={entry.key}
              type="button"
              onClick={() => setIndex(position)}
              aria-label={`Show ${entry.title}`}
              aria-current={position === index}
              className="min-h-11 px-1 flex items-center"
            >
              <span
                className={`h-1.5 rounded-full transition-all ${
                  position === index ? "w-6 bg-primary" : "w-1.5 bg-white/30"
                }`}
              />
            </button>
          ))}
        </div>
      )}
    </section>
  );
}