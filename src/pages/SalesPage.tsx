import { Fragment, useEffect, useMemo, useRef, useState } from 'react';
import { Archive, ChevronDown, ChevronLeft, ChevronRight, FileSpreadsheet, Info, Loader2, Printer, ReceiptText, UserRound } from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { supabase, errorMessage } from '../lib/supabase';
import { currentStoreId, currentStoreName } from '../lib/store';
import { confirmAction, failure, success } from '../lib/alerts';
import { fmtDate, fmtMoney, methodLabel, roleName, takenBy } from '../lib/format';
import { getPeriod, type PeriodType } from '../lib/period';
import { summarise } from '../lib/salesReport';
import { printReceipt } from '../lib/receipt';
import { fetchIngredientUsage, niceQty, type UsageRow } from '../lib/usage';
import { combine, daysLabel, fetchBackup, fetchBackupStatus, fetchWholeBackup, saleCashierKey, type BackupDay, type BackupProduct, type BackupStatus } from '../lib/salesBackup';
import type { Sale } from '../lib/types';

const PAGE = 1000;

async function fetchSales(start: Date, end: Date): Promise<Sale[]> {
  const all: Sale[] = [];
  for (let from = 0; ; from += PAGE) {
    const { data, error } = await supabase
      .from('sales')
      .select('*, cashier:profiles(full_name, role), sale_items(*)')
      .eq('store_id', currentStoreId())
      .gte('created_at', start.toISOString())
      .lt('created_at', end.toISOString())
      .order('created_at', { ascending: false })
      .range(from, from + PAGE - 1);
    if (error) throw error;
    all.push(...((data as Sale[]) ?? []));
    if (!data || data.length < PAGE) break;
  }
  return all;
}

export default function SalesPage() {
  const { isAdmin, profile } = useAuth();
  const [type, setType] = useState<PeriodType>('day');
  const [offset, setOffset] = useState(0);
  const [allSales, setSales] = useState<Sale[]>([]);
  const [who, setWho] = useState<string>('all');
  const [loading, setLoading] = useState(true);
  const [exporting, setExporting] = useState(false);
  const [open, setOpen] = useState<string | null>(null);
  const [usage, setUsage] = useState<UsageRow[]>([]);
  const [backup, setBackup] = useState<{ days: BackupDay[]; products: BackupProduct[] }>({ days: [], products: [] });
  const [status, setStatus] = useState<BackupStatus | null>(null);
  const [menu, setMenu] = useState(false);
  const menuRef = useRef<HTMLDivElement>(null);

  const period = useMemo(() => getPeriod(type, offset), [type, offset]);

  useEffect(() => {
    let alive = true;
    setLoading(true);
    Promise.all([fetchSales(period.start, period.end), fetchBackup(period)])
      .then(([d, b]) => {
        if (!alive) return;
        setSales(d);
        setBackup(b);
      })
      .catch((e) => {
        if (alive) failure('Could not load sales', errorMessage(e));
      })
      .finally(() => alive && setLoading(false));
    return () => {
      alive = false;
    };
  }, [period]);

  // summary backup status (owner label)
  useEffect(() => {
    if (!isAdmin) return;
    let alive = true;
    fetchBackupStatus().then((st) => alive && setStatus(st));
    return () => {
      alive = false;
    };
  }, [isAdmin, allSales]);

  useEffect(() => {
    if (!menu) return;
    const close = (e: MouseEvent) => {
      if (!menuRef.current?.contains(e.target as Node)) setMenu(false);
    };
    document.addEventListener('mousedown', close);
    return () => document.removeEventListener('mousedown', close);
  }, [menu]);

  // every receipt + the backup for days whose receipts were cleaned up
  const everyone = useMemo(() => combine(allSales, backup, period, 'all'), [allSales, backup, period]);
  const combined = useMemo(() => combine(allSales, backup, period, who), [allSales, backup, period, who]);

  // everyone who took an order in this period (owner filter)
  const takers = useMemo(() => {
    const m = new Map<string, { key: string; name: string; role: string | null | undefined; count: number }>();
    const add = (key: string, name: string, role: string | null | undefined, count: number) => {
      const g = m.get(key) ?? { key, name, role, count: 0 };
      g.count += count;
      m.set(key, g);
    };
    everyone.sales.forEach((x) => add(saleCashierKey(x), takenBy(x), x.cashier_role ?? x.cashier?.role, 1));
    everyone.days.forEach((d) => add(d.cashier_key, d.cashier_name || 'Unknown', d.cashier_role, d.transactions));
    return [...m.values()].sort((a, b) => a.name.localeCompare(b.name));
  }, [everyone]);
  const totalCount = takers.reduce((a, t) => a + t.count, 0);
  // receipts listed in the table (all that still exist)
  const sales = useMemo(() => (who === 'all' ? allSales : allSales.filter((x) => saleCashierKey(x) === who)), [allSales, who]);
  const whoLabel = who === 'all' ? '' : takers.find((t) => t.key === who)?.name ?? '';

  // food menu: ingredients used / wasted in this period (owner)
  useEffect(() => {
    if (!isAdmin) return;
    let alive = true;
    fetchIngredientUsage(period.start, period.end)
      .then((u) => alive && setUsage(u))
      .catch(() => alive && setUsage([]));
    return () => {
      alive = false;
    };
  }, [period, isAdmin]);

  const s = useMemo(() => summarise(combined.sales, period, combined), [combined, period]);
  const cleaned = everyone.cleanedDays;
  const maxBar = Math.max(1, ...s.breakdown.map((b) => b.revenue));

  const reprint = async (sale: Sale) => {
    const ok = await confirmAction({
      title: 'Reprint this receipt?',
      html: `<span class="mono">${sale.receipt_no}</span> · ${fmtMoney(sale.total)}<br/><small>It will be marked as a REPRINT.</small>`,
      confirmText: 'Print',
    });
    if (!ok) return;
    const opened = await printReceipt({
      receipt_no: sale.receipt_no,
      at: sale.created_at,
      cashier: takenBy(sale),
      lines: (sale.sale_items ?? []).map((i) => ({ name: i.name, quantity: i.quantity, unit_price: Number(i.unit_price) })),
      subtotal: Number(sale.subtotal),
      discount: Number(sale.discount),
      total: Number(sale.total),
      method: sale.payment_method,
      amount_paid: Number(sale.amount_paid),
      change: Number(sale.change_due),
      account: sale.payment_account,
      ref: sale.payment_ref,
      reprint: true,
    });
    if (!opened) failure('Pop-up blocked', 'Allow pop-ups for this site to print receipts.');
  };

  const exportExcel = async () => {
    const ok = await confirmAction({
      title: 'Download Excel report?',
      html: `<b>${period.label}</b>${whoLabel ? ` · ${whoLabel}` : ''}<br/>${s.transactions} transaction(s) · ${fmtMoney(s.revenue)}<br/><small class="muted">Includes summary, ${type === 'day' ? 'hourly' : type === 'year' ? 'monthly' : 'daily'} breakdown, every transaction and items sold.</small>`,
      confirmText: 'Download',
      icon: 'question',
    });
    if (!ok) return;
    setExporting(true);
    try {
      const { downloadSalesExcel } = await import('../lib/salesReport');
      const label = `${currentStoreName()} · ${period.label}${whoLabel ? ` · ${whoLabel}` : ''}`;
      await downloadSalesExcel(sales, { ...period, label }, profile?.full_name ?? 'Store owner', usage, combined);
      success('Report downloaded', 'Check your Downloads folder.');
    } catch (e) {
      failure('Could not create the file', errorMessage(e));
    } finally {
      setExporting(false);
    }
  };

  const exportBackup = async () => {
    setMenu(false);
    const ok = await confirmAction({
      title: 'Download the summary backup?',
      html: `<b>${currentStoreName()}</b> · all years<br/><small class="muted">Totals by year, month and day, per cashier and payment method, and products sold each month. Keep it on your computer or a USB as an offline copy.</small>`,
      confirmText: 'Download',
      icon: 'question',
    });
    if (!ok) return;
    setExporting(true);
    try {
      const [{ downloadSummaryBackup }, data] = await Promise.all([import('../lib/salesReport'), fetchWholeBackup()]);
      if (!data.days.length) {
        failure('Nothing to download yet', 'The summary backup has no sales for this store yet.');
        return;
      }
      await downloadSummaryBackup(currentStoreName(), profile?.full_name ?? 'Store owner', data);
      success('Backup downloaded', 'Check your Downloads folder.');
    } catch (e) {
      failure('Could not create the file', errorMessage(e));
    } finally {
      setExporting(false);
    }
  };

  const backupTitle = status
    ? status.days
      ? `Every sale is also saved in a small summary that stays even if old receipts are cleaned up. Covers ${daysLabel([status.first_day!, status.last_day!])} · ${status.days} day(s).`
      : 'Every sale is also saved in a small summary that stays even if old receipts are cleaned up.'
    : '';

  return (
    <div className="page">
      <header className="page-head">
        <div>
          <span className="eyebrow">{isAdmin ? 'All registers' : 'Your register'}</span>
          <h1 className="display">Sales</h1>
        </div>
        {isAdmin && (
          <div className="head-actions">
            {status && (
              <span className="backup-chip" title={backupTitle}>
                <i /> Summary backup · up to date
              </span>
            )}
            <div className="split-btn" ref={menuRef}>
              <button className="btn btn-primary" onClick={exportExcel} disabled={loading || exporting}>
                {exporting ? <Loader2 size={16} className="spin" /> : <FileSpreadsheet size={16} />}
                Download Excel
              </button>
              <button className="btn btn-primary split-caret" onClick={() => setMenu((v) => !v)} disabled={exporting} aria-label="More downloads" aria-expanded={menu}>
                <ChevronDown size={16} />
              </button>
              {menu && (
                <div className="split-menu reveal" role="menu">
                  <button role="menuitem" onClick={() => (setMenu(false), exportExcel())}>
                    <FileSpreadsheet size={16} />
                    <span>
                      <b>This period</b>
                      <small>{period.label} · Excel report</small>
                    </span>
                  </button>
                  <button role="menuitem" onClick={exportBackup}>
                    <Archive size={16} />
                    <span>
                      <b>Download summary backup</b>
                      <small>All years · totals by year, month and day</small>
                    </span>
                  </button>
                </div>
              )}
            </div>
          </div>
        )}
      </header>

      <div className="period-bar">
        <div className="tabs no-margin">
          {(['day', 'week', 'month', 'year'] as PeriodType[]).map((t) => (
            <button
              key={t}
              className={`tab ${type === t ? 'on' : ''}`}
              onClick={() => {
                setType(t);
                setOffset(0);
              }}
            >
              {{ day: 'Day', week: 'Week', month: 'Month', year: 'Year' }[t]}
            </button>
          ))}
        </div>
        <div className="period-nav">
          <button className="icon-btn" onClick={() => setOffset((o) => o - 1)} aria-label="Previous">
            <ChevronLeft size={18} />
          </button>
          <strong className="display period-label" key={period.label}>
            {period.label}
          </strong>
          <button className="icon-btn" onClick={() => setOffset((o) => Math.min(0, o + 1))} disabled={offset >= 0} aria-label="Next">
            <ChevronRight size={18} />
          </button>
          {offset !== 0 && (
            <button className="btn btn-ghost btn-xs" onClick={() => setOffset(0)}>
              {{ day: 'Today', week: 'This week', month: 'This month', year: 'This year' }[type]}
            </button>
          )}
        </div>
        {isAdmin && takers.length > 0 && (
          <label className="who-filter">
            <UserRound size={15} />
            <select className="input" value={who} onChange={(e) => setWho(e.target.value)} aria-label="Taken by">
              <option value="all">Everyone ({totalCount})</option>
              {takers.map((t) => (
                <option key={t.key} value={t.key}>
                  {t.name}
                  {roleName(t.role) ? ` · ${roleName(t.role)}` : ''} ({t.count})
                </option>
              ))}
            </select>
          </label>
        )}
      </div>

      {!loading && cleaned.length > 0 && (
        <div className="backup-note reveal">
          <Info size={18} />
          <p>
            <b>
              {cleaned.length === 1 ? daysLabel(cleaned) : `${cleaned.length} days (${daysLabel(cleaned)})`} come{cleaned.length === 1 ? 's' : ''} from the summary backup.
            </b>{' '}
            Their detailed receipts were cleaned up, so totals, profit, payment methods{type === 'month' || type === 'year' ? ' and best-sellers' : ''} are still correct — but single receipts from those days can't be opened or reprinted.
          </p>
        </div>
      )}

      <div className={`stats ${isAdmin ? '' : 'three'}`}>
        <div className="stat accent">
          <span className="eyebrow">Revenue</span>
          {loading ? <div className="skeleton sk-line" /> : <b className="display stat-value">{fmtMoney(s.revenue)}</b>}
        </div>
        <div className="stat">
          <span className="eyebrow">Transactions · items</span>
          {loading ? <div className="skeleton sk-line" /> : <b className="display stat-value">{s.transactions} <small className="muted">· {s.items}</small></b>}
        </div>
        <div className="stat">
          <span className="eyebrow">Average sale</span>
          {loading ? <div className="skeleton sk-line" /> : <b className="display stat-value">{fmtMoney(s.average)}</b>}
        </div>
        {isAdmin && (
          <div className="stat">
            <span className="eyebrow">Gross profit</span>
            {loading ? <div className="skeleton sk-line" /> : <b className="display stat-value">{fmtMoney(s.profit)}</b>}
          </div>
        )}
      </div>

      {!loading && s.breakdown.some((b) => b.count > 0) && (
        <section className="card">
          <header className="card-head">
            <div>
              <span className="eyebrow">{type === 'day' ? 'By hour' : type === 'year' ? 'By month' : 'By day'}</span>
              <h3 className="display">Breakdown</h3>
            </div>
          </header>
          {s.breakdown.some((b) => b.backup) && (
            <div className="bars-legend">
              <span>
                <i /> Detailed sales
              </span>
              <span>
                <i className="bk" /> From summary backup
              </span>
            </div>
          )}
          <div className={`bars bars-${type}`}>
            {s.breakdown.map((b, i) => (
              <div key={i} className={`bar ${b.backup ? 'bk' : ''}`} title={`${b.label}: ${fmtMoney(b.revenue)} · ${b.count} sale(s)${b.backup ? ' · from summary backup' : ''}`}>
                <i style={{ height: `${Math.max(2, (b.revenue / maxBar) * 100)}%`, animationDelay: `${i * 20}ms` }} />
                <span>{b.label}</span>
              </div>
            ))}
          </div>
        </section>
      )}

      {isAdmin && usage.length > 0 && (
        <section className="card reveal">
          <header className="card-head">
            <div>
              <span className="eyebrow">Food menu</span>
              <h3 className="display">Ingredients used</h3>
            </div>
            <div className="usage-totals">
              <span>
                Used <b>{fmtMoney(usage.reduce((a, u) => a + u.used * u.cost, 0))}</b>
              </span>
              <span className={usage.some((u) => u.wasted) ? 'neg' : 'muted'}>
                Wasted <b>{fmtMoney(usage.reduce((a, u) => a + u.wasted * u.cost, 0))}</b>
              </span>
            </div>
          </header>
          <div className="table-wrap flat">
            <table className="table">
              <thead>
                <tr>
                  <th>Ingredient</th>
                  <th className="num">Used</th>
                  <th className="num">Wasted</th>
                  <th className="num">Restocked</th>
                  <th className="num">In stock</th>
                </tr>
              </thead>
              <tbody>
                {usage.slice(0, 12).map((u) => (
                  <tr key={u.id}>
                    <td>
                      <strong>{u.name}</strong>
                      <div className="muted small">{fmtMoney(u.used * u.cost)} used</div>
                    </td>
                    <td className="num">{niceQty(u.used, u.unit)}</td>
                    <td className={`num ${u.wasted ? 'neg' : 'muted'}`}>{u.wasted ? niceQty(u.wasted, u.unit) : '—'}</td>
                    <td className="num muted">{u.restocked ? `+${niceQty(u.restocked, u.unit)}` : '—'}</td>
                    <td className={`num ${u.stock < 0 ? 'neg' : ''}`}>{niceQty(u.stock, u.unit)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {usage.length > 12 && <p className="muted small">+{usage.length - 12} more in the Excel download.</p>}
        </section>
      )}

      {loading ? (
        <div className="table-skeleton">
          {Array.from({ length: 5 }).map((_, i) => (
            <div key={i} className="skeleton" />
          ))}
        </div>
      ) : sales.length === 0 ? (
        <div className="empty">
          <ReceiptText size={36} strokeWidth={1.2} />
          <p>{cleaned.length ? 'The receipts for this period were cleaned up — the totals above come from the summary backup.' : 'No sales in this period.'}</p>
        </div>
      ) : (
        <div className="table-wrap">
          {cleaned.length > 0 && (
            <p className="backup-gap">
              Receipts for {daysLabel(cleaned)} were cleaned up — individual transactions for {cleaned.length === 1 ? 'that day' : 'those days'} aren't listed below.
            </p>
          )}
          <table className="table">
            <thead>
              <tr>
                <th>Receipt</th>
                <th>When</th>
                <th>Taken by</th>
                <th>Payment</th>
                <th className="num">Total</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {sales.map((sale) => (
                <Fragment key={sale.id}>
                  <tr className="clickable" onClick={() => setOpen(open === sale.id ? null : sale.id)}>
                    <td className="mono small">{sale.receipt_no}</td>
                    <td className="small">{fmtDate(sale.created_at)}</td>
                    <td>
                      <span className="taker">
                        {takenBy(sale)}
                        {(sale.cashier_role ?? sale.cashier?.role) === 'admin' && <span className="tag tag-owner">Store owner</span>}
                      </span>
                    </td>
                    <td>
                      <span className="tag">{methodLabel(sale.payment_method)}</span>
                    </td>
                    <td className="num">
                      <b>{fmtMoney(sale.total)}</b>
                    </td>
                    <td className="actions">
                      <ChevronDown size={16} className={`chev ${open === sale.id ? 'up' : ''}`} />
                    </td>
                  </tr>
                  {open === sale.id && (
                    <tr className="detail-row">
                      <td colSpan={6}>
                        <div className="receipt-lines reveal">
                          {sale.sale_items?.map((i) => (
                            <div key={i.id}>
                              <span>
                                {i.quantity} × {i.name} <span className="muted">@ {fmtMoney(i.unit_price)}</span>
                              </span>
                              <span>{fmtMoney(i.line_total)}</span>
                            </div>
                          ))}
                          {Number(sale.discount) > 0 && (
                            <div className="muted">
                              <span>Discount</span>
                              <span>−{fmtMoney(sale.discount)}</span>
                            </div>
                          )}
                          <div className="muted">
                            <span>{sale.payment_account ? `${sale.payment_account}${sale.payment_ref ? ` · Ref ${sale.payment_ref}` : ''}` : 'Paid / change'}</span>
                            <span>
                              {fmtMoney(sale.amount_paid)} / {fmtMoney(sale.change_due)}
                            </span>
                          </div>
                          <div className="muted">
                            <span>Taken by</span>
                            <span>
                              {takenBy(sale)}
                              {roleName(sale.cashier_role ?? sale.cashier?.role) ? ` · ${roleName(sale.cashier_role ?? sale.cashier?.role)}` : ''}
                            </span>
                          </div>
                          <div className="receipt-actions">
                            <button className="btn btn-ghost btn-xs" onClick={() => reprint(sale)}>
                              <Printer size={13} /> Reprint receipt
                            </button>
                          </div>
                        </div>
                      </td>
                    </tr>
                  )}
                </Fragment>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
