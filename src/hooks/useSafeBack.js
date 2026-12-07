import { useCallback } from "react";
import { useNavigate } from "react-router-dom";
import { isNativeApp } from "@/lib/nativeApp";

/**
 * The one back behaviour every page uses.
 *
 * In the store app it follows real history (navigate(-1)) so a deep flow walks back the
 * way the user came; when there is no history to walk — an opened link, a fresh launch —
 * it falls back to the page's own established destination.
 *
 * On the website the fallback is used exactly as before, so every existing back control
 * still lands where it always did.
 */
export default function useSafeBack(fallbackPath = "/home") {
  const navigate = useNavigate();
  return useCallback(() => {
    if (isNativeApp()) {
      const idx = window.history.state?.idx;
      if (typeof idx === "number" && idx > 0) {
        navigate(-1);
        return;
      }
    }
    navigate(fallbackPath);
  }, [navigate, fallbackPath]);
}