import { useEffect, useState } from "react";

/**
 * Whether the app is running inside the store app's WebView.
 *
 * Only the store app gets native behaviour (tab memory, hardware back, pull-to-refresh,
 * tap targets, overscroll, selection). A normal browser — on a computer or a phone —
 * keeps the website exactly as it is, so every native change is gated on this.
 */
export function isNativeApp() {
  if (typeof window === "undefined") return false;
  try {
    return Boolean(
      window.base44App ||
      window.__base44NativePreview ||
      new URLSearchParams(window.location.search).get("base44_native") === "1"
    );
  } catch {
    return Boolean(window.base44App || window.__base44NativePreview);
  }
}

/**
 * Re-checks after load, because the bridge is injected by the store app shell.
 */
export function useIsNativeApp() {
  const [isNative, setIsNative] = useState(isNativeApp);
  useEffect(() => {
    setIsNative(isNativeApp());
    const id = window.setTimeout(() => setIsNative(isNativeApp()), 400);
    return () => window.clearTimeout(id);
  }, []);
  return isNative;
}