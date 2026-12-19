import type { UsageRow } from './usage';
import type { Sale } from './types';
import { buckets, type Period } from './period';
import { STORE_NAME, methodLabel, takenBy } from './format';
import { daysLabel, monthKey, parseDay, type BackupDay, type BackupProduct, type Combined } from './salesBackup';

export interface SalesSummary {
  revenue: number;
  transactions: number;
  items: number;
  discounts: number;
  average: number;
  cost: number;
  profit: number;
  byMethod: { method: string; count: number; total: number }[];
  byCashier: { name: string; count: number; total: number }[];
  byProduct: { name: string; qty: number; revenue: number; cost: number; profit: number }[];
  /** `backup`: part of this bucket comes from the summary backup */
  breakdown: { label: string; count: number; items: number; revenue: number; discount: number; profit: number; backup: boolean }[];
}

export interface BackupPart {
  days: BackupDay[];
  products: BackupProduct[];
  productMonths: Set<string>;
}

/**
 * Totals for a period. `sales` are the detailed receipts to count; `backup` adds days whose
 * receipts were cleaned up (from the sales summary backup).
 */
export function summarise(sales: Sale[], period: Period, backup?: BackupPart): SalesSummary {
  const n = (v: unknown) => Number(v) || 0;
  const days = backup?.days ?? [];
  const productMonths = backup?.productMonths ?? new Set<string>();

  const allItems = sales.flatMap((s) => s.sale_items ?? []);
  const revenue = sales.reduce((a, s) => a + n(s.total), 0) + days.reduce((a, d) => a + d.revenue, 0);
  const discounts = sales.reduce((a, s) => a + n(s.discount), 0) + days.reduce((a, d) => a + d.discount, 0);
  const items = allItems.reduce((a, i) => a + i.quantity, 0) + days.reduce((a, d) => a + d.items, 0);
  const cost = allItems.reduce((a, i) => a + n(i.unit_cost) * i.quantity, 0) + days.reduce((a, d) => a + d.cost, 0);
  const transactions = sales.length + days.reduce((a, d) => a + d.transactions, 0);

  const group = (keyOf: (s: Sale) => string, keyOfDay: (d: BackupDay) => string) => {
    const m = new Map<string, { count: number; total: number }>();
    const add = (k: string, count: number, total: number) => {
      const g = m.get(k) ?? { count: 0, total: 0 };
      g.count += count;
      g.total += total;
      m.set(k, g);
    };
    sales.forEach((s) => add(keyOf(s), 1, n(s.total)));
    days.forEach((d) => add(keyOfDay(d), d.transactions, d.revenue));
    return [...m.entries()].sort((a, b) => b[1].total - a[1].total);
  };

  // products: months with cleaned-up days come whole from the backup
  const prod = new Map<string, { qty: number; revenue: number; cost: number }>();
  const addProd = (name: string, qty: number, rev: number, c: number) => {
    const g = prod.get(name) ?? { qty: 0, revenue: 0, cost: 0 };
    g.qty += qty;
    g.revenue += rev;
    g.cost += c;
    prod.set(name, g);
  };
  sales.forEach((s) => {
    if (productMonths.has(monthKey(new Date(s.created_at)))) return;
    (s.sale_items ?? []).forEach((i) => addProd(i.name, i.quantity, n(i.line_total), n(i.unit_cost) * i.quantity));
  });
  (backup?.products ?? []).forEach((p) => addProd(p.product_name, p.qty, p.revenue, p.cost));

  const breakdown = buckets(period).map((b) => {
    const inB = sales.filter((s) => {
      const t = new Date(s.created_at);
      return t >= b.start && t < b.end;
    });
    // backup rows are whole days, so they can't be split into hours
    const bk =
      period.type === 'day'
        ? []
        : days.filter((d) => {
            const t = parseDay(d.day);
            return t >= b.start && t < b.end;
          });
    const its = inB.flatMap((s) => s.sale_items ?? []);
    const rev = inB.reduce((a, s) => a + n(s.total), 0) + bk.reduce((a, d) => a + d.revenue, 0);
    const c = its.reduce((a, i) => a + n(i.unit_cost) * i.quantity, 0) + bk.reduce((a, d) => a + d.cost, 0);
    return {
      label: b.label,
      count: inB.length + bk.reduce((a, d) => a + d.transactions, 0),
      items: its.reduce((a, i) => a + i.quantity, 0) + bk.reduce((a, d) => a + d.items, 0),
      revenue: rev,
      discount: inB.reduce((a, s) => a + n(s.discount), 0) + bk.reduce((a, d) => a + d.discount, 0),
      profit: rev - c,
      backup: bk.length > 0,
    };
  });

  return {
    revenue,
    transactions,
    items,
    discounts,
    average: transactions ? revenue / transactions : 0,
    cost,
    profit: revenue - cost,
    byMethod: group((s) => s.payment_method, (d) => d.payment_method).map(([method, g]) => ({ method, ...g })),
    byCashier: group((s) => takenBy(s), (d) => d.cashier_name || 'Unknown').map(([name, g]) => ({ name, ...g })),
    byProduct: [...prod.entries()]
      .map(([name, g]) => ({ name, ...g, profit: g.revenue - g.cost }))
      .sort((a, b) => b.revenue - a.revenue),
    breakdown,
  };
}

/* ------------------------------------------------------------------ */

const PESO = '"₱"#,##0.00';
const INK = 'FF1F1C18';
const PAPER = 'FFF5F1EA';
const ACCENT = 'FFC8623F';

/**
 * `sales`: every receipt to list in the Transactions sheet.
 * `combined`: what the totals are built from (receipts + summary backup for cleaned-up days).
 */
export async function downloadSalesExcel(sales: Sale[], period: Period, generatedBy: string, usage: UsageRow[] = [], combined?: Combined) {
  const ExcelJS = (await import('exceljs')).default;
  const s = combined ? summarise(combined.sales, period, combined) : summarise(sales, period);
  const cleaned = combined?.cleanedDays ?? [];
  const wb = new ExcelJS.Workbook();
  wb.creator = STORE_NAME;
  wb.created = new Date();

  type WS = ReturnType<typeof wb.addWorksheet>;

  const headerRow = (ws: WS, rowNo: number) => {
    const row = ws.getRow(rowNo);
    row.eachCell((c) => {
      c.font = { bold: true, color: { argb: 'FFFFFFFF' } };
      c.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: INK } };
      c.alignment = { vertical: 'middle' };
    });
    row.height = 20;
  };
  const totalRow = (ws: WS, rowNo: number) => {
    ws.getRow(rowNo).eachCell((c) => {
      c.font = { bold: true };
      c.border = { top: { style: 'thin', color: { argb: INK } } };
    });
  };
  const title = (ws: WS, text: string, span: number) => {
    ws.mergeCells(1, 1, 1, span);
    const c = ws.getCell(1, 1);
    c.value = text;
    c.font = { size: 16, bold: true, color: { argb: INK } };
    ws.mergeCells(2, 1, 2, span);
    const sub = ws.getCell(2, 1);
    sub.value = `${periodName(period)}: ${period.label}`;
    sub.font = { italic: true, color: { argb: 'FF8A8277' } };
  };

  /* ---- Summary ---- */
  const sum = wb.addWorksheet('Summary', { views: [{ showGridLines: false }] });
  sum.columns = [{ width: 28 }, { width: 20 }, { width: 18 }, { width: 6 }, { width: 24 }, { width: 14 }, { width: 18 }];
  title(sum, `${STORE_NAME} — Sales Report`, 7);
  sum.getCell('A3').value = `Generated ${new Date().toLocaleString()} by ${generatedBy}`;
  sum.getCell('A3').font = { size: 9, color: { argb: 'FF8A8277' } };
  if (cleaned.length) {
    sum.mergeCells(4, 1, 4, 7);
    const c = sum.getCell('A4');
    c.value = `${cleaned.length} day(s) (${daysLabel(cleaned)}) come from the sales summary backup — their receipts were cleaned up, so they are not listed in Transactions.`;
    c.font = { size: 9, italic: true, color: { argb: 'FFC98A1E' } };
  }

  const kpis: [string, number, boolean][] = [
    ['Total revenue', s.revenue, true],
    ['Transactions', s.transactions, false],
    ['Items sold', s.items, false],
    ['Average sale', s.average, true],
    ['Discounts given', s.discounts, true],
    ['Cost of goods sold', s.cost, true],
    ['Gross profit', s.profit, true],
  ];
  sum.getRow(5).values = ['Key figures', 'Value'];
  headerRow(sum, 5);
  kpis.forEach(([k, v, money], i) => {
    const r = sum.getRow(6 + i);
    r.values = [k, v];
    if (money) r.getCell(2).numFmt = PESO;
    if (k === 'Total revenue' || k === 'Gross profit') {
      r.getCell(1).font = { bold: true };
      r.getCell(2).font = { bold: true, color: { argb: ACCENT } };
    }
  });
  const marginRow = sum.getRow(6 + kpis.length);
  marginRow.values = ['Gross margin', s.revenue ? s.profit / s.revenue : 0];
  marginRow.getCell(2).numFmt = '0.0%';

  // payment methods (E..G)
  sum.getCell('E5').value = 'Payment method';
  sum.getCell('F5').value = 'Sales';
  sum.getCell('G5').value = 'Total';
  ['E5', 'F5', 'G5'].forEach((a) => {
    const c = sum.getCell(a);
    c.font = { bold: true, color: { argb: 'FFFFFFFF' } };
    c.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: INK } };
  });
  s.byMethod.forEach((m, i) => {
    sum.getCell(6 + i, 5).value = methodLabel(m.method);
    sum.getCell(6 + i, 6).value = m.count;
    sum.getCell(6 + i, 7).value = m.total;
    sum.getCell(6 + i, 7).numFmt = PESO;
  });

  // cashiers
  const cStart = Math.max(6 + s.byMethod.length + 2, 16);
  sum.getCell(cStart, 5).value = 'Cashier';
  sum.getCell(cStart, 6).value = 'Sales';
  sum.getCell(cStart, 7).value = 'Total';
  [5, 6, 7].forEach((col) => {
    const c = sum.getCell(cStart, col);
    c.font = { bold: true, color: { argb: 'FFFFFFFF' } };
    c.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: INK } };
  });
  s.byCashier.forEach((c, i) => {
    sum.getCell(cStart + 1 + i, 5).value = c.name;
    sum.getCell(cStart + 1 + i, 6).value = c.count;
    sum.getCell(cStart + 1 + i, 7).value = c.total;
    sum.getCell(cStart + 1 + i, 7).numFmt = PESO;
  });

  /* ---- Breakdown ---- */
  const bd = wb.addWorksheet(period.type === 'day' ? 'By hour' : period.type === 'year' ? 'By month' : 'By day', {
    views: [{ state: 'frozen', ySplit: 4 }],
  });
  bd.columns = [{ width: 16 }, { width: 14 }, { width: 12 }, { width: 16 }, { width: 14 }, { width: 16 }];
  title(bd, `${STORE_NAME} — ${period.type === 'day' ? 'Hourly' : period.type === 'year' ? 'Monthly' : 'Daily'} breakdown`, 6);
  bd.getRow(4).values = [period.type === 'day' ? 'Hour' : period.type === 'year' ? 'Month' : 'Day', 'Transactions', 'Items', 'Revenue', 'Discounts', 'Gross profit'];
  headerRow(bd, 4);
  s.breakdown.forEach((b, i) => {
    const r = bd.getRow(5 + i);
    r.values = [b.label, b.count, b.items, b.revenue, b.discount, b.profit];
    [4, 5, 6].forEach((c) => (r.getCell(c).numFmt = PESO));
    if (i % 2) r.eachCell((c) => (c.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: PAPER } }));
  });
  const bt = 5 + s.breakdown.length;
  bd.getRow(bt).values = ['Total', s.transactions, s.items, s.revenue, s.discounts, s.profit];
  [4, 5, 6].forEach((c) => (bd.getRow(bt).getCell(c).numFmt = PESO));
  totalRow(bd, bt);

  /* ---- Transactions ---- */
  const tx = wb.addWorksheet('Transactions', { views: [{ state: 'frozen', ySplit: 4 }] });
  tx.columns = [
    { width: 18 }, { width: 13 }, { width: 10 }, { width: 22 }, { width: 12 },
    { width: 8 }, { width: 14 }, { width: 12 }, { width: 14 }, { width: 14 }, { width: 12 },
    { width: 28 }, { width: 20 },
  ];
  title(tx, `${STORE_NAME} — Transactions`, 13);
  tx.getRow(4).values = ['Receipt', 'Date', 'Time', 'Cashier', 'Payment', 'Items', 'Subtotal', 'Discount', 'Total', 'Paid', 'Change', 'Account', 'Reference'];
  headerRow(tx, 4);
  [...sales]
    .sort((a, b) => a.created_at.localeCompare(b.created_at))
    .forEach((sale, i) => {
      const d = new Date(sale.created_at);
      const r = tx.getRow(5 + i);
      r.values = [
        sale.receipt_no,
        d.toLocaleDateString(),
        d.toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' }),
        takenBy(sale),
        methodLabel(sale.payment_method),
        (sale.sale_items ?? []).reduce((a, it) => a + it.quantity, 0),
        Number(sale.subtotal),
        Number(sale.discount),
        Number(sale.total),
        Number(sale.amount_paid),
        Number(sale.change_due),
        sale.payment_account ?? '',
        sale.payment_ref ?? '',
      ];
      [7, 8, 9, 10, 11].forEach((c) => (r.getCell(c).numFmt = PESO));
    });
  if (sales.length) {
    tx.autoFilter = { from: { row: 4, column: 1 }, to: { row: 4 + sales.length, column: 13 } };
    const tr = 5 + sales.length;
    const sumOf = (f: (x: Sale) => number) => sales.reduce((a, x) => a + f(x), 0);
    tx.getRow(tr).values = [
      'Total', '', '', '', '',
      sumOf((x) => (x.sale_items ?? []).reduce((a, it) => a + it.quantity, 0)),
      sumOf((x) => Number(x.subtotal) || 0),
      sumOf((x) => Number(x.discount) || 0),
      sumOf((x) => Number(x.total) || 0),
    ];
    [7, 8, 9].forEach((c) => (tx.getRow(tr).getCell(c).numFmt = PESO));
    totalRow(tx, tr);
  }

  /* ---- Items sold ---- */
  const it = wb.addWorksheet('Items sold', { views: [{ state: 'frozen', ySplit: 4 }] });
  it.columns = [{ width: 36 }, { width: 10 }, { width: 16 }, { width: 16 }, { width: 16 }, { width: 10 }];
  title(it, `${STORE_NAME} — Items sold`, 6);
  it.getRow(4).values = ['Product', 'Qty', 'Revenue', 'Cost', 'Gross profit', 'Margin'];
  headerRow(it, 4);
  s.byProduct.forEach((p, i) => {
    const r = it.getRow(5 + i);
    r.values = [p.name, p.qty, p.revenue, p.cost, p.profit, p.revenue ? p.profit / p.revenue : 0];
    [3, 4, 5].forEach((c) => (r.getCell(c).numFmt = PESO));
    r.getCell(6).numFmt = '0.0%';
  });
  if (s.byProduct.length) {
    const ir = 5 + s.byProduct.length;
    it.getRow(ir).values = ['Total', s.items, s.byProduct.reduce((a, p) => a + p.revenue, 0), s.cost, s.byProduct.reduce((a, p) => a + p.profit, 0)];
    [3, 4, 5].forEach((c) => (it.getRow(ir).getCell(c).numFmt = PESO));
    totalRow(it, ir);
  }

  /* ---- Ingredients (food menu) ---- */
  if (usage.length) {
    const ig = wb.addWorksheet('Ingredients', { views: [{ state: 'frozen', ySplit: 4 }] });
    ig.columns = [{ width: 30 }, { width: 8 }, { width: 12 }, { width: 16 }, { width: 12 }, { width: 16 }, { width: 12 }, { width: 12 }];
    title(ig, `${STORE_NAME} — Ingredients used`, 8);
    ig.getRow(4).values = ['Ingredient', 'Unit', 'Used', 'Used value', 'Wasted', 'Waste value', 'Restocked', 'In stock now'];
    headerRow(ig, 4);
    usage.forEach((u, i) => {
      const r = ig.getRow(5 + i);
      r.values = [u.name, u.unit, u.used, u.used * u.cost, u.wasted, u.wasted * u.cost, u.restocked, u.stock];
      [4, 6].forEach((c) => (r.getCell(c).numFmt = PESO));
    });
    const tr = 5 + usage.length;
    ig.getRow(tr).values = ['Total', '', '', usage.reduce((a, u) => a + u.used * u.cost, 0), '', usage.reduce((a, u) => a + u.wasted * u.cost, 0)];
    [4, 6].forEach((c) => (ig.getRow(tr).getCell(c).numFmt = PESO));
    totalRow(ig, tr);
  }

  const buf = await wb.xlsx.writeBuffer();
  const blob = new Blob([buf], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = `${STORE_NAME.replace(/\s+/g, '')}_Sales_${period.type}_${period.fileLabel}.xlsx`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 2000);
}

const periodName = (p: Period) => ({ day: 'Daily report', week: 'Weekly report', month: 'Monthly report', year: 'Yearly report' })[p.type];

/* ------------------------------------------------------------------ */
/* Full sales summary backup — every day and month on record for a store */

export async function downloadSummaryBackup(storeName: string, generatedBy: string, data: { days: BackupDay[]; products: BackupProduct[] }) {
  const ExcelJS = (await import('exceljs')).default;
  const wb = new ExcelJS.Workbook();
  wb.creator = STORE_NAME;
  wb.created = new Date();
  type WS = ReturnType<typeof wb.addWorksheet>;

  const head = (ws: WS, title: string, cols: { h: string; w: number; money?: boolean }[]) => {
    ws.columns = cols.map((c) => ({ width: c.w }));
    ws.mergeCells(1, 1, 1, cols.length);
    ws.getCell(1, 1).value = title;
    ws.getCell(1, 1).font = { size: 16, bold: true, color: { argb: INK } };
    ws.mergeCells(2, 1, 2, cols.length);
    ws.getCell(2, 1).value = `${storeName} · Sales summary backup · generated ${new Date().toLocaleString()} by ${generatedBy}`;
    ws.getCell(2, 1).font = { italic: true, size: 9, color: { argb: 'FF8A8277' } };
    const row = ws.getRow(4);
    row.values = cols.map((c) => c.h);
    row.eachCell((c) => {
      c.font = { bold: true, color: { argb: 'FFFFFFFF' } };
      c.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: INK } };
    });
    ws.views = [{ state: 'frozen', ySplit: 4 }];
    return (values: (string | number)[], i: number) => {
      const r = ws.getRow(5 + i);
      r.values = values;
      cols.forEach((c, ci) => c.money && (r.getCell(ci + 1).numFmt = PESO));
      if (i % 2) r.eachCell((c) => (c.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: PAPER } }));
    };
  };

  type Agg = { tx: number; items: number; sub: number; disc: number; rev: number; cost: number; cash: number; ewallet: number; bank: number };
  const blank = (): Agg => ({ tx: 0, items: 0, sub: 0, disc: 0, rev: 0, cost: 0, cash: 0, ewallet: 0, bank: 0 });
  const addTo = (m: Map<string, Agg>, k: string, d: BackupDay) => {
    const g = m.get(k) ?? blank();
    g.tx += d.transactions;
    g.items += d.items;
    g.sub += d.subtotal;
    g.disc += d.discount;
    g.rev += d.revenue;
    g.cost += d.cost;
    if (d.payment_method === 'cash') g.cash += d.revenue;
    else if (d.payment_method === 'ewallet' || d.payment_method === 'gcash') g.ewallet += d.revenue;
    else g.bank += d.revenue;
    m.set(k, g);
  };
  const byMonth = new Map<string, Agg>();
  const byDay = new Map<string, Agg>();
  data.days.forEach((d) => {
    addTo(byMonth, d.day.slice(0, 7), d);
    addTo(byDay, d.day, d);
  });
  const aggCols = [
    { h: 'Transactions', w: 13 }, { h: 'Items', w: 10 }, { h: 'Subtotal', w: 15, money: true }, { h: 'Discounts', w: 14, money: true },
    { h: 'Revenue', w: 15, money: true }, { h: 'Cost', w: 14, money: true }, { h: 'Gross profit', w: 15, money: true },
    { h: 'Cash', w: 14, money: true }, { h: 'E-wallet', w: 14, money: true }, { h: 'Bank / Card', w: 14, money: true },
  ];
  const aggValues = (g: Agg) => [g.tx, g.items, g.sub, g.disc, g.rev, g.cost, g.rev - g.cost, g.cash, g.ewallet, g.bank];

  // By year
  const byYear = new Map<string, Agg>();
  data.days.forEach((d) => addTo(byYear, d.day.slice(0, 4), d));
  const y = head(wb.addWorksheet('By year', { views: [{ showGridLines: false }] }), 'Sales by year', [{ h: 'Year', w: 10 }, ...aggCols]);
  [...byYear.entries()].forEach(([k, g], i) => y([k, ...aggValues(g)], i));

  const m = head(wb.addWorksheet('By month'), 'Sales by month', [{ h: 'Month', w: 16 }, ...aggCols]);
  [...byMonth.entries()].forEach(([k, g], i) =>
    m([parseDay(`${k}-01`).toLocaleDateString(undefined, { month: 'long', year: 'numeric' }), ...aggValues(g)], i),
  );

  const dd = head(wb.addWorksheet('By day'), 'Sales by day', [{ h: 'Date', w: 14 }, ...aggCols]);
  [...byDay.entries()].forEach(([k, g], i) => dd([k, ...aggValues(g)], i));

  const cd = head(wb.addWorksheet('By day · cashier'), 'Sales by day, cashier and payment', [
    { h: 'Date', w: 13 }, { h: 'Cashier', w: 24 }, { h: 'Role', w: 12 }, { h: 'Payment', w: 12 },
    { h: 'Transactions', w: 13 }, { h: 'Items', w: 10 }, { h: 'Subtotal', w: 15, money: true }, { h: 'Discounts', w: 14, money: true },
    { h: 'Revenue', w: 15, money: true }, { h: 'Cost', w: 14, money: true }, { h: 'Gross profit', w: 15, money: true },
  ]);
  data.days.forEach((d, i) =>
    cd([d.day, d.cashier_name || 'Unknown', d.cashier_role === 'admin' ? 'Store owner' : d.cashier_role === 'staff' ? 'Staff' : '', methodLabel(d.payment_method),
      d.transactions, d.items, d.subtotal, d.discount, d.revenue, d.cost, d.revenue - d.cost], i),
  );

  // products per month (all cashiers together)
  const pm = new Map<string, { month: string; name: string; qty: number; rev: number; cost: number }>();
  data.products.forEach((p) => {
    const k = `${p.month}|${p.product_name}`;
    const g = pm.get(k) ?? { month: p.month, name: p.product_name, qty: 0, rev: 0, cost: 0 };
    g.qty += p.qty;
    g.rev += p.revenue;
    g.cost += p.cost;
    pm.set(k, g);
  });
  const pr = head(wb.addWorksheet('Products by month'), 'Products sold by month', [
    { h: 'Month', w: 16 }, { h: 'Product', w: 34 }, { h: 'Qty', w: 10 }, { h: 'Revenue', w: 15, money: true }, { h: 'Cost', w: 14, money: true }, { h: 'Gross profit', w: 15, money: true },
  ]);
  [...pm.values()]
    .sort((a, b) => a.month.localeCompare(b.month) || b.rev - a.rev)
    .forEach((g, i) =>
      pr([parseDay(g.month).toLocaleDateString(undefined, { month: 'long', year: 'numeric' }), g.name, g.qty, g.rev, g.cost, g.rev - g.cost], i),
    );

  const buf = await wb.xlsx.writeBuffer();
  const blob = new Blob([buf], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = `${storeName.replace(/\s+/g, '')}_SalesSummaryBackup_${new Date().toISOString().slice(0, 10)}.xlsx`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 2000);
}
