// src/lib/sectionMap.ts
// Works out how far each section of a grant proposal has got, whether it was
// written in the Word document or in the section boxes, and where a person
// should be taken to carry on. Text AIMS filled in itself (the hints and the
// grant's own description) never counts as written.

import { PROPOSAL_SECTION_DEFS, proposalService, type GrantProposal, type WorkPlace } from '@/services/proposalService';

export type SectionState = 'ready' | 'drafting' | 'none';
export interface SectionCell { key: string; title: string; state: SectionState; where: WorkPlace }
export interface ResumePoint { key: string; where: WorkPlace; at?: string }

export const SECTION_SHORT: Record<string, string> = {
  problem: 'Problem', objectives: 'Objectives', methodology: 'Methodology', budget_narrative: 'Budget', me: 'M&E', sustainability: 'Sustainability',
};

const HEADING_MATCH: [string, RegExp][] = [
  ['me', /monitor|evaluation|\bm\s*&\s*e\b|\bmel\b/i],
  ['budget_narrative', /budget|\bcosts?\b/i],
  ['sustainability', /sustainab|exit strategy/i],
  ['objectives', /objective|\bgoals?\b|\baims?\b/i],
  ['methodology', /method|approach|activities|work ?plan|implementation/i],
  ['problem', /problem|background|context|needs? (statement|assessment)|rationale/i],
];

/** Which proposal section a document heading belongs to, if any */
export function sectionForHeading(text: string): string | null {
  const t = text.trim();
  if (!t || t.length > 90) return null;
  return HEADING_MATCH.find(([, re]) => re.test(t))?.[0] ?? null;
}

/**
 * The first heading of each section in a document. Imported Word files may use
 * Heading 1 for sections; otherwise an H1 is the proposal's title and ignored.
 */
export function sectionHeadings(root: ParentNode): { key: string; el: HTMLElement }[] {
  const pick = (sel: string) => {
    const seen = new Set<string>();
    return [...root.querySelectorAll<HTMLElement>(sel)].flatMap((el) => {
      const key = sectionForHeading(el.textContent ?? '');
      if (!key || seen.has(key)) return [];
      seen.add(key);
      return [{ key, el }];
    });
  };
  const h2 = pick('h2');
  return h2.length > 0 ? h2 : pick('h1');
}

const squash = (s: string) => s.replace(/\s+/g, ' ').trim();
const countWords = (s: string) => squash(s).split(' ').filter(Boolean).length;

/** Words written under each section heading of the Word document */
function documentText(html: string): Record<string, string> {
  const body = new DOMParser().parseFromString(html, 'text/html').body;
  const heads = sectionHeadings(body);
  const out: Record<string, string> = {};
  if (heads.length === 0) return out;
  const start = new Map(heads.map((h) => [h.el, h.key]));
  let key: string | null = null;
  const walk = (node: Node) => {
    if (node instanceof Element || node.nodeType === Node.ELEMENT_NODE) {
      const hit = start.get(node as HTMLElement);
      if (hit) { key = hit; return; }
    }
    if (node.nodeType === Node.TEXT_NODE && key) out[key] = `${out[key] ?? ''} ${node.textContent ?? ''}`;
    node.childNodes.forEach(walk);
  };
  walk(body);
  return out;
}

export function sectionCells(p: GrantProposal | undefined, grantDescription = ''): SectionCell[] {
  const doc = p?.docHtml ? documentText(p.docHtml) : {};
  const seeded = squash(grantDescription);
  return PROPOSAL_SECTION_DEFS.map((d) => {
    const own = (s: string) => {
      let t = squash(s).replace(d.hint, '');
      if (seeded) t = t.replace(seeded, '');
      return countWords(t);
    };
    const inDoc = own(doc[d.key] ?? '');
    const inBox = own(p?.sections.find((s) => s.key === d.key)?.content ?? '');
    const written = inDoc + inBox > 0;
    const where: WorkPlace = p?.touched?.[d.key]?.where ?? (inBox > 0 && inDoc === 0 ? 'sections' : 'document');
    return { key: d.key, title: d.title, where, state: !written ? 'none' : p?.ready?.[d.key] ? 'ready' : 'drafting' };
  });
}

/** Where this person should carry on: their last spot, else the latest work, else the first unfinished section */
export function resumePoint(p: GrantProposal | undefined, person: string, cells: SectionCell[]): ResumePoint {
  const mine = p?.lastWorked?.[person];
  if (mine) return mine;
  const latest = Object.entries(p?.touched ?? {}).sort((a, b) => b[1].at.localeCompare(a[1].at))[0];
  if (latest) return { key: latest[0], where: latest[1].where };
  const next = cells.find((c) => c.state === 'drafting') ?? cells.find((c) => c.state === 'none') ?? cells[0];
  return { key: next.key, where: next.where };
}

export function workLink(grantId: string, to: { key: string; where: WorkPlace }): string {
  return `/grants/${encodeURIComponent(grantId)}?write=${to.where}&section=${to.key}`;
}

/** Everything the map needs for one grant (reads only; never creates a proposal) */
export function proposalProgress(grantId: string, person: string, grantDescription?: string) {
  const p = proposalService.peekProposal(grantId);
  const cells = sectionCells(p, grantDescription);
  return { cells, resume: resumePoint(p, person, cells), last: p?.lastWorked?.[person] };
}
