import { supabase } from './supabase';
import { currentStoreId } from './store';
import type { Period } from './period';
import type { Sale } from './types';

/** One row of the summary backup: a store · day · cashier · payment method. */
export interface BackupDay {
  day: string; // YYYY-MM-DD (Philippine time)
  cashier_key: string;
  cashier_name: string | null;
  cashier_role: string | null;
  payment_method: string;
  transactions: number;
  items: number;
  subtotal: number;
  discount: number;
  revenue: number;
  cost: number;
}

/** Product totals for one store · month · cashier. */
export interface BackupProduct {
  month: string; // YYYY-MM-01
  cashier_key: string;
  product_name: string;
  qty: number;
  revenue: number;
  cost: number;
}

export interface BackupStatus {
  first_day: string | null;
  last_day: string | null;
  days: number;
  transactions: number;
  updated_at: string | null;
}

const PAGE = 1000;
const pad = (n: number) => String(n).padStart(2, '0');
export const ymd = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
export const monthKey = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-01`;
/** "2027-03-05" → local Date at midnight */
export const parseDay = (s: string) => {
  const [y, m, d] = s.split('-').map(Number);
  return new Date(y, m - 1, d);
};
/** Same key the Sales page uses to tell cashiers apart. */
export const saleCashierKey = (s: Sale) => s.cashier_id ?? `name:${s.cashier_name || s.cashier?.full_name || 'Unknown'}`;

const num = (v: unknown) => Number(v) || 0;
const toDay = (r: Record<string, unknown>): BackupDay => ({
  day: String(r.day),
  cashier_key: String(r.cashier_key),
  cashier_name: (r.cashier_name as string) ?? null,
  cashier_role: (r.cashier_role as string) ?? null,
  payment_method: String(r.payment_method),
  transactions: num(r.transactions),
  items: num(r.items),
  subtotal: num(r.subtotal),
  discount: num(r.discount),
  revenue: num(r.revenue),
  cost: num(r.cost),
});
const toProduct = (r: Record<string, unknown>): BackupProduct => ({
  month: String(r.month),
  cashier_key: String(r.cashier_key),
  product_name: String(r.product_name),
  qty: num(r.qty),
  revenue: num(r.revenue),
  cost: num(r.cost),
});

async function fetchAll<T>(table: string, build: (q: any) => any, map: (r: Record<string, unknown>) => T): Promise<T[]> {
  const out: T[] = [];
  for (let from = 0; ; from += PAGE) {
    const { data, error } = await build(supabase.from(table).select('*').eq('store_id', currentStoreId())).range(from, from + PAGE - 1);
    if (error) throw error;
    out.push(...((data as Record<string, unknown>[]) ?? []).map(map));
    if (!data || data.length < PAGE) break;
  }
  return out;
}

/** Backup rows that overlap a period. Returns empty lists if the backup isn't set up yet. */
export async function fetchBackup(period: Period): Promise<{ days: BackupDay[]; products: BackupProduct[] }> {
  try {
    const startDay = ymd(period.start);
    const endDay = ymd(period.end);
    const firstMonth = monthKey(period.start);
    const [days, products] = await Promise.all([
      fetchAll('sales_summary_daily', (q) => q.gte('day', startDay).lt('day', endDay).order('day'), toDay),
      fetchAll('sales_summary_products', (q) => q.gte('month', firstMonth).lt('month', endDay).order('month'), toProduct),
    ]);
    return { days, products };
  } catch {
    return { days: [], products: [] };
  }
}

export async function fetchBackupStatus(): Promise<BackupStatus | null> {
  const { data, error } = await supabase.rpc('sales_summary_status', { p_store: currentStoreId() });
  if (error || !data) return null;
  return data as BackupStatus;
}

/** What the Sales page shows, combining detailed receipts with the backup where receipts are gone. */
export interface Combined {
  /** detailed sales counted in totals (days that still have all their receipts) */
  sales: Sale[];
  /** backup rows for days whose receipts were cleaned up */
  days: BackupDay[];
  /** product totals from the backup, for months that have cleaned-up days (month/year view only) */
  products: BackupProduct[];
  productMonths: Set<string>;
  /** days in this period that come from the backup */
  cleanedDays: string[];
}

/**
 * A day uses the backup when the backup counts more sales than there are receipts left,
 * i.e. some or all of that day's receipts were cleaned up.
 */
export function combine(allSales: Sale[], backup: { days: BackupDay[]; products: BackupProduct[] }, period: Period, who: string): Combined {
  const receipts = new Map<string, number>();
  allSales.forEach((s) => {
    const k = ymd(new Date(s.created_at));
    receipts.set(k, (receipts.get(k) ?? 0) + 1);
  });
  const backed = new Map<string, number>();
  backup.days.forEach((d) => backed.set(d.day, (backed.get(d.day) ?? 0) + d.transactions));

  // today's receipts are never cleaned up; skipping it avoids a false alarm when a sale lands mid-load
  const today = ymd(new Date());
  const cleaned = new Set<string>();
  backed.forEach((n, day) => {
    if (day < today && n > (receipts.get(day) ?? 0)) cleaned.add(day);
  });

  const mine = (key: string) => who === 'all' || key === who;
  const sales = allSales.filter((s) => !cleaned.has(ymd(new Date(s.created_at))) && mine(saleCashierKey(s)));
  const days = backup.days.filter((d) => cleaned.has(d.day) && mine(d.cashier_key));

  const productMonths = new Set<string>();
  let products: BackupProduct[] = [];
  if (period.type === 'month' || period.type === 'year') {
    cleaned.forEach((d) => productMonths.add(d.slice(0, 8) + '01'));
    products = backup.products.filter((p) => productMonths.has(p.month) && mine(p.cashier_key));
  }

  return { sales, days, products, productMonths, cleanedDays: [...cleaned].sort() };
}

/** "Mar 3 – Jun 30, 2027" style label for a list of days. */
export function daysLabel(days: string[]): string {
  if (!days.length) return '';
  const f = (s: string, withYear: boolean) =>
    parseDay(s).toLocaleDateString(undefined, withYear ? { month: 'short', day: 'numeric', year: 'numeric' } : { month: 'short', day: 'numeric' });
  if (days.length === 1) return f(days[0], true);
  return `${f(days[0], false)} – ${f(days[days.length - 1], true)}`;
}

/** Every backup row for the current store (for the full backup download). */
export async function fetchWholeBackup(): Promise<{ days: BackupDay[]; products: BackupProduct[] }> {
  const [days, products] = await Promise.all([
    fetchAll('sales_summary_daily', (q) => q.order('day'), toDay),
    fetchAll('sales_summary_products', (q) => q.order('month'), toProduct),
  ]);
  return { days, products };
}
