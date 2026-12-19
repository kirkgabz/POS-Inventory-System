import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import { supabase } from '../lib/supabase';
import { useAuth } from './AuthContext';
import { setCurrentStoreId } from '../lib/store';
import type { Store } from '../lib/types';

/**
 * The stores this person can open (owners: all; staff: the ones they are
 * assigned to) and the one they are working in right now.
 */
interface StoreState {
  stores: Store[];
  store: Store | null;
  storeId: string | null;
  loading: boolean;
  /** the store list could not be loaded (migration 016 not run yet?) */
  error: string | null;
  setStoreId: (id: string) => void;
  reload: () => Promise<void>;
}

const StoreContext = createContext<StoreState | null>(null);
const KEY = 'tb-store';

const remembered = () => {
  try {
    return localStorage.getItem(KEY);
  } catch {
    return null;
  }
};

export function StoreProvider({ children }: { children: ReactNode }) {
  const { profile } = useAuth();
  const uid = profile?.id;
  const [stores, setStores] = useState<Store[]>([]);
  const [picked, setPicked] = useState<string | null>(remembered);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const reload = useCallback(async () => {
    const { data, error: err } = await supabase.from('stores').select('*').order('created_at');
    if (err) setError(err.message);
    else {
      setError(null);
      setStores((data as Store[]) ?? []);
    }
    setLoading(false);
  }, []);

  useEffect(() => {
    if (!uid) return;
    reload();
    // added / renamed stores, and being assigned to (or removed from) a store
    const ch = supabase
      .channel(`stores-${uid}`)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'stores' }, () => reload())
      .on('postgres_changes', { event: '*', schema: 'public', table: 'store_members' }, () => reload())
      .subscribe();
    return () => {
      supabase.removeChannel(ch);
    };
  }, [uid, reload, profile?.role, profile?.is_active]);

  const store = stores.find((s) => s.id === picked) ?? stores[0] ?? null;
  const storeId = store?.id ?? null;
  // plain helpers (receipts, reports) read the current store from here
  setCurrentStoreId(storeId, store?.name);

  const setStoreId = useCallback((id: string) => {
    setPicked(id);
    try {
      localStorage.setItem(KEY, id);
    } catch {
      /* private mode */
    }
  }, []);

  const value = useMemo<StoreState>(
    () => ({ stores, store, storeId, loading, error, setStoreId, reload }),
    [stores, store, storeId, loading, error, setStoreId, reload],
  );
  return <StoreContext.Provider value={value}>{children}</StoreContext.Provider>;
}

export function useStore() {
  const ctx = useContext(StoreContext);
  if (!ctx) throw new Error('useStore must be used inside <StoreProvider>');
  return ctx;
}

/** The store being worked in. Only use below the "has a store" gate in App. */
export function useStoreId(): string {
  const { storeId } = useStore();
  if (!storeId) throw new Error('No store selected');
  return storeId;
}
