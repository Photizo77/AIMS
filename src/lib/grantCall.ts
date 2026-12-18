// src/lib/grantCall.ts
// "Read the call": as soon as a grant is added with a link or a call
// document, the AIMS server's AI extracts a summary, the eligibility rules
// and the deadline, and they are saved on the grant.

import { apiEnabled, apiRequest } from '@/lib/api';
import { grantService } from '@/services/grantService';
import type { GrantCallInfo } from '@/data/grants';

export function apiExtractGrantCall(input: { url: string } | { text: string }) {
  return apiRequest<GrantCallInfo>('/ai/grants/extract-call', { method: 'POST', auth: true, body: input });
}

/** Plain text of a call document: PDF, Word (.docx) or text. */
export async function readCallDocument(file: File): Promise<string> {
  const name = file.name.toLowerCase();
  if (file.size > 15 * 1024 * 1024) throw new Error('Call documents up to 15 MB can be read.');
  if (name.endsWith('.txt') || name.endsWith('.md')) return file.text();
  if (name.endsWith('.docx')) {
    const mammoth = await import('mammoth');
    const { value } = await mammoth.extractRawText({ arrayBuffer: await file.arrayBuffer() });
    return value;
  }
  if (name.endsWith('.pdf')) {
    const pdfjs = await import('pdfjs-dist');
    pdfjs.GlobalWorkerOptions.workerSrc = new URL('pdfjs-dist/build/pdf.worker.min.mjs', import.meta.url).toString();
    const doc = await pdfjs.getDocument({ data: new Uint8Array(await file.arrayBuffer()) }).promise;
    const pages: string[] = [];
    for (let i = 1; i <= Math.min(doc.numPages, 60); i++) {
      const content = await (await doc.getPage(i)).getTextContent();
      pages.push(content.items.map((it) => ('str' in it ? it.str : '')).join(' '));
    }
    return pages.join('\n\n');
  }
  throw new Error('Attach a PDF, Word (.docx) or text file.');
}

export type ReadOutcome = { ok: true; info: GrantCallInfo } | { ok: false; error: string };

/** Extract and save on the grant. Never throws. */
export async function readCallIntoGrant(grantId: string, input: { url: string } | { text: string }, actor: string): Promise<ReadOutcome> {
  if (!apiEnabled) return { ok: false, error: 'Reading calls needs the AIMS server.' };
  grantService.setCallStatus(grantId, 'reading');
  const res = await apiExtractGrantCall(input);
  if (!res.ok) {
    grantService.setCallStatus(grantId, 'failed', res.error);
    return { ok: false, error: res.error };
  }
  grantService.setCallInfo(grantId, res.data, actor);
  return { ok: true, info: res.data };
}
