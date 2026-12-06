import { useEffect, useMemo, useState } from 'react';
import { Download, LoaderCircle } from 'lucide-react';
import { INDIAN_STATES, ModalShell } from './Invoices.jsx';
import { api, money } from './shared.js';

const round2 = (value) => Math.round((value + Number.EPSILON) * 100) / 100;
const pad = (n) => String(n).padStart(2, '0');
const isoDay = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
// Bill dates are stored as midnight UTC, so read them in UTC to keep the calendar day.
const billDay = (value) => new Date(value).toISOString().slice(0, 10);
const dmy = (day) => day.split('-').reverse().join('-');
const stateWithCode = (name) => { const match = INDIAN_STATES.find(([, label]) => label === name); return match ? `${match[0]}-${match[1]}` : name || ''; };

// Quick ranges. GST quarters run Apr–Jun, Jul–Sep, Oct–Dec, Jan–Mar.
const presets = () => {
  const now = new Date();
  const y = now.getFullYear();
  const m = now.getMonth();
  const q = Math.floor(m / 3) * 3;
  const fy = m >= 3 ? y : y - 1;
  return [
    ['This month', new Date(y, m, 1), new Date(y, m + 1, 0)],
    ['Last month', new Date(y, m - 1, 1), new Date(y, m, 0)],
    ['This quarter', new Date(y, q, 1), new Date(y, q + 3, 0)],
    ['This financial year', new Date(fy, 3, 1), new Date(fy + 1, 2, 31)],
  ].map(([label, from, to]) => ({ label, from: isoDay(from), to: isoDay(to) }));
};

const sumBy = (rows, key) => round2(rows.reduce((total, row) => total + (Number(row[key]) || 0), 0));

// Per-product totals, split by GST and non-GST bills.
const productSummary = (rows) => {
  const groups = new Map();
  rows.forEach((row) => {
    const key = `${row.sku || ''}|${row.name}`;
    const g = groups.get(key) || { name: row.name, sku: row.sku, hsn: row.hsn, qtyGst: 0, qtyPlain: 0, cost: 0, costMissing: false, salesGst: 0, salesPlain: 0, taxableValue: 0, tax: 0, profit: 0 };
    if (row.billType === 'gst') { g.qtyGst += row.quantity; g.salesGst += row.amount; } else { g.qtyPlain += row.quantity; g.salesPlain += row.amount; }
    if (row.totalCost == null) g.costMissing = true; else { g.cost += row.totalCost; g.profit += row.profit; }
    g.taxableValue += row.taxableValue; g.tax += row.tax;
    if (!g.hsn && row.hsn) g.hsn = row.hsn;
    groups.set(key, g);
  });
  return [...groups.values()].map((g) => ({ ...g, cost: round2(g.cost), salesGst: round2(g.salesGst), salesPlain: round2(g.salesPlain), taxableValue: round2(g.taxableValue), tax: round2(g.tax), profit: round2(g.profit) }))
    .sort((a, b) => (b.salesGst + b.salesPlain) - (a.salesGst + a.salesPlain));
};

export const summarize = (report) => {
  const rows = report?.rows || [];
  const gstRows = rows.filter((row) => row.billType === 'gst');
  const plainRows = rows.filter((row) => row.billType === 'plain');
  const known = rows.filter((row) => row.totalCost != null);
  return {
    bills: report?.invoices.length || 0,
    gstBills: report?.invoices.filter((i) => i.billType === 'gst').length || 0,
    plainBills: report?.invoices.filter((i) => i.billType === 'plain').length || 0,
    sales: sumBy(rows, 'amount'), salesGst: sumBy(gstRows, 'amount'), salesPlain: sumBy(plainRows, 'amount'),
    taxableValue: sumBy(gstRows, 'taxableValue'), cgst: sumBy(rows, 'cgst'), sgst: sumBy(rows, 'sgst'), igst: sumBy(rows, 'igst'), tax: sumBy(rows, 'tax'),
    cost: sumBy(known, 'totalCost'), profit: sumBy(known, 'profit'),
    missingCost: rows.length - known.length,
    products: productSummary(rows),
  };
};

// ---------- Excel ----------
const MONEY = '#,##0.00';
// GSTR-1 lists inter-state bills above this value to unregistered buyers one by one (B2CL).
const B2CL_LIMIT = 100000;
const styleHeader = (row) => {
  row.font = { bold: true, color: { argb: 'FFFFFFFF' } };
  row.alignment = { vertical: 'middle', wrapText: true };
  row.height = 30;
  row.eachCell((cell) => { cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF5D4DCC' } }; });
};
const styleTotal = (row) => {
  row.font = { bold: true };
  row.eachCell((cell) => { cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFF1EFFF' } }; cell.border = { top: { style: 'thin', color: { argb: 'FFB9B0F0' } } }; });
};
// Adds a table: columns = [{ header, key, width, money?, date? }], optional total row over money columns.
const addTable = (sheet, columns, data, { totals = true, startRow } = {}) => {
  const first = startRow || sheet.rowCount + 1;
  const header = sheet.getRow(first);
  columns.forEach((col, i) => { header.getCell(i + 1).value = col.header; const c = sheet.getColumn(i + 1); if (!c.width || c.width < col.width) c.width = col.width; });
  styleHeader(header);
  data.forEach((item, r) => {
    const row = sheet.getRow(first + 1 + r);
    columns.forEach((col, i) => {
      const cell = row.getCell(i + 1);
      const value = item[col.key];
      cell.value = col.date && value ? new Date(`${value}T00:00:00.000Z`) : value ?? '';
      if (col.money || col.number) cell.numFmt = col.money ? MONEY : '0';
      if (col.date) cell.numFmt = 'dd-mm-yyyy';
      if (col.percent) cell.numFmt = '0.0%';
    });
  });
  if (totals && data.length) {
    const row = sheet.getRow(first + 1 + data.length);
    row.getCell(1).value = 'Total';
    columns.forEach((col, i) => {
      if (!(col.money || col.sum) || col.noSum) return;
      const letter = sheet.getColumn(i + 1).letter;
      row.getCell(i + 1).value = { formula: `SUM(${letter}${first + 1}:${letter}${first + data.length})` };
      row.getCell(i + 1).numFmt = col.money ? MONEY : '0';
    });
    styleTotal(row);
  }
  sheet.views = [{ state: 'frozen', ySplit: first }];
  return first + data.length + (totals && data.length ? 2 : 1);
};

export const buildWorkbook = async (report, s) => {
  const { default: ExcelJS } = await import('exceljs');
  const wb = new ExcelJS.Workbook();
  wb.creator = report.seller.businessName || 'Billing';
  wb.created = new Date();
  const period = `${dmy(report.from)} to ${dmy(report.to)}`;
  const rows = report.rows.map((row) => ({ ...row, day: billDay(row.date), billLabel: row.billType === 'gst' ? 'GST' : 'Without GST', placeLabel: stateWithCode(row.placeOfSupply), costNote: { bill: '', sale: 'From sale', product: 'Current product cost', unknown: 'Cost not set' }[row.costSource] }));

  // 1. Summary
  const sum = wb.addWorksheet('Summary');
  sum.columns = [{ width: 34 }, { width: 20 }, { width: 20 }, { width: 20 }, { width: 20 }, { width: 20 }];
  sum.addRow([report.seller.businessName || 'Sales report']).font = { bold: true, size: 15 };
  sum.addRow([`GSTIN: ${report.seller.gstin || '—'}   ·   State: ${stateWithCode(report.seller.state) || '—'}`]);
  sum.addRow([`Sales report for ${period}`]).font = { italic: true, color: { argb: 'FF666666' } };
  sum.addRow([]);
  const line = (label, value, isMoney = true) => { const r = sum.addRow([label, value]); if (isMoney) r.getCell(2).numFmt = MONEY; return r; };
  styleHeader(sum.addRow(['Overview', 'Amount']));
  line('Bills (GST)', s.gstBills, false); line('Bills (without GST)', s.plainBills, false);
  line('Sales on GST bills (incl. GST)', s.salesGst); line('Sales on bills without GST', s.salesPlain);
  styleTotal(line('Total sales', s.sales));
  line('Buying cost', s.cost); line('GST collected (payable)', s.tax);
  styleTotal(line('Profit (sales before GST − buying cost)', s.profit));
  if (s.missingCost) sum.addRow([`Note: ${s.missingCost} line(s) have no buying cost and are left out of cost and profit.`]).font = { italic: true, color: { argb: 'FFB45309' } };
  sum.addRow([]);
  styleHeader(sum.addRow(['GST summary (for GSTR-3B 3.1(a))', 'Taxable value', 'IGST', 'CGST', 'SGST', 'Total GST']));
  const rateGroups = new Map();
  rows.filter((r) => r.billType === 'gst').forEach((r) => {
    const g = rateGroups.get(r.gstRate) || { taxableValue: 0, igst: 0, cgst: 0, sgst: 0, tax: 0 };
    ['taxableValue', 'igst', 'cgst', 'sgst', 'tax'].forEach((k) => { g[k] += r[k]; });
    rateGroups.set(r.gstRate, g);
  });
  [...rateGroups.entries()].sort((a, b) => a[0] - b[0]).forEach(([rate, g]) => {
    const r = sum.addRow([`GST @ ${rate}%`, round2(g.taxableValue), round2(g.igst), round2(g.cgst), round2(g.sgst), round2(g.tax)]);
    [2, 3, 4, 5, 6].forEach((c) => { r.getCell(c).numFmt = MONEY; });
  });
  const t = sum.addRow(['Total', s.taxableValue, s.igst, s.cgst, s.sgst, s.tax]);
  [2, 3, 4, 5, 6].forEach((c) => { t.getCell(c).numFmt = MONEY; });
  styleTotal(t);
  const np = sum.addRow(['Sales without GST (not taxed)', s.salesPlain]); np.getCell(2).numFmt = MONEY;

  // 2. Product-wise
  const prod = wb.addWorksheet('Product wise');
  addTable(prod, [
    { header: 'Product', key: 'name', width: 34 }, { header: 'SKU', key: 'sku', width: 14 }, { header: 'HSN', key: 'hsn', width: 10 },
    { header: 'Qty (GST bills)', key: 'qtyGst', width: 11, sum: true, number: true }, { header: 'Qty (without GST)', key: 'qtyPlain', width: 11, sum: true, number: true },
    { header: 'Buying cost', key: 'cost', width: 14, money: true },
    { header: 'Sales – GST bills (incl. GST)', key: 'salesGst', width: 16, money: true }, { header: 'Sales – without GST', key: 'salesPlain', width: 15, money: true },
    { header: 'Sales before GST', key: 'taxableValue', width: 15, money: true }, { header: 'GST collected', key: 'tax', width: 13, money: true },
    { header: 'Profit', key: 'profit', width: 14, money: true }, { header: 'Note', key: 'note', width: 26 },
  ], s.products.map((p) => ({ ...p, ...(p.costMissing && !p.cost ? { cost: null, profit: null } : {}), note: p.costMissing ? 'Some lines have no buying cost' : '' })));

  // 3. Every bill line
  const all = wb.addWorksheet('All sales');
  addTable(all, [
    { header: 'Date', key: 'day', width: 12, date: true }, { header: 'Bill no.', key: 'invoiceNumber', width: 18 }, { header: 'Bill type', key: 'billLabel', width: 12 },
    { header: 'Customer', key: 'customer', width: 22 }, { header: 'Customer GSTIN', key: 'customerGstin', width: 18 }, { header: 'Place of supply', key: 'placeLabel', width: 18 },
    { header: 'Product', key: 'name', width: 30 }, { header: 'HSN', key: 'hsn', width: 10 }, { header: 'Qty', key: 'quantity', width: 7, sum: true, number: true },
    { header: 'Buying cost / unit', key: 'buyPrice', width: 13, money: true, noSum: true }, { header: 'Buying cost', key: 'totalCost', width: 13, money: true },
    { header: 'Selling price / unit (before GST)', key: 'unitPrice', width: 14, money: true, noSum: true }, { header: 'Sale amount', key: 'amount', width: 13, money: true },
    { header: 'GST %', key: 'gstRate', width: 7 }, { header: 'Taxable value', key: 'taxableValue', width: 13, money: true },
    { header: 'CGST', key: 'cgst', width: 11, money: true }, { header: 'SGST', key: 'sgst', width: 11, money: true }, { header: 'IGST', key: 'igst', width: 11, money: true },
    { header: 'Total GST', key: 'tax', width: 12, money: true }, { header: 'Profit', key: 'profit', width: 12, money: true }, { header: 'Cost note', key: 'costNote', width: 20 },
  ], rows);

  // 4. GSTR-1 B2B: GST bills to buyers with a GSTIN, one row per bill and rate.
  const b2bMap = new Map();
  rows.filter((r) => r.billType === 'gst' && r.customerGstin).forEach((r) => {
    const key = `${r.invoiceNumber}|${r.gstRate}`;
    const g = b2bMap.get(key) || { customerGstin: r.customerGstin, customer: r.customer, invoiceNumber: r.invoiceNumber, day: r.day, placeLabel: r.placeLabel, reverseCharge: 'N', gstRate: r.gstRate, taxableValue: 0, igst: 0, cgst: 0, sgst: 0 };
    ['taxableValue', 'igst', 'cgst', 'sgst'].forEach((k) => { g[k] = round2(g[k] + r[k]); });
    b2bMap.set(key, g);
  });
  const invoiceValue = new Map(report.invoices.map((i) => [i.invoiceNumber, i.grandTotal]));
  const b2b = wb.addWorksheet('GSTR-1 B2B');
  addTable(b2b, [
    { header: 'GSTIN of recipient', key: 'customerGstin', width: 18 }, { header: 'Receiver name', key: 'customer', width: 24 }, { header: 'Invoice number', key: 'invoiceNumber', width: 18 },
    { header: 'Invoice date', key: 'day', width: 12, date: true }, { header: 'Invoice value', key: 'invoiceValue', width: 13, money: true, noSum: true }, { header: 'Place of supply', key: 'placeLabel', width: 20 },
    { header: 'Reverse charge', key: 'reverseCharge', width: 9 }, { header: 'Rate %', key: 'gstRate', width: 8 }, { header: 'Taxable value', key: 'taxableValue', width: 14, money: true },
    { header: 'IGST', key: 'igst', width: 12, money: true }, { header: 'CGST', key: 'cgst', width: 12, money: true }, { header: 'SGST', key: 'sgst', width: 12, money: true },
  ], [...b2bMap.values()].map((g) => ({ ...g, invoiceValue: invoiceValue.get(g.invoiceNumber) || 0 })));

  // 5. GSTR-1 B2C. Inter-state bills over Rs 1 lakh to buyers without a GSTIN go bill by bill (B2CL);
  // the rest are grouped by place of supply and rate (B2CS).
  const isB2cl = (r) => r.interState && (invoiceValue.get(r.invoiceNumber) || 0) > B2CL_LIMIT;
  const b2clMap = new Map();
  rows.filter((r) => r.billType === 'gst' && !r.customerGstin && isB2cl(r)).forEach((r) => {
    const key = `${r.invoiceNumber}|${r.gstRate}`;
    const g = b2clMap.get(key) || { invoiceNumber: r.invoiceNumber, day: r.day, invoiceValue: invoiceValue.get(r.invoiceNumber) || 0, placeLabel: r.placeLabel, gstRate: r.gstRate, taxableValue: 0, igst: 0 };
    ['taxableValue', 'igst'].forEach((k) => { g[k] = round2(g[k] + r[k]); });
    b2clMap.set(key, g);
  });
  if (b2clMap.size) {
    addTable(wb.addWorksheet('GSTR-1 B2CL'), [
      { header: 'Invoice number', key: 'invoiceNumber', width: 18 }, { header: 'Invoice date', key: 'day', width: 12, date: true },
      { header: 'Invoice value', key: 'invoiceValue', width: 14, money: true, noSum: true }, { header: 'Place of supply', key: 'placeLabel', width: 22 },
      { header: 'Rate %', key: 'gstRate', width: 8 }, { header: 'Taxable value', key: 'taxableValue', width: 14, money: true }, { header: 'IGST', key: 'igst', width: 12, money: true },
    ], [...b2clMap.values()]);
  }
  const b2cMap = new Map();
  rows.filter((r) => r.billType === 'gst' && !r.customerGstin && !isB2cl(r)).forEach((r) => {
    const key = `${r.placeLabel}|${r.gstRate}`;
    const g = b2cMap.get(key) || { type: 'OE', placeLabel: r.placeLabel, gstRate: r.gstRate, supply: r.interState ? 'Inter-state' : 'Intra-state', taxableValue: 0, igst: 0, cgst: 0, sgst: 0 };
    ['taxableValue', 'igst', 'cgst', 'sgst'].forEach((k) => { g[k] = round2(g[k] + r[k]); });
    b2cMap.set(key, g);
  });
  const b2c = wb.addWorksheet('GSTR-1 B2C');
  addTable(b2c, [
    { header: 'Type', key: 'type', width: 7 }, { header: 'Place of supply', key: 'placeLabel', width: 22 }, { header: 'Supply', key: 'supply', width: 12 },
    { header: 'Rate %', key: 'gstRate', width: 8 }, { header: 'Taxable value', key: 'taxableValue', width: 14, money: true },
    { header: 'IGST', key: 'igst', width: 12, money: true }, { header: 'CGST', key: 'cgst', width: 12, money: true }, { header: 'SGST', key: 'sgst', width: 12, money: true },
  ], [...b2cMap.values()].sort((a, b) => a.placeLabel.localeCompare(b.placeLabel) || a.gstRate - b.gstRate));

  // 6. HSN summary (GSTR-1 table 12), GST bills only.
  const hsnMap = new Map();
  rows.filter((r) => r.billType === 'gst').forEach((r) => {
    const key = `${r.hsn || '—'}|${r.gstRate}`;
    const g = hsnMap.get(key) || { hsn: r.hsn || '', description: r.name, uqc: 'NOS-NUMBERS', quantity: 0, amount: 0, gstRate: r.gstRate, taxableValue: 0, igst: 0, cgst: 0, sgst: 0 };
    g.quantity += r.quantity;
    ['amount', 'taxableValue', 'igst', 'cgst', 'sgst'].forEach((k) => { g[k] = round2(g[k] + r[k]); });
    hsnMap.set(key, g);
  });
  const hsn = wb.addWorksheet('HSN summary');
  addTable(hsn, [
    { header: 'HSN', key: 'hsn', width: 10 }, { header: 'Description', key: 'description', width: 30 }, { header: 'UQC', key: 'uqc', width: 13 },
    { header: 'Total quantity', key: 'quantity', width: 10, sum: true, number: true }, { header: 'Total value', key: 'amount', width: 14, money: true }, { header: 'Rate %', key: 'gstRate', width: 8 },
    { header: 'Taxable value', key: 'taxableValue', width: 14, money: true }, { header: 'IGST', key: 'igst', width: 12, money: true }, { header: 'CGST', key: 'cgst', width: 12, money: true }, { header: 'SGST', key: 'sgst', width: 12, money: true },
  ], [...hsnMap.values()].sort((a, b) => a.hsn.localeCompare(b.hsn)));
  if ([...hsnMap.values()].some((g) => !g.hsn)) hsn.addRow(['Some items have no HSN code. Add HSN to those products in Inventory before filing.']).font = { italic: true, color: { argb: 'FFB45309' } };

  return wb;
};

const download = async (report, s) => {
  const wb = await buildWorkbook(report, s);
  const buffer = await wb.xlsx.writeBuffer();
  const url = URL.createObjectURL(new Blob([buffer], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }));
  const link = document.createElement('a');
  link.href = url;
  link.download = `Sales report ${dmy(report.from)} to ${dmy(report.to)}.xlsx`;
  document.body.appendChild(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
};

export function SalesReport({ close }) {
  const ranges = useMemo(presets, []);
  const [from, setFrom] = useState(ranges[0].from);
  const [to, setTo] = useState(ranges[0].to);
  const [report, setReport] = useState(null);
  const [loading, setLoading] = useState(false);
  const [exporting, setExporting] = useState(false);
  const [error, setError] = useState('');
  useEffect(() => {
    if (!from || !to) return undefined;
    if (to < from) { setError('The To date must be on or after the From date.'); setReport(null); return undefined; }
    let active = true;
    setLoading(true); setError('');
    api(`/reports/sales?from=${from}&to=${to}`)
      .then((data) => { if (active) setReport(data); })
      .catch((err) => { if (active) { setError(err.message); setReport(null); } })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [from, to]);
  const s = useMemo(() => summarize(report), [report]);
  const exportExcel = async () => {
    setExporting(true); setError('');
    try { await download(report, s); } catch (err) { setError(`Could not make the Excel file: ${err.message}`); }
    finally { setExporting(false); }
  };
  const activePreset = ranges.find((r) => r.from === from && r.to === to)?.label;
  return <ModalShell wide eyebrow="REPORTS" title="Sales report" description="All bills between two dates — GST and without GST — with buying cost, profit and GST return summaries." error={error} close={close}>
    <div className="sr-controls">
      <label className="field"><span>From</span><input type="date" value={from} max={to || undefined} onChange={(e) => setFrom(e.target.value)} /></label>
      <label className="field"><span>To</span><input type="date" value={to} min={from || undefined} onChange={(e) => setTo(e.target.value)} /></label>
      <div className="sr-presets">{ranges.map((r) => <button key={r.label} type="button" className={`sr-chip${activePreset === r.label ? ' active' : ''}`} onClick={() => { setFrom(r.from); setTo(r.to); }}>{r.label}</button>)}</div>
    </div>

    {loading && !report ? <div className="loading-state"><LoaderCircle size={19} className="spinning" /> Loading bills…</div> : report && <>
      <div className="sr-stats">
        <div><small>Bills</small><strong>{s.bills}</strong><span>{s.gstBills} GST · {s.plainBills} without GST</span></div>
        <div><small>Total sales</small><strong>{money(s.sales)}</strong><span>{money(s.salesGst)} GST · {money(s.salesPlain)} non-GST</span></div>
        <div><small>Buying cost</small><strong>{money(s.cost)}</strong><span>For items sold</span></div>
        <div><small>GST collected</small><strong>{money(s.tax)}</strong><span>CGST {money(s.cgst)} · SGST {money(s.sgst)} · IGST {money(s.igst)}</span></div>
        <div className="sr-profit"><small>Profit</small><strong>{money(s.profit)}</strong><span>Sales before GST − cost</span></div>
      </div>
      {s.missingCost > 0 && <div className="bill-warning">{s.missingCost} item line(s) have no buying cost (typed custom items), so they are left out of cost and profit.</div>}
      {s.products.length ? <div className="table-scroll sr-table"><table className="billing-table"><thead><tr><th>PRODUCT</th><th className="num">QTY</th><th className="num">BUYING COST</th><th className="num">GST BILLS</th><th className="num">WITHOUT GST</th><th className="num">GST</th><th className="num">PROFIT</th></tr></thead>
        <tbody>{s.products.map((p) => <tr key={`${p.sku}|${p.name}`}>
          <td><span className="cell-stack"><b>{p.name}</b><small>{[p.sku && `SKU ${p.sku}`, p.hsn && `HSN ${p.hsn}`].filter(Boolean).join(' · ') || 'Custom item'}</small></span></td>
          <td className="num">{p.qtyGst + p.qtyPlain}</td>
          <td className="num">{p.costMissing && !p.cost ? '—' : money(p.cost)}</td>
          <td className="num">{money(p.salesGst)}</td>
          <td className="num">{money(p.salesPlain)}</td>
          <td className="num">{money(p.tax)}</td>
          <td className={`num strong-cell ${p.profit < 0 ? 'negative-text' : 'profit-text'}`}>{p.costMissing && !p.cost ? '—' : money(p.profit)}</td>
        </tr>)}</tbody></table></div>
        : <div className="empty-state"><strong>No bills in these dates</strong><p>Pick another range, or make a bill first.</p></div>}
    </>}

    <div className="modal-footer bill-footer">
      <span className="bill-footer-hint">Excel has: Summary · Product wise · All sales · GSTR-1 B2B · GSTR-1 B2C · HSN summary</span>
      <div className="bill-footer-actions">
        <button type="button" className="button secondary" onClick={close}>Close</button>
        <button type="button" className="button primary" disabled={!report || !report.rows.length || loading || exporting} onClick={exportExcel}>{exporting ? <><LoaderCircle size={15} className="spinning" /> Preparing…</> : <><Download size={15} /> Download Excel</>}</button>
      </div>
    </div>
  </ModalShell>;
}
