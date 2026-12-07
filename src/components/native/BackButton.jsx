import React from "react";
import { ArrowLeft } from "lucide-react";
import useSafeBack from "@/hooks/useSafeBack";

/**
 * The back control every child page uses. Same icon, same size, same place — the only
 * difference is where it goes: real history in the store app, the page's established
 * destination on the website.
 */
export default function BackButton({ fallbackPath = "/home", className = "", label = "Back" }) {
  const goBack = useSafeBack(fallbackPath);
  return (
    <button
      type="button"
      onClick={goBack}
      aria-label={label}
      className={`native-tap ${className}`}
    >
      <ArrowLeft className="w-5 h-5" />
    </button>
  );
}