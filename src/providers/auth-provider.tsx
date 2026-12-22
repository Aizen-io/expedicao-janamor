"use client";

import type { User } from "@supabase/supabase-js";
import { createContext, useCallback, useContext, useEffect, useMemo, useState } from "react";
import { supabase } from "@/lib/supabase/client";
import type { Profile } from "@/lib/types";

const SESSION_MAX_AGE_MS = 10 * 60 * 60 * 1000; // 10 hours
const SESSION_STARTED_KEY = "expedicao-session-started-at";

interface AuthContextValue {
  user: User | null;
  profile: Profile | null;
  loading: boolean;
  refreshProfile: () => Promise<void>;
}

const AuthContext = createContext<AuthContextValue | null>(null);

function readSessionStart(): number | null {
  if (typeof window === "undefined") return null;
  try {
    const raw = window.localStorage.getItem(SESSION_STARTED_KEY);
    const parsed = raw ? Number(raw) : NaN;
    return Number.isFinite(parsed) && parsed > 0 ? parsed : null;
  } catch {
    return null;
  }
}

function writeSessionStart(timestamp = Date.now()) {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(SESSION_STARTED_KEY, String(timestamp));
  } catch {
    // Ignore storage errors in private browsing modes.
  }
}

function clearSessionStart() {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.removeItem(SESSION_STARTED_KEY);
  } catch {
    // Ignore storage errors in private browsing modes.
  }
}

function isSessionExpired(): boolean {
  const startedAt = readSessionStart();
  if (!startedAt) return false;
  return Date.now() - startedAt >= SESSION_MAX_AGE_MS;
}

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [user, setUser] = useState<User | null>(null);
  const [profile, setProfile] = useState<Profile | null>(null);
  const [loading, setLoading] = useState(Boolean(supabase));

  const loadProfile = useCallback(async (userId: string) => {
    if (!supabase) return;
    const { data } = await supabase.from("profiles").select("*").eq("id", userId).single();
    setProfile((data as Profile | null) ?? null);
  }, []);

  const refreshProfile = useCallback(async () => {
    if (user) await loadProfile(user.id);
  }, [loadProfile, user]);

  useEffect(() => {
    if (!supabase) {
      return;
    }

    let active = true;
    let hasSignedIn = false;

    const loadProfileWithExpiryCheck = async (currentUser: User | null, isFreshSignIn: boolean) => {
      if (!currentUser) {
        clearSessionStart();
        setUser(null);
        setProfile(null);
        setLoading(false);
        return;
      }

      const { data } = await supabase!.from("profiles").select("*").eq("id", currentUser.id).single();
      if (!active) return;
      const loadedProfile = (data as Profile | null) ?? null;

      // Dedicated Store TV accounts (role === 'screen') stay signed in 24/7.
      if (loadedProfile?.role === "screen") {
        clearSessionStart();
        setUser(currentUser);
        setProfile(loadedProfile);
        setLoading(false);
        return;
      }

      if (isFreshSignIn || !readSessionStart()) {
        writeSessionStart();
      } else if (isSessionExpired()) {
        clearSessionStart();
        await supabase?.auth.signOut();
        if (active) {
          setUser(null);
          setProfile(null);
          setLoading(false);
        }
        return;
      }

      setUser(currentUser);
      setProfile(loadedProfile);
      setLoading(false);
    };

    supabase.auth.getUser().then(({ data, error }) => {
      if (!active || hasSignedIn) return;
      if (error || !data.user) {
        clearSessionStart();
        setUser(null);
        setProfile(null);
        setLoading(false);
        return;
      }
      void loadProfileWithExpiryCheck(data.user, false);
    });

    const { data: listener } = supabase.auth.onAuthStateChange((event, session) => {
      if (!active) return;
      if (event === "INITIAL_SESSION") {
        return;
      }
      if (event === "SIGNED_OUT") {
        hasSignedIn = false;
        clearSessionStart();
        setUser(null);
        setProfile(null);
        setLoading(false);
        return;
      }
      if (event === "SIGNED_IN" && session?.user) {
        hasSignedIn = true;
        // Set user and fresh session timestamp immediately so AuthGate never
        // bounces slow mobile devices back to /login while the profile loads.
        writeSessionStart();
        setUser(session.user);
        setLoading(true);
      }
      void loadProfileWithExpiryCheck(session?.user ?? null, event === "SIGNED_IN");
    });

    const checkExpiry = () => {
      if (isSessionExpired()) {
        // Screen accounts don't write SESSION_STARTED_KEY, so they are unaffected.
        clearSessionStart();
        void supabase?.auth.signOut();
      }
    };

    const interval = window.setInterval(checkExpiry, 60_000);
    window.addEventListener("focus", checkExpiry);

    return () => {
      active = false;
      window.clearInterval(interval);
      window.removeEventListener("focus", checkExpiry);
      listener.subscription.unsubscribe();
    };
  }, [loadProfile]);

  const value = useMemo(
    () => ({ user, profile, loading, refreshProfile }),
    [user, profile, loading, refreshProfile],
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth() {
  const context = useContext(AuthContext);
  if (!context) throw new Error("useAuth must be used inside AuthProvider");
  return context;
}
