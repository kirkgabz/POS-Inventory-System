import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import type { Session } from '@supabase/supabase-js';
import { openedRecoveryLink, supabase } from '../lib/supabase';
import type { Profile } from '../lib/types';
import { applyTheme } from '../lib/theme';

interface SignUpInput {
  fullName: string;
  email: string;
  password: string;
  role: 'staff' | 'admin';
  adminCode?: string;
  inviteCode?: string;
}

interface AuthState {
  session: Session | null;
  profile: Profile | null;
  loading: boolean;
  isAdmin: boolean;
  canManageProducts: boolean;
  signIn: (email: string, password: string) => Promise<void>;
  signUp: (input: SignUpInput) => Promise<{ needsConfirmation: boolean }>;
  signOut: () => Promise<void>;
  refreshProfile: () => Promise<void>;
  /** opened a password reset link: choose a new password before anything else */
  recovering: boolean;
  doneRecovering: () => void;
}

const AuthContext = createContext<AuthState | null>(null);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [session, setSession] = useState<Session | null>(null);
  const [profile, setProfile] = useState<Profile | null>(null);
  const [loading, setLoading] = useState(true);
  const [recovering, setRecovering] = useState(openedRecoveryLink);

  const loadProfile = useCallback(async (uid: string | undefined) => {
    if (!uid) return setProfile(null);
    const { data } = await supabase.from('profiles').select('*').eq('id', uid).maybeSingle();
    setProfile((data as Profile) ?? null);
  }, []);

  useEffect(() => {
    supabase.auth.getSession().then(async ({ data }) => {
      setSession(data.session);
      await loadProfile(data.session?.user.id);
      setLoading(false);
    });
    const { data: sub } = supabase.auth.onAuthStateChange((event, s) => {
      if (event === 'PASSWORD_RECOVERY') setRecovering(true);
      if (event === 'SIGNED_OUT') setRecovering(false);
      setSession(s);
      // defer to avoid calling supabase inside the auth callback lock
      setTimeout(() => loadProfile(s?.user.id), 0);
    });
    return () => sub.subscription.unsubscribe();
  }, [loadProfile]);

  // Follow my saved colour theme (also when changed on another device).
  // `undefined` = the theme column doesn't exist yet, so keep this device's choice.
  const themeId = profile?.theme;
  useEffect(() => {
    if (themeId !== undefined) applyTheme(themeId);
  }, [themeId]);

  // Live-update my own profile (e.g. the store owner grants access or deactivates me)
  const uid = session?.user.id;
  useEffect(() => {
    if (!uid) return;
    const ch = supabase
      .channel(`me-${uid}`)
      .on('postgres_changes', { event: 'UPDATE', schema: 'public', table: 'profiles', filter: `id=eq.${uid}` },
        (payload) => setProfile(payload.new as Profile))
      .subscribe();
    const onFocus = () => loadProfile(uid);
    window.addEventListener('focus', onFocus);
    return () => {
      supabase.removeChannel(ch);
      window.removeEventListener('focus', onFocus);
    };
  }, [uid, loadProfile]);

  const value = useMemo<AuthState>(() => {
    const active = !!profile?.is_active;
    return {
      session,
      profile,
      loading,
      isAdmin: active && profile?.role === 'admin',
      canManageProducts: active && (profile?.role === 'admin' || !!profile?.can_manage_products),
      async signIn(email, password) {
        const { error } = await supabase.auth.signInWithPassword({ email, password });
        if (error) throw error;
      },
      async signUp({ fullName, email, password, role, adminCode, inviteCode }) {
        const { data, error } = await supabase.auth.signUp({
          email,
          password,
          options: {
            emailRedirectTo: window.location.origin,
            data: {
              full_name: fullName,
              requested_role: role,
              admin_code: role === 'admin' ? adminCode : undefined,
              invite_code: role === 'staff' ? inviteCode : undefined,
            },
          },
        });
        if (error) throw error;
        return { needsConfirmation: !data.session };
      },
      async signOut() {
        await supabase.auth.signOut();
        setProfile(null);
      },
      refreshProfile: () => loadProfile(session?.user.id),
      recovering,
      doneRecovering: () => setRecovering(false),
    };
  }, [session, profile, loading, loadProfile, recovering]);

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used inside <AuthProvider>');
  return ctx;
}
