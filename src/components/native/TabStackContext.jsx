import React, { createContext, useCallback, useContext, useEffect, useRef } from "react";
import { useLocation, useNavigate } from "react-router-dom";

/**
 * TabStackContext — the store app's tab memory.
 *
 * Each of the six tabs remembers the last page the user was on inside it, and where they
 * had scrolled. Pressing a tab returns there; pressing the tab you are already in returns
 * to its root and forgets the remembered page.
 *
 * Nothing here exists on the website: BottomNav renders its plain links when no provider
 * is present, so web navigation is untouched.
 */
const TabStackContext = createContext(null);

export const TAB_ROOTS = ["/home", "/travel", "/create", "/locations", "/moments", "/settings"];

const STACK_KEY = "tab-stack";
const scrollKey = (path) => `tab-scroll:${path}`;

function readStack() {
  try {
    return JSON.parse(sessionStorage.getItem(STACK_KEY) || "{}") || {};
  } catch {
    return {};
  }
}

function writeStack(stack) {
  try {
    sessionStorage.setItem(STACK_KEY, JSON.stringify(stack));
  } catch {
    /* storage unavailable — tab memory simply does not persist */
  }
}

/** Which tab a path belongs to, if any. */
export function tabRootFor(pathname) {
  return TAB_ROOTS.find((root) => pathname === root || pathname.startsWith(`${root}/`)) || null;
}

export function TabStackProvider({ children }) {
  const location = useLocation();
  const navigate = useNavigate();
  const previousPath = useRef(null);

  // Remember the page and the scroll position of the tab the user is leaving, then restore
  // the scroll position of the page they arrive at. Runs on every pathname change.
  useEffect(() => {
    const leaving = previousPath.current;
    if (leaving && leaving !== location.pathname) {
      try {
        sessionStorage.setItem(scrollKey(leaving), String(window.scrollY || 0));
      } catch {
        /* ignore */
      }
    }
    previousPath.current = location.pathname;

    const root = tabRootFor(location.pathname);
    if (root) {
      const stack = readStack();
      stack[root] = `${location.pathname}${location.search || ""}`;
      writeStack(stack);
    }

    let saved = 0;
    try {
      saved = Number(sessionStorage.getItem(scrollKey(location.pathname)) || 0);
    } catch {
      saved = 0;
    }
    if (saved > 0) {
      requestAnimationFrame(() => window.scrollTo(0, saved));
    }
  }, [location.pathname, location.search]);

  // Keep the current page's scroll position current while the user scrolls, so returning to
  // a tab lands where they left it rather than at the top.
  useEffect(() => {
    let frame = null;
    const onScroll = () => {
      if (frame) return;
      frame = requestAnimationFrame(() => {
        frame = null;
        try {
          sessionStorage.setItem(scrollKey(location.pathname), String(window.scrollY || 0));
        } catch {
          /* ignore */
        }
      });
    };
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => {
      window.removeEventListener("scroll", onScroll);
      if (frame) cancelAnimationFrame(frame);
    };
  }, [location.pathname]);

  const tabNavigate = useCallback((rootPath) => {
    const stack = readStack();
    const remembered = stack[rootPath];
    const activeRoot = tabRootFor(location.pathname);

    // Pressing the tab you are already in: back to its root, and forget the stored page.
    if (activeRoot === rootPath) {
      delete stack[rootPath];
      writeStack(stack);
      try {
        sessionStorage.removeItem(scrollKey(rootPath));
      } catch {
        /* ignore */
      }
      navigate(rootPath, { replace: true });
      requestAnimationFrame(() => window.scrollTo(0, 0));
      return;
    }

    // Otherwise return to the page this tab was last on, or its root on a first visit.
    const target = remembered && remembered !== rootPath ? remembered : rootPath;
    navigate(target, { replace: false });
  }, [location.pathname, navigate]);

  return (
    <TabStackContext.Provider value={{ tabNavigate }}>
      {children}
    </TabStackContext.Provider>
  );
}

/** Null on the website — BottomNav then keeps its plain links. */
export function useTabStack() {
  return useContext(TabStackContext);
}