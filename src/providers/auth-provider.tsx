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
  const raw = window.localStorage.getItem(SESSION_STARTED_KEY);
  const parsed = raw ? Number(raw) : NaN;
  return Number.isFinite(parsed) && parsed > 0 ? parsed : null;
}

function writeSessionStart(timestamp = Date.now()) {
  if (typeof window === "undefined") return;
  window.localStorage.setItem(SESSION_STARTED_KEY, String(timestamp));
}

function clearSessionStart() {
  if (typeof window === "undefined") return;
  window.localStorage.removeItem(SESSION_STARTED_KEY);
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

    async function enforceTenHourExpiry(currentUser: User | null): Promise<boolean> {
      if (!currentUser) {
        clearSessionStart();
        return false;
      }
      if (!readSessionStart()) {
        writeSessionStart();
        return false;
      }
      if (isSessionExpired()) {
        clearSessionStart();
        await supabase?.auth.signOut();
        if (active) {
          setUser(null);
          setProfile(null);
          setLoading(false);
        }
        return true;
      }
      return false;
    }

    supabase.auth.getSession().then(async ({ data }) => {
      if (!active) return;
      const currentUser = data.session?.user ?? null;
      const expired = await enforceTenHourExpiry(currentUser);
      if (expired || !active) return;
      setUser(currentUser);
      if (currentUser) await loadProfile(currentUser.id);
      if (active) setLoading(false);
    });

    const { data: listener } = supabase.auth.onAuthStateChange(async (event, session) => {
      if (!active) return;
      if (event === "SIGNED_IN") {
        writeSessionStart();
      } else if (event === "SIGNED_OUT") {
        clearSessionStart();
      }

      const currentUser = session?.user ?? null;
      if (event !== "SIGNED_IN") {
        const expired = await enforceTenHourExpiry(currentUser);
        if (expired || !active) return;
      }

      setUser(currentUser);
      if (currentUser) await loadProfile(currentUser.id);
      else setProfile(null);
      if (active) setLoading(false);
    });

    const checkExpiry = () => {
      if (isSessionExpired()) {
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
