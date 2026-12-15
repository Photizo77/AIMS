// src/lib/formExport.ts
// Blank copies of AIMS forms, for printing or filling in offline.
//   downloadFormWord → an editable .doc that opens in Word / Google Docs
//   exportFormPdf    → the browser print dialog, ready to "Save as PDF"

import type { FormDefinition, FormField } from '@/config/forms';
import { downloadFile } from '@/lib/storage';

const esc = (s: string | undefined) =>
  String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

function fieldHtml(f: FormField): string {
  const label = `<div class="label">${esc(f.label)}${f.required ? ' <span class="req">*</span>' : ''}</div>`;
  if (f.options && f.options.length > 0) {
    const boxes = f.options.map((o) => `<span class="opt">&#9744; ${esc(o)}</span>`).join(' ');
    return `<div class="field">${label}<div class="opts">${boxes}</div></div>`;
  }
  const tall = f.type === 'textarea' || /signature/i.test(f.label);
  return `<div class="field">${label}<div class="line${tall ? ' tall' : ''}"></div></div>`;
}

function formHtml(form: FormDefinition): string {
  const sections = form.sections
    .map((sec) => `
      <h2>${esc(sec.title)}</h2>
      ${sec.description ? `<p class="desc">${esc(sec.description)}</p>` : ''}
      ${sec.fields.map(fieldHtml).join('')}`)
    .join('');
  return `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><title>${esc(form.code)} — ${esc(form.title)}</title>
<style>
  body { font-family: Montserrat, 'Segoe UI', Arial, sans-serif; color: #0b1c30; margin: 36px; font-size: 12px; }
  .brand { color: #0F6B3E; font-weight: 800; font-size: 11px; letter-spacing: .08em; text-transform: uppercase; }
  h1 { font-size: 20px; margin: 4px 0 2px; color: #0B4D2E; }
  .code { color: #43474f; font-size: 11px; margin-bottom: 6px; }
  .conf { color: #b45309; font-weight: 700; font-size: 11px; }
  .instr { background: #F1F4F6; padding: 10px 12px; border-radius: 8px; margin: 12px 0 18px; }
  h2 { font-size: 13px; color: #0B4D2E; background: #E3F3EA; padding: 6px 10px; border-radius: 6px; margin: 22px 0 10px; }
  .desc { color: #43474f; margin: -4px 0 10px; }
  .field { margin: 0 0 14px; page-break-inside: avoid; }
  .label { font-weight: 700; margin-bottom: 4px; }
  .req { color: #dc2626; }
  .line { border-bottom: 1px solid #94a3b8; height: 22px; }
  .line.tall { height: 64px; border: 1px solid #94a3b8; border-radius: 4px; }
  .opts { display: flex; flex-wrap: wrap; gap: 4px 18px; }
  .foot { margin-top: 28px; font-size: 10px; color: #64748b; border-top: 1px solid #e2e8f0; padding-top: 8px; }
</style></head>
<body>
  <div class="brand">ARDHI · Internal Management System</div>
  <h1>${esc(form.title)}</h1>
  <div class="code">${esc(form.code)}</div>
  ${form.confidentiality ? `<div class="conf">${esc(form.confidentiality)}</div>` : ''}
  ${form.instructions ? `<div class="instr">${esc(form.instructions)}</div>` : ''}
  ${sections}
  <div class="foot">ARDHI · Research. Advocacy. Innovation. — ${esc(form.code)}</div>
</body></html>`;
}

const fileName = (form: FormDefinition) => `${form.code} ${form.title}`.replace(/[\\/:*?"<>|]/g, '-');

/** Download an editable Word copy of the blank form */
export function downloadFormWord(form: FormDefinition): void {
  downloadFile(`${fileName(form)}.doc`, formHtml(form), 'application/msword');
}

/** Open the print dialog on the blank form so it can be saved as PDF */
export function exportFormPdf(form: FormDefinition): boolean {
  const win = window.open('', '_blank');
  if (!win) return false;
  win.document.write(formHtml(form));
  win.document.close();
  win.focus();
  setTimeout(() => win.print(), 300);
  return true;
}
