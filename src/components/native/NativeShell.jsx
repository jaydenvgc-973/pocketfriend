import React, { useEffect } from "react";
import { useLocation } from "react-router-dom";
import { useIsNativeApp } from "@/lib/nativeApp";
import { TabStackProvider } from "@/components/native/TabStackContext";

/**
 * NativeShell — everything the store app adds around the existing app, and nothing else.
 *
 * On the website it renders its children unchanged (no provider, no wrapper, no class), so
 * every route, style and gesture stays exactly as it is. Inside the store app it turns on
 * the native class (overscroll, selection, tap targets, type scale), supplies tab memory,
 * and applies the device's horizontal safe-area insets to the app shell.
 */
export default function NativeShell({ children }) {
  const isNative = useIsNativeApp();
  const location = useLocation();

  useEffect(() => {
    if (!isNative) return undefined;
    document.documentElement.classList.add("native-app");
    return () => document.documentElement.classList.remove("native-app");
  }, [isNative]);

  if (!isNative) return children;

  return (
    <TabStackProvider>
      <div className="native-shell">
        <div key={location.pathname} className="native-page">
          {children}
        </div>
      </div>
    </TabStackProvider>
  );
}