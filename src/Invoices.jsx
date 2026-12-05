import { useEffect, useMemo, useState } from 'react';
import {
  ArrowRight, Building2, Check, ClipboardList, FileText, IndianRupee, LoaderCircle, Minus, Pencil, Plus,
  Printer, Receipt, Search, Settings2, Trash2, UserPlus, Users, X,
} from 'lucide-react';
import logoUrl from './assets/logobr.png';
import signatureUrl from './assets/signature.png';
import { dateLabel, money } from './shared.js';
import './invoice.css';

export const INDIAN_STATES = [
  ['01', 'Jammu and Kashmir'], ['02', 'Himachal Pradesh'], ['03', 'Punjab'], ['04', 'Chandigarh'], ['05', 'Uttarakhand'],
  ['06', 'Haryana'], ['07', 'Delhi'], ['08', 'Rajasthan'], ['09', 'Uttar Pradesh'], ['10', 'Bihar'], ['11', 'Sikkim'],
  ['12', 'Arunachal Pradesh'], ['13', 'Nagaland'], ['14', 'Manipur'], ['15', 'Mizoram'], ['16', 'Tripura'], ['17', 'Meghalaya'],
  ['18', 'Assam'], ['19', 'West Bengal'], ['20', 'Jharkhand'], ['21', 'Odisha'], ['22', 'Chhattisgarh'], ['23', 'Madhya Pradesh'],
  ['24', 'Gujarat'], ['26', 'Dadra and Nagar Haveli and Daman and Diu'], ['27', 'Maharashtra'], ['29', 'Karnataka'], ['30', 'Goa'],
  ['31', 'Lakshadweep'], ['32', 'Kerala'], ['33', 'Tamil Nadu'], ['34', 'Puducherry'], ['35', 'Andaman and Nicobar Islands'],
  ['36', 'Telangana'], ['37', 'Andhra Pradesh'], ['38', 'Ladakh'],
];
const stateLabel = (name) => { const match = INDIAN_STATES.find(([, label]) => label === name); return match ? `${match[1]} (${match[0]})` : name || '—'; };
const stateFromGstin = (gstin) => INDIAN_STATES.find(([code]) => code === String(gstin || '').slice(0, 2))?.[1] || '';
const GSTIN_PATTERN = /^[0-9]{2}[A-Z0-9]{13}$/;
// Returns a friendly problem description, or '' when the GSTIN is empty or looks valid.
const gstinProblem = (gstin) => {
  const value = String(gstin || '').trim().toUpperCase();
  if (!value) return '';
  if (value.length < 15) return `${15 - value.length} more character${value.length === 14 ? '' : 's'} needed.`;
  if (!GSTIN_PATTERN.test(value)) return 'GSTIN starts with a 2-digit state code followed by 13 letters or digits.';
  if (!stateFromGstin(value)) return 'The first two digits are not a known state code.';
  return '';
};

const ONES = ['', 'One', 'Two', 'Three', 'Four', 'Five', 'Six', 'Seven', 'Eight', 'Nine', 'Ten', 'Eleven', 'Twelve', 'Thirteen', 'Fourteen', 'Fifteen', 'Sixteen', 'Seventeen', 'Eighteen', 'Nineteen'];
const TENS = ['', '', 'Twenty', 'Thirty', 'Forty', 'Fifty', 'Sixty', 'Seventy', 'Eighty', 'Ninety'];
const belowHundred = (n) => n < 20 ? ONES[n] : `${TENS[Math.floor(n / 10)]}${n % 10 ? ` ${ONES[n % 10]}` : ''}`;
const belowThousand = (n) => `${n >= 100 ? `${ONES[Math.floor(n / 100)]} Hundred${n % 100 ? ' ' : ''}` : ''}${belowHundred(n % 100)}`;
// Indian numbering: crore, lakh, thousand.
export const amountInWords = (amount) => {
  let n = Math.round(Number(amount) || 0);
  if (n === 0) return 'Rupees Zero Only';
  const parts = [];
  [[10_000_000, 'Crore'], [100_000, 'Lakh'], [1000, 'Thousand']].forEach(([size, label]) => {
    if (n >= size) { parts.push(`${belowThousand(Math.floor(n / size))} ${label}`); n %= size; }
  });
  if (n) parts.push(belowThousand(n));
  return `Rupees ${parts.join(' ')} Only`;
};
const localDate = () => { const now = new Date(); return new Date(now.getTime() - now.getTimezoneOffset() * 60_000).toISOString().slice(0, 10); };
const round2 = (value) => Math.round((value + Number.EPSILON) * 100) / 100;

// Same GST-inclusive maths the server uses, so the preview matches the printed bill.
const computeBill = (lines, interState) => {
  const items = lines.filter((line) => line.quantity > 0 && line.price >= 0).map((line) => {
    const total = round2(line.price * line.quantity);
    const taxableValue = round2(total / (1 + (line.gstRate || 0) / 100));
    const tax = round2(total - taxableValue);
    const half = round2(tax / 2);
    return { ...line, total, taxableValue, cgst: interState ? 0 : half, sgst: interState ? 0 : round2(tax - half), igst: interState ? tax : 0 };
  });
  const sum = (key) => round2(items.reduce((total, item) => total + item[key], 0));
  const exact = sum('total');
  const grandTotal = Math.round(exact);
  return {
    quantity: items.reduce((total, item) => total + item.quantity, 0),
    taxableValue: sum('taxableValue'), cgst: sum('cgst'), sgst: sum('sgst'), igst: sum('igst'),
    roundOff: round2(grandTotal - exact), grandTotal, count: items.length,
  };
};

function ModalShell({ eyebrow, title, description, error, close, wide, children }) {
  useEffect(() => {
    const onKeyDown = (event) => { if (event.key === 'Escape') close(); };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [close]);
  return <div className="modal-backdrop" onMouseDown={(e) => { if (e.target === e.currentTarget) close(); }}>
    <div className={`modal-card${wide ? ' modal-wide' : ''}`} role="dialog" aria-modal="true" aria-label={title}>
      <div className="modal-heading"><div><span className="eyebrow">{eyebrow}</span><h2>{title}</h2><p>{description}</p></div><button type="button" className="modal-close" aria-label="Close" onClick={close}><X size={18} /></button></div>
      {error && <div className="modal-error">{error}</div>}
      {children}
    </div>
  </div>;
}
function Footer({ busy, close, submit, disabled, hint }) {
  return <div className="modal-footer bill-footer">
    {hint ? <span className="bill-footer-hint">{hint}</span> : <span />}
    <div className="bill-footer-actions"><button type="button" className="button secondary" onClick={close} disabled={busy}>Cancel</button><button type="submit" className="button primary" disabled={busy || disabled}>{busy ? <><LoaderCircle size={15} className="spinning" /> Saving…</> : <>{submit} <ArrowRight size={15} /></>}</button></div>
  </div>;
}
function StateSelect({ value, onChange, required }) {
  return <select value={value} required={required} onChange={(e) => onChange(e.target.value)}><option value="">Choose state</option>{INDIAN_STATES.map(([code, name]) => <option key={code} value={name}>{name} ({code})</option>)}</select>;
}
function GstinInput({ value, onChange, placeholder = '15-character GSTIN (optional)' }) {
  const problem = gstinProblem(value);
  return <>
    <input value={value} maxLength={15} placeholder={placeholder} className={problem && value.length === 15 ? 'input-invalid' : ''} onChange={(e) => onChange(e.target.value.toUpperCase().replace(/\s/g, ''))} />
    {value && <small className={problem ? 'field-hint warn' : 'field-hint ok'}>{problem || <><Check size={11} /> Looks good · {stateFromGstin(value)}</>}</small>}
  </>;
}
function SupplyBadge({ interState, known = true }) {
  if (!known) return null;
  return <span className={`supply-badge ${interState ? 'igst' : 'cgst'}`}>{interState ? 'Inter-state · IGST' : 'Same state · CGST + SGST'}</span>;
}
function TotalsCard({ totals, interState }) {
  return <div className="bill-totals">
    <div><span>Items</span><b>{totals.count} line{totals.count === 1 ? '' : 's'} · {totals.quantity} qty</b></div>
    <div><span>Taxable value</span><b>{money(totals.taxableValue)}</b></div>
    {interState ? <div><span>IGST</span><b>{money(totals.igst)}</b></div> : <><div><span>CGST</span><b>{money(totals.cgst)}</b></div><div><span>SGST</span><b>{money(totals.sgst)}</b></div></>}
    <div><span>Round off</span><b>{money(totals.roundOff)}</b></div>
    <div className="bill-grand"><span>Grand total</span><b>{money(totals.grandTotal)}</b></div>
    <p>{amountInWords(totals.grandTotal)}</p>
  </div>;
}
// Fields shared by the customer dialog and the quick "new customer" panel inside a bill.
function CustomerFields({ form, set, setForm }) {
  return <>
    <label className="field"><span>Customer name <b>*</b></span><input required autoFocus value={form.name} placeholder="e.g. Rahul Traders" onChange={(e) => set('name', e.target.value)} /></label>
    <label className="field"><span>Phone</span><input type="tel" inputMode="tel" value={form.phone} placeholder="10-digit mobile" onChange={(e) => set('phone', e.target.value)} /></label>
    <label className="field"><span>GSTIN <small>for business buyers</small></span><GstinInput value={form.gstin} onChange={(gstin) => setForm((current) => ({ ...current, gstin, state: stateFromGstin(gstin) || current.state }))} /></label>
    <label className="field"><span>State <b>*</b></span><StateSelect required value={form.state} onChange={(value) => set('state', value)} /></label>
    <label className="field full-field"><span>Billing address</span><textarea rows={2} value={form.address} placeholder="Street, city, PIN code" onChange={(e) => set('address', e.target.value)} /></label>
  </>;
}
const emptyCustomer = (state = '') => ({ name: '', phone: '', gstin: '', address: '', state });

export function SettingsForm({ settings, busy, error, onSave, close }) {
  const [form, setForm] = useState(() => ({ ...settings }));
  const set = (key, value) => setForm((current) => ({ ...current, [key]: value }));
  const fy = (() => { const d = new Date(); const y = d.getMonth() >= 3 ? d.getFullYear() : d.getFullYear() - 1; return `${y}-${String((y + 1) % 100).padStart(2, '0')}`; })();
  return <ModalShell eyebrow="GST BILLING" title="Business settings" description="These details are printed on every new invoice. Bills already made keep their old details." error={error} close={close}>
    <form onSubmit={(e) => { e.preventDefault(); onSave({ ...form, logo: undefined, gstin: (form.gstin || '').trim().toUpperCase() }); }}>
      <div className="form-grid">
        <label className="field"><span>Business name <b>*</b></span><input required value={form.businessName || ''} onChange={(e) => set('businessName', e.target.value)} /></label>
        <label className="field"><span>GSTIN</span><GstinInput value={form.gstin || ''} placeholder="15-character GSTIN" onChange={(gstin) => setForm((current) => ({ ...current, gstin, state: stateFromGstin(gstin) || current.state }))} /></label>
        <label className="field full-field"><span>Registered address <b>*</b></span><textarea required rows={2} value={form.address || ''} onChange={(e) => set('address', e.target.value)} /></label>
        <label className="field"><span>State <b>*</b></span><StateSelect required value={form.state || ''} onChange={(value) => set('state', value)} /></label>
        <label className="field"><span>Invoice prefix</span><input value={form.invoicePrefix || ''} maxLength={10} placeholder="AE" onChange={(e) => set('invoicePrefix', e.target.value.toUpperCase().replace(/[^A-Z0-9-]/g, ''))} /></label>
        <label className="field"><span>Phone</span><input type="tel" value={form.phone || ''} onChange={(e) => set('phone', e.target.value)} /></label>
        <label className="field"><span>Email</span><input type="email" value={form.email || ''} onChange={(e) => set('email', e.target.value)} /></label>
        <label className="field full-field"><span>Bank / UPI details <small>optional</small></span><textarea rows={2} value={form.bankDetails || ''} placeholder={'Bank: …  A/c: …  IFSC: …\nUPI: name@bank'} onChange={(e) => set('bankDetails', e.target.value)} /></label>
        <label className="field full-field"><span>Terms &amp; conditions</span><textarea rows={2} value={form.terms || ''} onChange={(e) => set('terms', e.target.value)} /></label>
        <p className="form-note full-field">Next invoice numbers look like <b>{form.invoicePrefix || 'AE'}/{fy}/0001</b> and restart each financial year (April).</p>
      </div>
      <Footer busy={busy} close={close} submit="Save settings" />
    </form>
  </ModalShell>;
}

// GST bill for a sale already recorded on the Sales page.
export function InvoiceForm({ sale, products = [], customers = [], settings, busy, error, onCreate, close }) {
  const saved = customers.find((c) => c._id === String(sale.customer));
  const [pickedId, setPickedId] = useState(saved?._id || '');
  const [customer, setCustomer] = useState(() => saved ? { ...emptyCustomer(), ...pick(saved) } : emptyCustomer(settings?.state || ''));
  const [invoiceDate, setInvoiceDate] = useState(localDate);
  const set = (key, value) => setCustomer((current) => ({ ...current, [key]: value }));
  const choose = (id) => {
    setPickedId(id);
    const match = customers.find((c) => c._id === id);
    setCustomer(match ? { ...emptyCustomer(), ...pick(match) } : emptyCustomer(settings?.state || ''));
  };
  const lines = sale.items.filter((item) => item.quantity > item.returnedQuantity).map((item) => ({
    name: item.name, sku: item.sku, gstRate: Number(item.gstRate || 0), price: Number(item.sellingPrice), quantity: item.quantity - item.returnedQuantity,
    // Older sales have no MRP saved; the server falls back to the product's current MRP the same way.
    mrp: Number(item.mrp || products.find((product) => product._id === item.product)?.mrp || item.sellingPrice),
  }));
  const interState = Boolean(settings?.state && customer.state && settings.state !== customer.state);
  const totals = computeBill(lines, interState);
  const gstinError = gstinProblem(customer.gstin);
  const hint = !customer.name.trim() ? 'Enter the customer name.' : !customer.state ? 'Choose the place of supply.' : gstinError ? 'Fix the customer GSTIN.' : '';
  return <ModalShell wide eyebrow="GST BILLING" title={`Create invoice for ${sale.saleNumber}`} description={`${lines.length} item(s) from this sale. Prices are GST-inclusive.`} error={error} close={close}>
    {!settings?.gstin && <div className="bill-warning">Your GSTIN is not set yet — add it in <b>Business settings</b> so it prints on the bill.</div>}
    <form onSubmit={(e) => { e.preventDefault(); if (!hint) onCreate({ saleId: sale._id, invoiceDate, customer: { ...customer, gstin: customer.gstin.trim().toUpperCase() } }); }}>
      <div className="bill-layout">
        <div className="bill-main">
          <section className="bill-section">
            <div className="bill-section-head"><h3><span>1</span> Customer</h3><SupplyBadge interState={interState} known={Boolean(customer.state)} /></div>
            <div className="form-grid">
              {customers.length > 0 && <label className="field full-field"><span>Fill from saved customer</span><select value={pickedId} onChange={(e) => choose(e.target.value)}><option value="">— Type details below —</option>{customers.map((c) => <option key={c._id} value={c._id}>{c.name}{c.gstin ? ` · ${c.gstin}` : ''}</option>)}</select></label>}
              <CustomerFields form={customer} set={set} setForm={setCustomer} />
            </div>
          </section>
          <section className="bill-section">
            <div className="bill-section-head"><h3><span>2</span> Items</h3><label className="field inline-field"><span>Invoice date</span><input type="date" required value={invoiceDate} onChange={(e) => setInvoiceDate(e.target.value)} /></label></div>
            <div className="bill-items readonly">
              {lines.map((line, index) => <div className="bill-item" key={index}>
                <div className="bill-item-name"><strong>{line.name}</strong><small>SKU {line.sku} · GST {line.gstRate}%{line.mrp > line.price ? ` · MRP ${money(line.mrp)}` : ''}</small></div>
                <div className="bill-item-num"><small>Qty</small>{line.quantity}</div>
                <div className="bill-item-num"><small>Price</small>{money(line.price)}</div>
                <div className="bill-item-num total"><small>Amount</small>{money(line.price * line.quantity)}</div>
              </div>)}
            </div>
          </section>
        </div>
        <aside className="bill-side"><TotalsCard totals={totals} interState={interState} /></aside>
      </div>
      <Footer busy={busy} close={close} submit={`Create invoice · ${money(totals.grandTotal)}`} disabled={Boolean(hint)} hint={hint} />
    </form>
  </ModalShell>;
}
function pick(c) { return { name: c.name || '', phone: c.phone || '', gstin: c.gstin || '', address: c.address || '', state: c.state || '' }; }

export function CustomerForm({ customer, busy, error, onSave, close }) {
  const [form, setForm] = useState(() => ({ ...emptyCustomer(), ...customer }));
  const set = (key, value) => setForm((current) => ({ ...current, [key]: value }));
  const gstinError = gstinProblem(form.gstin);
  return <ModalShell eyebrow="CUSTOMERS" title={customer ? 'Edit customer' : 'Add customer'} description={customer ? 'Changes apply to new bills. Bills already made keep the old details.' : 'Save a buyer once, then bill them in two clicks.'} error={error} close={close}>
    <form onSubmit={(e) => { e.preventDefault(); if (!gstinError) onSave({ ...form, name: form.name.trim(), gstin: form.gstin.trim().toUpperCase() }); }}>
      <div className="form-grid"><CustomerFields form={form} set={set} setForm={setForm} /></div>
      <Footer busy={busy} close={close} submit="Save customer" disabled={Boolean(gstinError)} hint={gstinError ? 'Fix the GSTIN or clear it.' : ''} />
    </form>
  </ModalShell>;
}

const newLine = () => ({ key: Math.random().toString(36).slice(2), productId: '', quantity: 1, price: '' });
const packsInStock = (product) => Math.floor(Number(product.quantity || 0) / Number(product.packSize || 1));

// A bill made straight from products, without a recorded sale.
export function BillForm({ products = [], customers = [], settings, initialCustomerId = '', busy, error, onCreate, onAddCustomer, close }) {
  const [customerId, setCustomerId] = useState(() => customers.some((c) => c._id === initialCustomerId) ? initialCustomerId : '');
  const [adding, setAdding] = useState(() => !customers.length);
  const [draft, setDraft] = useState(() => emptyCustomer(settings?.state || ''));
  const [addBusy, setAddBusy] = useState(false);
  const [addError, setAddError] = useState('');
  const [invoiceDate, setInvoiceDate] = useState(localDate);
  const [lines, setLines] = useState(() => [newLine()]);
  const sortedProducts = useMemo(() => [...products].sort((a, b) => a.name.localeCompare(b.name)), [products]);
  const customer = customers.find((c) => c._id === customerId);
  const setLine = (key, patch) => setLines((current) => current.map((line) => line.key === key ? { ...line, ...patch } : line));
  const interState = Boolean(settings?.state && customer?.state && settings.state !== customer.state);
  const priced = lines.map((line) => {
    const product = products.find((p) => p._id === line.productId);
    return { ...line, product, gstRate: Number(product?.gstRate || 0), price: Number(line.price), quantity: Number(line.quantity) };
  });
  const totals = computeBill(priced.filter((line) => line.product), interState);
  const draftGstin = gstinProblem(draft.gstin);
  const hint = adding ? 'Save the new customer first.'
    : !customer ? 'Choose a customer.'
      : priced.some((line) => !line.product) ? 'Pick a product for every item, or remove empty items.'
        : priced.some((line) => !(line.quantity >= 1) || !Number.isInteger(line.quantity)) ? 'Quantities must be whole numbers of 1 or more.'
          : lines.some((line) => line.price === '' || !(Number(line.price) >= 0)) ? 'Enter a price for every item.' : '';
  const saveDraft = async () => {
    if (!draft.name.trim()) return setAddError('Enter the customer name.');
    if (!draft.state) return setAddError('Choose the customer’s state.');
    if (draftGstin) return setAddError(draftGstin);
    setAddBusy(true); setAddError('');
    try {
      const saved = await onAddCustomer({ ...draft, name: draft.name.trim(), gstin: draft.gstin.trim().toUpperCase() });
      setCustomerId(saved._id); setAdding(false); setDraft(emptyCustomer(settings?.state || ''));
    } catch (err) { setAddError(err.message); }
    finally { setAddBusy(false); }
  };
  const submit = (e) => {
    e.preventDefault();
    if (hint) return;
    onCreate({ invoiceDate, customer: pick(customer), items: priced.map((line) => ({ productId: line.productId, quantity: line.quantity, price: line.price })) });
  };
  return <ModalShell wide eyebrow="GST BILLING" title="New bill" description="Pick a customer, add products, and check the total before you create the bill." error={error} close={close}>
    {!settings?.gstin && <div className="bill-warning">Your GSTIN is not set yet — add it in <b>Business settings</b> so it prints on the bill.</div>}
    <form onSubmit={submit}>
      <div className="bill-layout">
        <div className="bill-main">
          <section className="bill-section">
            <div className="bill-section-head"><h3><span>1</span> Customer</h3>{customer && !adding && <SupplyBadge interState={interState} known={Boolean(customer.state)} />}</div>
            {adding ? <div className="bill-new-customer">
              {addError && <div className="modal-error">{addError}</div>}
              <div className="form-grid"><CustomerFields form={draft} set={(key, value) => setDraft((current) => ({ ...current, [key]: value }))} setForm={setDraft} /></div>
              <div className="bill-inline-actions">
                {customers.length > 0 && <button type="button" className="button secondary" onClick={() => { setAdding(false); setAddError(''); }} disabled={addBusy}>Choose existing instead</button>}
                <button type="button" className="button primary" onClick={saveDraft} disabled={addBusy}>{addBusy ? <><LoaderCircle size={14} className="spinning" /> Saving…</> : <><Check size={14} /> Save &amp; use this customer</>}</button>
              </div>
            </div> : <>
              <div className="bill-customer-row">
                <label className="field"><span>Customer <b>*</b></span><select value={customerId} onChange={(e) => setCustomerId(e.target.value)}><option value="">Choose a customer…</option>{customers.map((c) => <option key={c._id} value={c._id}>{c.name}{c.phone ? ` · ${c.phone}` : ''}{c.gstin ? ` · ${c.gstin}` : ''}</option>)}</select></label>
                <button type="button" className="button secondary" onClick={() => { setAdding(true); setAddError(''); }}><UserPlus size={14} /> New customer</button>
              </div>
              {customer && <div className="bill-customer-card">
                <div className="bill-avatar">{customer.name.slice(0, 1).toUpperCase()}</div>
                <div><strong>{customer.name}</strong><small>{[customer.phone, customer.gstin && `GSTIN ${customer.gstin}`, stateLabel(customer.state)].filter(Boolean).join(' · ')}</small>{customer.address && <small>{customer.address}</small>}</div>
              </div>}
            </>}
          </section>

          <section className="bill-section">
            <div className="bill-section-head"><h3><span>2</span> Items</h3><label className="field inline-field"><span>Invoice date</span><input type="date" required value={invoiceDate} onChange={(e) => setInvoiceDate(e.target.value)} /></label></div>
            {!products.length && <div className="bill-warning">You have no products yet. Add one from <b>Inventory</b> first.</div>}
            <div className="bill-items">
              {priced.map((line, index) => <div className={`bill-item${line.product ? '' : ' empty'}`} key={line.key}>
                <div className="bill-item-name">
                  <select aria-label={`Product for item ${index + 1}`} value={line.productId} onChange={(e) => { const next = products.find((p) => p._id === e.target.value); setLine(line.key, { productId: e.target.value, price: next ? next.sellingPrice : '' }); }}>
                    <option value="">Select a product…</option>
                    {sortedProducts.map((p) => <option key={p._id} value={p._id}>{p.name}{Number(p.packSize) > 1 ? ` (pack of ${p.packSize})` : ''} · {p.sku}</option>)}
                  </select>
                  {line.product ? <small>HSN {line.product.hsn || '—'} · GST {line.gstRate}%{line.product.mrp ? ` · MRP ${money(line.product.mrp)}` : ''} · <span className={packsInStock(line.product) ? '' : 'out'}>{packsInStock(line.product)} in stock</span></small> : <small>Choose what you are selling.</small>}
                </div>
                <div className="bill-item-num"><small>Qty</small>
                  <div className="qty-stepper">
                    <button type="button" aria-label="Decrease quantity" disabled={line.quantity <= 1} onClick={() => setLine(line.key, { quantity: Math.max(1, (Number(line.quantity) || 1) - 1) })}><Minus size={12} /></button>
                    <input type="number" min="1" step="1" inputMode="numeric" aria-label="Quantity" value={lines[index].quantity} onChange={(e) => setLine(line.key, { quantity: e.target.value })} />
                    <button type="button" aria-label="Increase quantity" onClick={() => setLine(line.key, { quantity: (Number(line.quantity) || 0) + 1 })}><Plus size={12} /></button>
                  </div>
                </div>
                <div className="bill-item-num"><small>Price (incl. GST)</small><div className="price-input"><IndianRupee size={11} /><input type="number" min="0" step="0.01" inputMode="decimal" aria-label="Price" value={lines[index].price} placeholder="0.00" onChange={(e) => setLine(line.key, { price: e.target.value })} /></div></div>
                <div className="bill-item-num total"><small>Amount</small>{money((Number(line.price) || 0) * (Number(line.quantity) || 0))}</div>
                <button type="button" className="bill-item-remove" aria-label={`Remove item ${index + 1}`} disabled={lines.length === 1} onClick={() => setLines(lines.filter((l) => l.key !== line.key))}><Trash2 size={14} /></button>
              </div>)}
            </div>
            <button type="button" className="bill-add-line" onClick={() => setLines([...lines, newLine()])}><Plus size={14} /> Add another item</button>
            <p className="form-note">Making a bill here does not change stock. To reduce stock, record a sale and bill it from “Ready to bill”.</p>
          </section>
        </div>
        <aside className="bill-side"><TotalsCard totals={totals} interState={interState} /></aside>
      </div>
      <Footer busy={busy} close={close} submit={`Create bill · ${money(totals.grandTotal)}`} disabled={Boolean(hint) || !customers.length} hint={hint} />
    </form>
  </ModalShell>;
}

// A simple bill with no GST: buyer details typed in, products from inventory, prices entered by hand.
export function PlainBillForm({ products = [], customers = [], busy, error, onCreate, close }) {
  const [buyer, setBuyer] = useState({ name: '', phone: '', address: '' });
  const [pickedId, setPickedId] = useState('');
  const [invoiceDate, setInvoiceDate] = useState(localDate);
  const [lines, setLines] = useState(() => [newLine()]);
  const sortedProducts = useMemo(() => [...products].sort((a, b) => a.name.localeCompare(b.name)), [products]);
  const setField = (key, value) => setBuyer((current) => ({ ...current, [key]: value }));
  const setLine = (key, patch) => setLines((current) => current.map((line) => line.key === key ? { ...line, ...patch } : line));
  const choose = (id) => {
    setPickedId(id);
    const match = customers.find((c) => c._id === id);
    setBuyer(match ? { name: match.name || '', phone: match.phone || '', address: match.address || '' } : { name: '', phone: '', address: '' });
  };
  // Each product gets a unique suggestion label so typing or picking it links the inventory item.
  const labelFor = (p) => `${p.name}${Number(p.packSize) > 1 ? ` (pack of ${p.packSize})` : ''}`;
  const byLabel = useMemo(() => { const map = new Map(); sortedProducts.forEach((p) => { const label = labelFor(p); map.set(map.has(label) ? `${label} · ${p.sku}` : label, p); }); return map; }, [sortedProducts]);
  const priced = lines.map((line) => { const name = (line.name || '').trim(); const product = byLabel.get(name); return { ...line, name, product, ready: Boolean(name), qty: Number(line.quantity), amount: (Number(line.price) || 0) * (Number(line.quantity) || 0) }; });
  const exact = round2(priced.reduce((sum, line) => sum + (line.ready ? line.amount : 0), 0));
  const grandTotal = Math.round(exact);
  const phoneDigits = buyer.phone.replace(/\D/g, '');
  const hint = !buyer.name.trim() ? 'Enter the name.'
    : buyer.phone && phoneDigits.length !== 10 ? 'Mobile number must be 10 digits.'
      : priced.some((line) => !line.ready) ? 'Enter a product name for every item, or remove empty items.'
        : priced.some((line) => !(line.qty >= 1) || !Number.isInteger(line.qty)) ? 'Quantities must be whole numbers of 1 or more.'
          : lines.some((line) => line.price === '' || !(Number(line.price) >= 0)) ? 'Enter a price for every item.' : '';
  const submit = (e) => {
    e.preventDefault();
    if (hint) return;
    onCreate({ billType: 'plain', invoiceDate, customer: { name: buyer.name.trim(), phone: buyer.phone.trim(), address: buyer.address.trim() }, items: priced.map((line) => ({ productId: line.product?._id || '', name: line.product ? line.product.name : line.name, quantity: line.qty, price: Number(line.price) })) });
  };
  return <ModalShell wide eyebrow="BILL WITHOUT GST" title="New bill (without GST)" description="Type the buyer details, pick or type each product, and enter each price yourself. No GST is added." error={error} close={close}>
    <form onSubmit={submit}>
      <div className="bill-layout">
        <div className="bill-main">
          <section className="bill-section">
            <div className="bill-section-head"><h3><span>1</span> Bill to</h3><span className="supply-badge plain">No GST</span></div>
            <div className="form-grid">
              {customers.length > 0 && <label className="field full-field"><span>Fill from saved customer <small>optional</small></span><select value={pickedId} onChange={(e) => choose(e.target.value)}><option value="">— Type details below —</option>{customers.map((c) => <option key={c._id} value={c._id}>{c.name}{c.phone ? ` · ${c.phone}` : ''}</option>)}</select></label>}
              <label className="field"><span>Name <b>*</b></span><input required autoFocus value={buyer.name} placeholder="e.g. Rahul Sharma" onChange={(e) => setField('name', e.target.value)} /></label>
              <label className="field"><span>Mobile</span><input type="tel" inputMode="numeric" maxLength={14} value={buyer.phone} placeholder="10-digit mobile" onChange={(e) => setField('phone', e.target.value.replace(/[^\d+\s-]/g, ''))} /></label>
              <label className="field full-field"><span>Address</span><textarea rows={2} value={buyer.address} placeholder="Street, city, PIN code" onChange={(e) => setField('address', e.target.value)} /></label>
            </div>
          </section>
          <section className="bill-section">
            <div className="bill-section-head"><h3><span>2</span> Items</h3><label className="field inline-field"><span>Bill date</span><input type="date" required value={invoiceDate} onChange={(e) => setInvoiceDate(e.target.value)} /></label></div>
            <datalist id="plain-bill-products">{[...byLabel.keys()].map((label) => <option key={label} value={label} />)}</datalist>
            <div className="bill-items">
              {priced.map((line, index) => <div className={`bill-item${line.ready ? '' : ' empty'}`} key={line.key}>
                <div className="bill-item-name">
                  <input className="bill-name-input" list="plain-bill-products" aria-label={`Product name for item ${index + 1}`} value={lines[index].name || ''} placeholder="Type or pick a product…" onChange={(e) => setLine(line.key, { name: e.target.value })} />
                  {line.product ? <small>From inventory · SKU {line.product.sku} · <span className={packsInStock(line.product) ? '' : 'out'}>{packsInStock(line.product)} in stock</span></small> : line.ready ? <small>Custom item — not linked to inventory.</small> : <small>Type any name, or pick from your products.</small>}
                </div>
                <div className="bill-item-num"><small>Qty</small>
                  <div className="qty-stepper">
                    <button type="button" aria-label="Decrease quantity" disabled={line.qty <= 1} onClick={() => setLine(line.key, { quantity: Math.max(1, (line.qty || 1) - 1) })}><Minus size={12} /></button>
                    <input type="number" min="1" step="1" inputMode="numeric" aria-label="Quantity" value={line.quantity} onChange={(e) => setLine(line.key, { quantity: e.target.value })} />
                    <button type="button" aria-label="Increase quantity" onClick={() => setLine(line.key, { quantity: (line.qty || 0) + 1 })}><Plus size={12} /></button>
                  </div>
                </div>
                <div className="bill-item-num"><small>Price <b className="req">*</b></small><div className="price-input"><IndianRupee size={11} /><input type="number" min="0" step="0.01" inputMode="decimal" aria-label="Price" value={line.price} placeholder="Enter price" onChange={(e) => setLine(line.key, { price: e.target.value })} /></div></div>
                <div className="bill-item-num total"><small>Amount</small>{money(line.amount)}</div>
                <button type="button" className="bill-item-remove" aria-label={`Remove item ${index + 1}`} disabled={lines.length === 1} onClick={() => setLines(lines.filter((l) => l.key !== line.key))}><Trash2 size={14} /></button>
              </div>)}
            </div>
            <button type="button" className="bill-add-line" onClick={() => setLines([...lines, newLine()])}><Plus size={14} /> Add another item</button>
            <p className="form-note">Making a bill here does not change stock.</p>
          </section>
        </div>
        <aside className="bill-side"><div className="bill-totals">
          <div><span>Items</span><b>{priced.filter((l) => l.product).length} line(s) · {priced.reduce((n, l) => n + (l.product ? l.qty || 0 : 0), 0)} qty</b></div>
          <div><span>Subtotal</span><b>{money(exact)}</b></div>
          <div><span>Round off</span><b>{money(round2(grandTotal - exact))}</b></div>
          <div className="bill-grand"><span>Total</span><b>{money(grandTotal)}</b></div>
          <p>{amountInWords(grandTotal)}</p>
        </div></aside>
      </div>
      <Footer busy={busy} close={close} submit={`Create bill · ${money(grandTotal)}`} disabled={Boolean(hint)} hint={hint} />
    </form>
  </ModalShell>;
}

const currentMonth = () => localDate().slice(0, 7);
const monthOf = (value) => { const d = new Date(value); return Number.isNaN(d.getTime()) ? '' : new Date(d.getTime() - d.getTimezoneOffset() * 60_000).toISOString().slice(0, 7); };

export function Invoices({ invoices, sales = [], customers = [], loading, onOpen, onDelete, onCreate, openSettings, openCustomer, openBill, openPlainBill, onEditCustomer, onDeleteCustomer }) {
  const [tab, setTab] = useState('invoices');
  const [query, setQuery] = useState('');
  const invoiced = new Set(invoices.map((invoice) => String(invoice.sale)));
  const customerName = (id) => customers.find((c) => c._id === String(id))?.name || '—';
  const pending = sales.filter((sale) => sale.customer && !invoiced.has(String(sale._id)) && sale.items.some((item) => item.quantity > item.returnedQuantity));
  const q = query.trim().toLowerCase();
  const filtered = invoices.filter((invoice) => `${invoice.invoiceNumber} ${invoice.customer?.name} ${invoice.customer?.phone} ${invoice.customer?.gstin} ${invoice.saleNumber}`.toLowerCase().includes(q));
  const filteredCustomers = customers.filter((c) => `${c.name} ${c.phone} ${c.gstin} ${c.state} ${c.address}`.toLowerCase().includes(q));
  const billCount = (c) => invoices.filter((invoice) => invoice.customer?.name === c.name && (invoice.customer?.gstin || '') === (c.gstin || '')).length;
  const thisMonth = invoices.filter((invoice) => monthOf(invoice.invoiceDate) === currentMonth());
  const monthTotal = thisMonth.reduce((sum, invoice) => sum + Number(invoice.totals?.grandTotal || 0), 0);
  const monthTax = thisMonth.reduce((sum, invoice) => sum + Number(invoice.totals?.tax || 0), 0);
  const tabs = [
    { id: 'invoices', label: 'Invoices', icon: Receipt, count: invoices.length },
    { id: 'customers', label: 'Customers', icon: Users, count: customers.length },
    { id: 'pending', label: 'Ready to bill', icon: ClipboardList, count: pending.length, alert: pending.length > 0 },
  ];
  return <>
    <div className="page-heading"><div><div className="eyebrow">GST BILLING</div><h1>Invoices</h1><p>Create GST bills, manage customers, and print or save invoices as PDF.</p></div>
      <div className="heading-actions"><button className="button secondary" onClick={openSettings}><Settings2 size={16} /> Business settings</button><button className="button secondary" onClick={() => openCustomer()}><UserPlus size={16} /> Add customer</button><button className="button secondary" onClick={() => openPlainBill()}><FileText size={16} /> Bill without GST</button><button className="button primary" onClick={() => openBill()}><Plus size={16} /> New GST bill</button></div></div>

    <div className="billing-stats">
      <div className="billing-stat"><span className="billing-stat-icon violet"><Receipt size={16} /></span><div><small>Invoices this month</small><strong>{thisMonth.length}</strong></div></div>
      <div className="billing-stat"><span className="billing-stat-icon green"><IndianRupee size={16} /></span><div><small>Billed this month</small><strong>{money(monthTotal)}</strong></div></div>
      <div className="billing-stat"><span className="billing-stat-icon blue"><Building2 size={16} /></span><div><small>GST this month</small><strong>{money(monthTax)}</strong></div></div>
      <div className="billing-stat"><span className="billing-stat-icon orange"><Users size={16} /></span><div><small>Customers</small><strong>{customers.length}</strong></div></div>
    </div>

    <section className="panel table-panel">
      <div className="billing-tabbar">
        <div className="billing-tabs" role="tablist">{tabs.map(({ id, label, icon: Icon, count, alert }) => <button key={id} role="tab" aria-selected={tab === id} className={`billing-tab${tab === id ? ' active' : ''}`} onClick={() => { setTab(id); setQuery(''); }}><Icon size={14} />{label}<span className={`count-badge${alert ? ' alert' : ''}`}>{count}</span></button>)}</div>
        {tab !== 'pending' && <label className="search-box"><Search size={15} /><input placeholder={tab === 'invoices' ? 'Search by number, customer, phone…' : 'Search customers…'} value={query} onChange={(e) => setQuery(e.target.value)} />{query && <button type="button" className="search-clear" aria-label="Clear search" onClick={() => setQuery('')}><X size={12} /></button>}</label>}
      </div>

      {tab === 'invoices' && (loading && !invoices.length ? <div className="loading-state"><LoaderCircle size={19} className="spinning" /> Loading invoices…</div> : filtered.length ? <div className="table-scroll"><table className="billing-table"><thead><tr><th>INVOICE</th><th>DATE</th><th>CUSTOMER</th><th>SOURCE</th><th className="num">TAXABLE</th><th className="num">GST</th><th className="num">TOTAL</th><th /></tr></thead><tbody>{filtered.map((invoice) => <tr key={invoice._id} className="clickable-row" onClick={() => onOpen(invoice)}>
        <td><strong className="mono">{invoice.invoiceNumber}</strong></td>
        <td>{dateLabel(invoice.invoiceDate)}</td>
        <td><span className="cell-stack"><b>{invoice.customer?.name}</b>{invoice.customer?.gstin ? <small>{invoice.customer.gstin}</small> : invoice.customer?.phone ? <small>{invoice.customer.phone}</small> : null}</span></td>
        <td>{invoice.billType === 'plain' ? <span className="source-tag plain">Without GST</span> : invoice.saleNumber ? <span className="source-tag sale">Sale {invoice.saleNumber}</span> : <span className="source-tag direct">Direct bill</span>}</td>
        <td className="num">{money(invoice.totals?.taxableValue)}</td>
        <td className="num">{invoice.billType === 'plain' ? '—' : money(invoice.totals?.tax)}</td>
        <td className="num strong-cell">{money(invoice.totals?.grandTotal)}</td>
        <td onClick={(e) => e.stopPropagation()}><div className="invoice-row-actions"><button className="button secondary" type="button" onClick={() => onOpen(invoice)}><FileText size={14} /> View</button><button className="button secondary" type="button" onClick={() => onOpen(invoice, true)}><Printer size={14} /> Print</button><button className="report-delete-button" type="button" title="Delete invoice" aria-label={`Delete invoice ${invoice.invoiceNumber}`} onClick={() => onDelete(invoice)}><Trash2 size={14} /></button></div></td>
      </tr>)}</tbody></table></div>
        : <EmptyBlock icon={Receipt} title={q ? 'No matching invoices' : 'No invoices yet'} copy={q ? 'Try a different number, name, or phone.' : 'Create your first GST bill — it takes under a minute.'} action={q ? null : <button className="button primary" onClick={() => openBill()}><Plus size={14} /> New bill</button>} />)}

      {tab === 'customers' && (filteredCustomers.length ? <div className="table-scroll"><table className="billing-table"><thead><tr><th>CUSTOMER</th><th>GSTIN</th><th>STATE</th><th>ADDRESS</th><th className="num">BILLS</th><th /></tr></thead><tbody>{filteredCustomers.map((c) => <tr key={c._id}>
        <td><span className="customer-cell"><span className="bill-avatar small">{c.name.slice(0, 1).toUpperCase()}</span><span className="cell-stack"><b>{c.name}</b><small>{c.phone || 'No phone'}</small></span></span></td>
        <td>{c.gstin ? <span className="mono">{c.gstin}</span> : <span className="muted-text">Unregistered</span>}</td>
        <td>{stateLabel(c.state)}</td>
        <td className="address-cell">{c.address || '—'}</td>
        <td className="num">{billCount(c)}</td>
        <td><div className="invoice-row-actions"><button className="button primary" type="button" onClick={() => openBill(c._id)}><FileText size={14} /> Bill</button><button className="button secondary" type="button" onClick={() => onEditCustomer(c)}><Pencil size={14} /> Edit</button><button className="report-delete-button" type="button" title="Delete customer" aria-label={`Delete customer ${c.name}`} onClick={() => onDeleteCustomer(c)}><Trash2 size={14} /></button></div></td>
      </tr>)}</tbody></table></div>
        : <EmptyBlock icon={Users} title={q ? 'No matching customers' : 'No customers yet'} copy={q ? 'Try a different name, phone, or GSTIN.' : 'Save your regular buyers so billing is quick.'} action={q ? null : <button className="button primary" onClick={() => openCustomer()}><UserPlus size={14} /> Add customer</button>} />)}

      {tab === 'pending' && (pending.length ? <>
        <p className="tab-note">Sales recorded with a customer that don’t have an invoice yet. Marketplace orders are not listed.</p>
        <div className="table-scroll"><table className="billing-table"><thead><tr><th>SALE</th><th>DATE</th><th>CUSTOMER</th><th>ITEMS</th><th className="num">AMOUNT</th><th /></tr></thead><tbody>{pending.map((sale) => {
          const lines = sale.items.filter((item) => item.quantity > item.returnedQuantity);
          const qty = (item) => item.quantity - item.returnedQuantity;
          return <tr key={sale._id}><td><strong className="mono">{sale.saleNumber}</strong></td><td>{dateLabel(sale.saleDate || sale.createdAt)}</td><td><b>{customerName(sale.customer)}</b></td><td className="address-cell">{lines.map((item) => `${item.name} × ${qty(item)}`).join(', ')}</td><td className="num strong-cell">{money(lines.reduce((sum, item) => sum + item.sellingPrice * qty(item), 0))}</td><td><div className="invoice-row-actions"><button className="button primary" type="button" onClick={() => onCreate(sale)}><FileText size={14} /> Create invoice</button></div></td></tr>;
        })}</tbody></table></div>
      </> : <EmptyBlock icon={ClipboardList} title="Nothing waiting" copy="When you record a sale and pick a customer, it appears here ready to bill." />)}
    </section>
  </>;
}
function EmptyBlock({ icon: Icon, title, copy, action }) {
  return <div className="empty-state"><div className="empty-icon"><Icon size={21} /></div><strong>{title}</strong><p>{copy}</p>{action}</div>;
}

export function InvoiceView({ invoice, close }) {
  useEffect(() => {
    const onKeyDown = (event) => { if (event.key === 'Escape') close(); };
    window.addEventListener('keydown', onKeyDown);
    document.body.classList.add('printing-invoice');
    const previousTitle = document.title;
    // The browser uses the page title as the default PDF file name.
    document.title = `Invoice ${invoice.invoiceNumber.replaceAll('/', '-')}`;
    return () => { window.removeEventListener('keydown', onKeyDown); document.body.classList.remove('printing-invoice'); document.title = previousTitle; };
  }, [close, invoice.invoiceNumber]);
  // "Print" in the list opens the bill and goes straight to the print dialog once it has drawn.
  useEffect(() => {
    if (!invoice.autoPrint) return undefined;
    const timer = setTimeout(() => window.print(), 300);
    return () => clearTimeout(timer);
  }, [invoice._id]); // eslint-disable-line react-hooks/exhaustive-deps
  const { seller = {}, customer = {}, totals = {}, interState } = invoice;
  if (invoice.billType === 'plain') return <PlainBillView invoice={invoice} close={close} />;
  const rateGroups = Object.values(invoice.items.reduce((groups, item) => {
    const group = groups[item.gstRate] ||= { gstRate: item.gstRate, taxableValue: 0, cgst: 0, sgst: 0, igst: 0 };
    ['taxableValue', 'cgst', 'sgst', 'igst'].forEach((key) => { group[key] += item[key]; });
    return groups;
  }, {})).sort((a, b) => a.gstRate - b.gstRate);
  const quantity = invoice.items.reduce((sum, item) => sum + item.quantity, 0);
  const tax = (item) => item.cgst + item.sgst + item.igst;
  const savings = invoice.items.reduce((sum, item) => sum + Math.max(0, (item.mrp || 0) - (item.price || 0)) * item.quantity, 0);
  return <div className="invoice-overlay" onMouseDown={(e) => { if (e.target === e.currentTarget) close(); }}>
    <div className="invoice-toolbar">
      <div className="inv-toolbar-title"><strong>{invoice.invoiceNumber}</strong><span>{customer.name} · {money(totals.grandTotal)}</span></div>
      <div><button className="button primary" onClick={() => window.print()}><Printer size={15} /> Print / Save PDF</button><button className="button secondary" onClick={close}><X size={15} /> Close</button></div>
    </div>
    <article className="invoice-sheet">
      <header className="inv-header">
        <div className="inv-seller"><img src={seller.logo || logoUrl} alt="" className="inv-logo" /><div><h1>{seller.businessName}</h1>{seller.address && <p>{seller.address}</p>}<p>{[seller.phone && `Ph: ${seller.phone}`, seller.email].filter(Boolean).join('  ·  ')}</p>{seller.gstin && <p className="inv-gstin">GSTIN: <b>{seller.gstin}</b></p>}</div></div>
        <div className="inv-title"><h2>TAX INVOICE</h2><span>Original for recipient</span></div>
      </header>

      <section className="inv-meta">
        <div className="inv-box"><h3>Bill to</h3><strong className="inv-customer">{customer.name}</strong>{customer.address && <p>{customer.address}</p>}{customer.phone && <p>Phone: {customer.phone}</p>}<p>GSTIN: {customer.gstin ? <b>{customer.gstin}</b> : 'Unregistered'}</p></div>
        <div className="inv-box"><h3>Invoice details</h3><dl>
          <dt>Invoice no.</dt><dd>{invoice.invoiceNumber}</dd>
          <dt>Invoice date</dt><dd>{dateLabel(invoice.invoiceDate)}</dd>
          {invoice.saleNumber && <><dt>Order ref.</dt><dd>{invoice.saleNumber}</dd></>}
          <dt>Place of supply</dt><dd>{stateLabel(customer.state)}</dd>
          <dt>Supply type</dt><dd>{interState ? 'Inter-state (IGST)' : 'Intra-state (CGST + SGST)'}</dd>
        </dl></div>
      </section>

      <table className="inv-table">
        <thead><tr><th>#</th><th>Item description</th><th>HSN</th><th>Qty</th><th>MRP</th><th>Rate</th><th>Taxable value</th><th>GST</th><th>Amount</th></tr></thead>
        <tbody>{invoice.items.map((item, index) => <tr key={index}>
          <td className="inv-center">{index + 1}</td>
          <td><strong>{item.name}</strong><small>{[item.sku && `SKU ${item.sku}`, item.packSize > 1 && `Pack of ${item.packSize}`].filter(Boolean).join(' · ')}</small></td>
          <td className="inv-center">{item.hsn || '—'}</td>
          <td className="inv-center">{item.quantity}</td>
          <td>{item.mrp ? money(item.mrp) : '—'}</td>
          <td>{money(item.price || item.total / item.quantity)}</td>
          <td>{money(item.taxableValue)}</td>
          <td>{money(tax(item))}<small>@ {item.gstRate}%</small></td>
          <td className="inv-strong">{money(item.total)}</td>
        </tr>)}</tbody>
        <tfoot><tr><td /><td>Total</td><td /><td className="inv-center">{quantity}</td><td /><td /><td>{money(totals.taxableValue)}</td><td>{money(totals.tax ?? (totals.cgst + totals.sgst + totals.igst))}</td><td>{money(invoice.items.reduce((sum, item) => sum + item.total, 0))}</td></tr></tfoot>
      </table>

      <section className="inv-summary">
        <div className="inv-left">
          <table className="inv-tax-table"><thead><tr><th>GST rate</th><th>Taxable value</th>{interState ? <th>IGST</th> : <><th>CGST</th><th>SGST</th></>}<th>Total tax</th></tr></thead><tbody>{rateGroups.map((group) => <tr key={group.gstRate}><td>{group.gstRate}%</td><td>{money(group.taxableValue)}</td>{interState ? <td>{money(group.igst)}</td> : <><td>{money(group.cgst)}<small> @ {group.gstRate / 2}%</small></td><td>{money(group.sgst)}<small> @ {group.gstRate / 2}%</small></td></>}<td>{money(group.cgst + group.sgst + group.igst)}</td></tr>)}</tbody></table>
          <div className="inv-words"><h3>Amount in words</h3><p>{amountInWords(totals.grandTotal)}</p></div>
          {savings > 0.005 && <p className="inv-savings">You saved {money(savings)} on MRP with this purchase.</p>}
          {seller.bankDetails && <div className="inv-note"><h3>Bank / UPI details</h3><p>{seller.bankDetails}</p></div>}
        </div>
        <div className="inv-totals">
          <dl>
            <dt>Taxable value</dt><dd>{money(totals.taxableValue)}</dd>
            {interState ? <><dt>IGST</dt><dd>{money(totals.igst)}</dd></> : <><dt>CGST</dt><dd>{money(totals.cgst)}</dd><dt>SGST</dt><dd>{money(totals.sgst)}</dd></>}
            {Math.abs(totals.roundOff || 0) > 0.001 && <><dt>Round off</dt><dd>{money(totals.roundOff)}</dd></>}
          </dl>
          <div className="inv-grand"><span>Grand total</span><strong>{money(totals.grandTotal)}</strong></div>
        </div>
      </section>

      <footer className="inv-footer">
        <div className="inv-note">{seller.terms && <><h3>Terms &amp; conditions</h3><p>{seller.terms}</p></>}</div>
        <Signature seller={seller} />
      </footer>
      <p className="inv-computer">Thank you for your business! · This is a computer-generated invoice.</p>
    </article>
  </div>;
}

function Signature({ seller }) {
  return <div className="inv-sign"><span>For <b>{seller.businessName}</b></span><img src={signatureUrl} alt="Signature" className="inv-signature" /><span>Authorised signatory</span></div>;
}

// Printed layout for a bill without GST: no tax columns, no GSTINs.
function PlainBillView({ invoice, close }) {
  const { seller = {}, customer = {}, totals = {} } = invoice;
  const quantity = invoice.items.reduce((sum, item) => sum + item.quantity, 0);
  const subtotal = invoice.items.reduce((sum, item) => sum + item.total, 0);
  return <div className="invoice-overlay" onMouseDown={(e) => { if (e.target === e.currentTarget) close(); }}>
    <div className="invoice-toolbar">
      <div className="inv-toolbar-title"><strong>{invoice.invoiceNumber}</strong><span>{customer.name} · {money(totals.grandTotal)}</span></div>
      <div><button className="button primary" onClick={() => window.print()}><Printer size={15} /> Print / Save PDF</button><button className="button secondary" onClick={close}><X size={15} /> Close</button></div>
    </div>
    <article className="invoice-sheet">
      <header className="inv-header">
        <div className="inv-seller"><img src={seller.logo || logoUrl} alt="" className="inv-logo" /><div><h1>{seller.businessName}</h1>{seller.address && <p>{seller.address}</p>}<p>{[seller.phone && `Ph: ${seller.phone}`, seller.email].filter(Boolean).join('  ·  ')}</p></div></div>
        <div className="inv-title"><h2>BILL</h2><span>Without GST</span></div>
      </header>
      <section className="inv-meta">
        <div className="inv-box"><h3>Bill to</h3><strong className="inv-customer">{customer.name}</strong>{customer.address && <p>{customer.address}</p>}{customer.phone && <p>Mobile: {customer.phone}</p>}</div>
        <div className="inv-box"><h3>Bill details</h3><dl><dt>Bill no.</dt><dd>{invoice.invoiceNumber}</dd><dt>Bill date</dt><dd>{dateLabel(invoice.invoiceDate)}</dd></dl></div>
      </section>
      <table className="inv-table">
        <thead><tr><th>#</th><th>Item description</th><th>Qty</th><th>Price</th><th>Amount</th></tr></thead>
        <tbody>{invoice.items.map((item, index) => <tr key={index}>
          <td className="inv-center">{index + 1}</td>
          <td><strong>{item.name}</strong>{item.packSize > 1 && <small>Pack of {item.packSize}</small>}</td>
          <td className="inv-center">{item.quantity}</td>
          <td>{money(item.price)}</td>
          <td className="inv-strong">{money(item.total)}</td>
        </tr>)}</tbody>
        <tfoot><tr><td /><td>Total</td><td className="inv-center">{quantity}</td><td /><td>{money(subtotal)}</td></tr></tfoot>
      </table>
      <section className="inv-summary">
        <div className="inv-left">
          <div className="inv-words"><h3>Amount in words</h3><p>{amountInWords(totals.grandTotal)}</p></div>
          {seller.bankDetails && <div className="inv-note"><h3>Bank / UPI details</h3><p>{seller.bankDetails}</p></div>}
        </div>
        <div className="inv-totals">
          <dl><dt>Subtotal</dt><dd>{money(subtotal)}</dd>{Math.abs(totals.roundOff || 0) > 0.001 && <><dt>Round off</dt><dd>{money(totals.roundOff)}</dd></>}</dl>
          <div className="inv-grand"><span>Total</span><strong>{money(totals.grandTotal)}</strong></div>
        </div>
      </section>
      <footer className="inv-footer">
        <div className="inv-note">{seller.terms && <><h3>Terms &amp; conditions</h3><p>{seller.terms}</p></>}</div>
        <Signature seller={seller} />
      </footer>
      <p className="inv-computer">Thank you for your business!</p>
    </article>
  </div>;
}
