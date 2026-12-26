// Builds printable product labels (QR + Code 128 barcode) as plain HTML, so the same markup
// is used for the on-screen preview and the print job. No DOM needed.
import QRCode from 'qrcode';
import * as code128Module from 'jsbarcode/bin/barcodes/CODE128/index.js';

// CommonJS module: Vite exposes the class as a named export, Node only under `default`.
const CODE128 = code128Module.CODE128 || code128Module.default?.CODE128;

export const LABEL_SIZES = {
  '75x50': { label: '75 × 50 mm roll label', w: 75, h: 50 },
  '50x25': { label: '50 × 25 mm roll label', w: 50, h: 25 },
  a4: { label: 'A4 sticker sheet · 21 per page (63.5 × 38.1 mm)', w: 63.5, h: 38.1, sheet: true },
};

const esc = (value) => String(value ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const rupees = (value) => `₹${Number(value || 0).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
export const shortDate = (iso) => { if (!iso) return ''; const [y, m, d] = iso.split('-'); return `${d}/${m}/${y.slice(2)}`; };

export function barcodeSvg(text) {
  const encoder = new CODE128(String(text), {});
  if (!encoder.valid()) throw new Error('This SKU has characters a barcode cannot hold.');
  const bits = encoder.encode().data;
  const quiet = 8;
  let rects = '';
  for (let i = 0; i < bits.length;) {
    if (bits[i] !== '1') { i += 1; continue; }
    let run = 1; while (bits[i + run] === '1') run += 1;
    rects += `<rect x="${i + quiet}" y="0" width="${run}" height="1"/>`;
    i += run;
  }
  return `<svg class="ael-bars" viewBox="0 0 ${bits.length + quiet * 2} 1" preserveAspectRatio="none" shape-rendering="crispEdges" xmlns="http://www.w3.org/2000/svg">${rects}</svg>`;
}

const qrText = (o) => [o.brand, o.subtitle ? `${o.name} (${o.subtitle})` : o.name, `SKU: ${o.sku}`, o.mrp > 0 ? `MRP: Rs. ${Number(o.mrp).toFixed(2)} (incl. of all taxes)` : '', o.batch ? `Batch: ${o.batch}` : '', o.packedOn ? `Packed: ${shortDate(o.packedOn)}` : ''].filter(Boolean).join('\n');

// One label. `o` = { brand, name, subtitle, sku, mrp, batch, packedOn, size }
export async function labelHtml(o) {
  const size = LABEL_SIZES[o.size] || LABEL_SIZES['75x50'];
  const compact = size.h < 35;
  const scale = compact ? Math.min(size.w / 62, size.h / 36) : Math.min(size.w / 75, size.h / 50);
  const qr = await QRCode.toString(qrText(o), { type: 'svg', margin: 0, errorCorrectionLevel: 'M' });
  const meta = [o.batch ? `Batch ${esc(o.batch)}` : '', o.packedOn ? `Pkd ${shortDate(o.packedOn)}` : ''].filter(Boolean).join(' · ');
  return `<div class="ael${compact ? ' ael-compact' : ''}" style="width:${size.w}mm;height:${size.h}mm;font-size:${scale.toFixed(3)}mm">
  <div class="ael-top">
    <div class="ael-text">
      <div class="ael-brand">${esc(o.brand)}</div>
      <div class="ael-name">${esc(o.name)}</div>
      ${o.subtitle ? `<div class="ael-sub">${esc(o.subtitle)}</div>` : ''}
      ${o.mrp > 0 ? `<div class="ael-mrp">MRP ${rupees(o.mrp)}${compact ? '<small> incl. taxes</small>' : ''}</div>` : ''}
      ${!compact && o.mrp > 0 ? '<div class="ael-small">Incl. of all taxes</div>' : ''}
      ${!compact && meta ? `<div class="ael-small ael-meta">${meta}</div>` : ''}
    </div>
    <div class="ael-qr">${qr}</div>
  </div>
  <div class="ael-code">${barcodeSvg(o.sku)}</div>
  <div class="ael-sku">${esc(o.sku)}</div>
</div>`;
}

// 1em = 1mm on a full-size 75 × 50 label; smaller labels scale through font-size.
export const LABEL_CSS = `
.ael{box-sizing:border-box;padding:3em 3.5em 2.2em;background:#fff;color:#000;font-family:Arial,Helvetica,sans-serif;display:flex;flex-direction:column;overflow:hidden;-webkit-print-color-adjust:exact;print-color-adjust:exact}
.ael *{box-sizing:border-box}
.ael-top{display:flex;gap:2.5em;align-items:flex-start}
.ael-text{flex:1;min-width:0;line-height:1.2}
.ael-brand{font-size:2.4em;font-weight:700;letter-spacing:.12em;text-transform:uppercase;margin-bottom:.35em}
.ael-name{font-size:4.2em;font-weight:700;line-height:1.12;display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;overflow:hidden}
.ael-sub{font-size:3em;margin-top:.15em;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.ael-mrp{font-size:5.2em;font-weight:700;margin-top:.15em;white-space:nowrap}
.ael-mrp small{font-size:.42em;font-weight:400}
.ael-small{font-size:2.3em;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.ael-meta{font-weight:700;margin-top:.2em}
.ael-qr{width:17em;height:17em;flex-shrink:0}
.ael-qr svg{display:block;width:100%;height:100%}
.ael-code{flex:1;min-height:6em;margin-top:1.5em}
.ael-bars{display:block;width:100%;height:100%;fill:#000}
.ael-sku{font-family:'Courier New',Courier,monospace;font-weight:700;font-size:3.3em;letter-spacing:.12em;text-align:center;line-height:1.15;margin-top:.15em}
.ael-compact{padding:2.2em 2.6em 1.6em}
.ael-compact .ael-name{-webkit-line-clamp:1;display:block;white-space:nowrap;text-overflow:ellipsis}
.ael-compact .ael-qr{width:15em;height:15em}
.ael-compact .ael-code{margin-top:1em}
`;

// Full document handed to the printer: one label per page on a roll, or a 3 × 7 grid on A4.
export async function printDocument(o, copies) {
  const size = LABEL_SIZES[o.size] || LABEL_SIZES['75x50'];
  const one = await labelHtml(o);
  const count = Math.max(1, Math.min(500, Math.floor(Number(copies) || 1)));
  const labels = Array.from({ length: count }, () => one).join('');
  const pageCss = size.sheet
    ? `@page{size:A4;margin:0}.sheet{display:grid;grid-template-columns:repeat(3,63.5mm);grid-auto-rows:38.1mm;column-gap:2.5mm;padding:15.1mm 7.2mm 0;width:210mm}.sheet>.ael:nth-child(21n){break-after:page}`
    : `@page{size:${size.w}mm ${size.h}mm;margin:0}.sheet>.ael{break-after:page}.sheet>.ael:last-child{break-after:auto}`;
  return `<!doctype html><html><head><meta charset="utf-8"><title>${esc(o.sku)} labels</title><style>html,body{margin:0;padding:0;background:#fff}${LABEL_CSS}${pageCss}</style></head><body><div class="sheet">${labels}</div></body></html>`;
}
