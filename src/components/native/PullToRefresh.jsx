import React, { useCallback, useRef, useState } from "react";
import { Loader2 } from "lucide-react";
import { useIsNativeApp } from "@/lib/nativeApp";

const THRESHOLD = 70;

/** A dialog, sheet, popover or menu is open — a pull must never start behind it. */
function overlayIsOpen() {
  return Boolean(document.querySelector(
    '[role="dialog"][data-state="open"], [role="alertdialog"][data-state="open"], [data-state="open"][data-radix-popper-content-wrapper]'
  ));
}

/**
 * PullToRefresh — the store app's pull gesture.
 *
 * Additive and opt-in: it renders its children untouched on the website and only listens
 * while the app runs in the store app's WebView. It reveals a spinner by growing a strip
 * above the content — never by transforming it — so sticky headers and the fixed tab bar
 * keep behaving exactly as they do now.
 */
export default function PullToRefresh({ onRefresh, children }) {
  const isNative = useIsNativeApp();
  const [distance, setDistance] = useState(0);
  const [refreshing, setRefreshing] = useState(false);
  const startY = useRef(null);
  const tracking = useRef(false);

  const onTouchStart = useCallback((event) => {
    if (!isNative || refreshing || overlayIsOpen()) return;
    if ((window.scrollY || 0) > 0) return;
    startY.current = event.touches[0].clientY;
    tracking.current = true;
  }, [isNative, refreshing]);

  const onTouchMove = useCallback((event) => {
    if (!tracking.current || startY.current === null) return;
    const delta = event.touches[0].clientY - startY.current;
    if (delta <= 0) {
      setDistance(0);
      return;
    }
    setDistance(Math.min(delta, THRESHOLD * 1.4));
  }, []);

  const onTouchEnd = useCallback(async () => {
    if (!tracking.current) return;
    tracking.current = false;
    startY.current = null;
    const pulled = distance;
    if (pulled < THRESHOLD || typeof onRefresh !== "function") {
      setDistance(0);
      return;
    }
    setRefreshing(true);
    setDistance(THRESHOLD * 0.8);
    try {
      await onRefresh();
    } finally {
      setRefreshing(false);
      setDistance(0);
    }
  }, [distance, onRefresh]);

  if (!isNative) return children;

  return (
    <div
      onTouchStart={onTouchStart}
      onTouchMove={onTouchMove}
      onTouchEnd={onTouchEnd}
      onTouchCancel={onTouchEnd}
    >
      <div
        className="flex items-end justify-center overflow-hidden transition-[height] duration-150"
        style={{ height: distance }}
        aria-hidden={!refreshing}
      >
        <Loader2
          className={`w-5 h-5 mb-1.5 text-primary ${refreshing ? "animate-spin" : ""}`}
          style={{ opacity: refreshing ? 1 : Math.min(1, distance / THRESHOLD) }}
        />
      </div>
      {children}
    </div>
  );
}