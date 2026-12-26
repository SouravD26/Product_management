import { useEffect, useState } from 'react';
import { LoaderCircle, Printer } from 'lucide-react';
import { ModalShell } from './Invoices.jsx';
import { LABEL_CSS, LABEL_SIZES, labelHtml, printDocument } from './labelSheet.js';

const today = () => { const now = new Date(); return new Date(now.getTime() - now.getTimezoneOffset() * 60_000).toISOString().slice(0, 10); };

// Prints through a hidden iframe so the app page and its own print styles are left alone.
function printHtml(html) {
  return new Promise((resolve) => {
    const frame = document.createElement('iframe');
    frame.setAttribute('aria-hidden', 'true');
    Object.assign(frame.style, { position: 'fixed', right: '0', bottom: '0', width: '0', height: '0', border: '0' });
    document.body.appendChild(frame);
    const doc = frame.contentDocument;
    doc.open(); doc.write(html); doc.close();
    const go = () => {
      frame.contentWindow.focus();
      frame.contentWindow.print();
      setTimeout(() => { frame.remove(); resolve(); }, 1000);
    };
    if (doc.readyState === 'complete') setTimeout(go, 150); else frame.onload = () => setTimeout(go, 150);
  });
}

export function LabelDialog({ product, settings, close }) {
  const packSize = Number(product.packSize || 1);
  const [form, setForm] = useState(() => ({
    brand: settings?.businessName || 'Amita Essentials',
    name: product.name,
    subtitle: packSize > 1 ? `Pack of ${packSize}` : (product.category && product.category !== 'General' ? product.category : ''),
    sku: product.sku,
    mrp: String(product.mrp || product.sellingPrice || ''),
    batch: '',
    packedOn: today(),
    size: localStorage.getItem('label-size') || '75x50',
    copies: '1',
  }));
  const [preview, setPreview] = useState('');
  const [error, setError] = useState('');
  const [printing, setPrinting] = useState(false);
  const set = (key, value) => setForm((current) => ({ ...current, [key]: value }));
  const options = { ...form, mrp: Number(form.mrp || 0) };

  useEffect(() => {
    let live = true;
    labelHtml(options).then((html) => { if (live) { setPreview(html); setError(''); } }).catch((err) => { if (live) setError(err.message); });
    return () => { live = false; };
  }, [form.brand, form.name, form.subtitle, form.sku, form.mrp, form.batch, form.packedOn, form.size]);

  const print = async (event) => {
    event.preventDefault();
    setPrinting(true);
    try {
      localStorage.setItem('label-size', form.size);
      await printHtml(await printDocument(options, form.copies));
    } catch (err) { setError(err.message); }
    setPrinting(false);
  };

  const size = LABEL_SIZES[form.size];
  return <ModalShell wide eyebrow="PRODUCT LABEL" title="Print QR label" description="QR code and barcode label with your shop name, SKU and MRP. Edits here only change the label, not the product." error={error} close={close}>
    <style>{LABEL_CSS}</style>
    <form onSubmit={print} className="label-dialog">
      <div className="form-grid">
        <label className="field full-field"><span>Shop name</span><input value={form.brand} onChange={(e) => set('brand', e.target.value)} /></label>
        <label className="field full-field"><span>Product name <b>*</b></span><input required value={form.name} onChange={(e) => set('name', e.target.value)} /></label>
        <label className="field"><span>Second line <small>variant, pack, colour…</small></span><input value={form.subtitle} placeholder="e.g. Assorted" onChange={(e) => set('subtitle', e.target.value)} /></label>
        <label className="field"><span>SKU <small>goes in the barcode</small> <b>*</b></span><input required value={form.sku} onChange={(e) => set('sku', e.target.value)} /></label>
        <label className="field"><span>MRP <small>incl. of all taxes</small></span><div className="input-prefix"><i>₹</i><input type="number" min="0" step="0.01" value={form.mrp} onChange={(e) => set('mrp', e.target.value)} /></div></label>
        <label className="field"><span>Batch <small>optional</small></span><input value={form.batch} placeholder="e.g. 01" onChange={(e) => set('batch', e.target.value)} /></label>
        <label className="field"><span>Packed on <small>optional</small></span><input type="date" value={form.packedOn} onChange={(e) => set('packedOn', e.target.value)} /></label>
        <label className="field"><span>Copies <b>*</b></span><input type="number" min="1" max="500" step="1" required value={form.copies} onChange={(e) => set('copies', e.target.value)} /></label>
        <label className="field full-field"><span>Label size</span><select value={form.size} onChange={(e) => set('size', e.target.value)}>{Object.entries(LABEL_SIZES).map(([key, s]) => <option key={key} value={key}>{s.label}</option>)}</select></label>
      </div>
      <div className="label-preview-wrap">
        <span className="label-preview-title">PREVIEW · {size.w} × {size.h} mm</span>
        <div className="label-preview" dangerouslySetInnerHTML={{ __html: preview }} />
        <small>Scan the QR to see shop, product, SKU and MRP. The barcode holds the SKU only.{size.sheet ? ' Prints 21 labels per A4 page.' : ' In the print dialog choose your label printer and set margins to None.'}</small>
      </div>
      <div className="modal-footer label-footer">
        <button type="button" className="button secondary" onClick={close}>Cancel</button>
        <button type="submit" className="button primary" disabled={printing || !preview}>{printing ? <><LoaderCircle size={15} className="spinning" /> Preparing…</> : <><Printer size={15} /> Print {Math.max(1, Number(form.copies) || 1)} label{Number(form.copies) > 1 ? 's' : ''}</>}</button>
      </div>
    </form>
  </ModalShell>;
}
