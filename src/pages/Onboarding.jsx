import { useState, useEffect } from "react";
import { base44 } from "@/api/base44Client";
import { useNavigate, Link } from "react-router-dom";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { motion, AnimatePresence } from "framer-motion";
import { Button } from "@/components/ui/button";
import { Loader2 } from "lucide-react";

const BG_IMAGE = "https://media.base44.com/images/public/69bfd8da2f47364437a2deaa/162a4b6d0_file_00000000e46471fb9edd54ccd1916ae3.png";

/**
 * Onboarding / App Readiness Screen
 *
 * Two distinct states handled here:
 *   1. First-time user (no personal character) → the REAL Create a Character experience
 *   2. Returning user → readiness loading screen, preload Home foundation, then route to Home
 *
 * FIRST CHARACTER — COMPLETE CREATION, NEVER A SHORTENED ONE
 * A new account's first personal character is created through the same established
 * Create a Character flow every other character uses: every step, every field, every
 * selection, avatar generation and relationship level control. This screen never asks
 * for a name and generates a character from it — entering a name is not creation, and
 * the app is not authorized to finalize someone the user has not finished creating.
 *
 * The mandatory Servicio hybrid and its VGC Recovery Yard are provisioned by the
 * account itself (account creation trigger), never as a consequence of this flow.
 *
 * PRELOAD CONTRACT:
 * Uses the SAME React Query cache keys as Home so that when the user enters Home,
 * all foundation data is already in cache and Home renders instantly.
 *
 * Keys warmed here (must match Home exactly):
 *   ["user"]                              → auth.me()
 *   ["userSettings", email]              → UserSettings.filter({ owner_email: email })
 *   ["characters", email]                → Character.filter({ owner_email: email })
 */
export default function Onboarding() {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const [step, setStep] = useState(0);

  // Readiness state — tracks whether Home foundation has been preloaded
  const [homeReady, setHomeReady] = useState(false);
  const [readinessError, setReadinessError] = useState(false);

  // Account classification state
  const [isTrulyEmptyAccount, setIsTrulyEmptyAccount] = useState(false);
  const [isCheckingAccount, setIsCheckingAccount] = useState(true);

  // Rotating atmospheric loading phrases
  const loadingPhrases = [
  "Getting your world ready…",
  "Preparing your characters…",
  "Loading your world…",
  "Syncing conversations…",
  "Almost ready…"];

  const [phraseIndex, setPhraseIndex] = useState(0);

  const { data: currentUser } = useQuery({
    queryKey: ['user'],
    queryFn: () => base44.auth.me(),
    staleTime: 5 * 60 * 1000,
    refetchOnWindowFocus: false
  });

  // Rotate phrases while loading
  useEffect(() => {
    if (!isCheckingAccount) return;
    const interval = setInterval(() => {
      setPhraseIndex((i) => (i + 1) % loadingPhrases.length);
    }, 2000);
    return () => clearInterval(interval);
  }, [isCheckingAccount]);

  /**
   * PRELOAD HOME FOUNDATION
   *
   * Fires once when currentUser is available.
   * Populates exactly the cache keys Home reads on mount.
   * No AI calls. No maintenance. No page-specific work.
   *
   * Two outcomes:
   *   A. No personal character yet → show the Create a Character entry
   *   B. Returning user → data is in cache → setHomeReady(true) → show "Enter" button
   */
  useEffect(() => {
    if (!currentUser?.email) return;

    const preloadHomeFoundation = async () => {
      setIsCheckingAccount(true);
      setReadinessError(false);

      try {
        const email = currentUser.email;

        // STEP 1: Warm UserSettings cache (same key as Home's useUserSettings hook)
        let settings = queryClient.getQueryData(["userSettings", email]);
        if (!settings) {
          const settingsList = await base44.entities.UserSettings.filter({ owner_email: email });
          const settingsObj = settingsList[0] || null;
          queryClient.setQueryData(["userSettings", email], settingsObj);
          settings = settingsObj;
        }

        // STEP 2: Warm Characters cache (same key as useOwnedCharacters)
        let characters = queryClient.getQueryData(["characters", email]);
        if (!Array.isArray(characters)) {
          characters = await base44.entities.Character.filter(
            { owner_email: email },
            null,
            300
          );
          queryClient.setQueryData(["characters", email], characters);
        }

        // STEP 3: Classify account — creation needed or returning user?
        // Only a PERSONAL character counts. The mandatory Servicio hybrid is provisioned
        // by the account itself and never represents the user's own character creation.
        const qualifying = (characters || []).filter((c) =>
        c.status !== 'deleted' && c.status !== 'soft_deleted' && c.status !== 'merged' && (
        c.character_type === "active_created_character" ||
        c.character_type === "npc_fictitious" ||
        c.character_type === "NPC_fictitious")
        );

        if (qualifying.length === 0) {
          setIsTrulyEmptyAccount(true);
          setHomeReady(false);
        } else {
          setIsTrulyEmptyAccount(false);
          setHomeReady(true);
          sessionStorage.setItem("home_readiness_complete", "1");
        }
      } catch (err) {
        console.error("[Onboarding] Preload failed:", err?.message);
        // On failure: surface error, offer direct entry to Home
        // NEVER treat a failed query as an empty account
        setReadinessError(true);
        setIsTrulyEmptyAccount(false);
        setHomeReady(false);
      } finally {
        setIsCheckingAccount(false);
      }
    };

    preloadHomeFoundation();
  }, [currentUser?.email]);

  const isLoading = isCheckingAccount || !currentUser;

  return (
    <div
      className="min-h-screen flex items-end justify-center relative overflow-hidden"
      style={{
        backgroundImage: `url(${BG_IMAGE})`,
        backgroundSize: "cover",
        backgroundPosition: "center top",
        backgroundRepeat: "no-repeat"
      }}>
      
      {/* Dark gradient overlay at bottom for legibility */}
      <div className="absolute inset-0 bg-gradient-to-t from-black/80 via-black/30 to-transparent pointer-events-none" />

      {/* Content panel pinned to bottom */}
      <div className="relative z-10 w-full max-w-sm px-6 pb-16 pt-8">
        <AnimatePresence mode="wait">
          {step === 0 &&
          <motion.div
            key="intro"
            initial={{ opacity: 0, y: 30 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -20 }}
            transition={{ duration: 0.4 }}
            className="text-center space-y-5">
            
              {/* Logo / brand */}
              <div className="space-y-2">
                <h1 className="text-3xl font-bold text-white tracking-tight">DigiSideLife</h1>
                <p className="text-white/70 text-sm leading-relaxed">
                  A character that feels real.<br />Built to push back, not just agree.
                </p>
              </div>

              {/* ── State: Loading / preloading Home foundation ── */}
              {isLoading &&
            <div className="flex flex-col items-center gap-3">
                  <div className="w-full h-12 rounded-xl bg-white/10 border border-white/20 flex items-center justify-center gap-2">
                    <Loader2 className="w-4 h-4 text-white/60 animate-spin" />
                    <motion.span
                  key={phraseIndex}
                  initial={{ opacity: 0 }}
                  animate={{ opacity: 1 }}
                  exit={{ opacity: 0 }}
                  transition={{ duration: 0.6 }}
                  className="text-white/60 text-sm">
                  
                      {loadingPhrases[phraseIndex]}
                    </motion.span>
                  </div>
                  <Link to="/home" className="text-xs text-white/40 hover:text-white/70 transition-colors">
                    Go to homepage →
                  </Link>
                </div>
            }

              {/* ── State: Readiness check failed ── */}
              {!isLoading && readinessError &&
            <div className="flex flex-col items-center gap-3">
                  <Link
                to="/home"
                className="block w-full h-12 rounded-xl bg-white text-center font-semibold text-base leading-[48px] text-gray-900 hover:bg-white/90 transition-colors shadow-lg">
                
                    Go to homepage →
                  </Link>
                  <p className="text-xs text-white/50">Having trouble loading? Tap above to continue.</p>
                </div>
            }

              {/* ── State: Returning user — Home is preloaded and ready ── */}
              {!isLoading && !readinessError && homeReady &&
            <div className="space-y-3">
                  <Link
                to="/home"
                className="block w-full h-12 rounded-xl bg-primary text-center font-semibold text-base leading-[48px] text-white hover:bg-primary/90 transition-colors shadow-lg shadow-primary/30">
                
                    Enter →
                  </Link>
                  <p className="text-xs text-white/40 text-center">Your world is ready</p>
                </div>
            }

              {/* ── State: No personal character yet — the complete Create a Character flow ── */}
              {!isLoading && !readinessError && isTrulyEmptyAccount &&
            <div className="space-y-3">
                  <Button
                onClick={() => navigate("/create")}
                className="w-full h-12 rounded-xl bg-primary hover:bg-primary/90 text-white font-semibold text-base shadow-lg shadow-primary/30">
                
                    Create your character
                  </Button>
                  <p className="text-xs text-white/40 text-center">
                    You'll choose their name, appearance, personality and how they feel about you.
                  </p>
                  <Link to="/home" className="block text-center text-xs text-white/40 hover:text-white/70 transition-colors">
                    Go to homepage →
                  </Link>
                </div>
            }
            </motion.div>
          }
        </AnimatePresence>
      </div>
    </div>);

}