// src/services/proposalService.ts
// ============================================================
// AIMS — Grant Proposal Workspace (persisted)
// Sectioned proposal editor with autosave and versioning, one per grant.
// ============================================================

import { loadJSON, saveJSON, STORAGE_KEYS, onStoreReplaced } from '@/lib/storage';
import { grantService } from './grantService';

export interface ProposalSection { key: string; title: string; content: string; }
export interface ProposalVersion { v: number; savedAt: string; sections: ProposalSection[]; }
export interface ProposalDocVersion { v: number; savedAt: string; savedBy: string; html: string; }
/** Where a section was written: the Word document or the section boxes */
export type WorkPlace = 'document' | 'sections';
export interface GrantProposal {
  grantId: string; sections: ProposalSection[]; versions: ProposalVersion[]; updatedAt: string;
  /** The Word-style proposal document (sanitised HTML), drafted in AIMS */
  docHtml?: string; docUpdatedAt?: string; docUpdatedBy?: string; docVersions?: ProposalDocVersion[];
  /** Sections the writer marked ready */
  ready?: Record<string, boolean>;
  /** Last time each section was worked on, and where */
  touched?: Record<string, { where: WorkPlace; at: string; by: string }>;
  /** Each person's last spot, by name, so AIMS can take them back to it */
  lastWorked?: Record<string, { key: string; where: WorkPlace; at: string }>;
}

export const PROPOSAL_SECTION_DEFS: { key: string; title: string; hint: string }[] = [
  { key: 'problem', title: 'Problem Statement', hint: 'The challenge, who it affects, and why it matters.' },
  { key: 'objectives', title: 'Objectives', hint: 'Overall goal and specific, measurable objectives.' },
  { key: 'methodology', title: 'Methodology', hint: 'Approach, activities, partners and delivery model.' },
  { key: 'budget_narrative', title: 'Budget Narrative', hint: 'Justify each budget line and how costs were estimated.' },
  { key: 'me', title: 'Monitoring & Evaluation', hint: 'Indicators, targets, data collection and learning.' },
  { key: 'sustainability', title: 'Sustainability', hint: 'How results continue after the grant ends (5 dimensions).' },
];

const persisted = loadJSON<Record<string, GrantProposal> | null>(STORAGE_KEYS.proposals, null);
let proposals: Record<string, GrantProposal> = persisted ?? {};
// Sync replaced the saved copy (a pull or an automatic merge): reload it.
onStoreReplaced(STORAGE_KEYS.proposals, () => { const fresh = loadJSON<Record<string, GrantProposal> | null>(STORAGE_KEYS.proposals, null); if (fresh && typeof fresh === 'object') proposals = fresh; });

function persist(): void {
  saveJSON(STORAGE_KEYS.proposals, proposals);
}

function noteWork(p: GrantProposal, key: string, where: WorkPlace, by: string): void {
  const at = new Date().toISOString();
  p.touched = { ...p.touched, [key]: { where, at, by } };
  p.lastWorked = { ...p.lastWorked, [by]: { key, where, at } };
}

function seedFromGrant(grantId: string): GrantProposal {
  const g = grantService.getGrantById(grantId);
  const intro = g?.description ?? '';
  const proposal: GrantProposal = {
    grantId,
    sections: PROPOSAL_SECTION_DEFS.map((d) => ({
      key: d.key,
      title: d.title,
      content: d.key === 'problem' && intro ? intro : '',
    })),
    versions: [],
    updatedAt: new Date().toISOString(),
  };
  proposals[grantId] = proposal;
  persist();
  return proposal;
}

export const proposalService = {
  /** Read without creating one (dashboards) */
  peekProposal(grantId: string): GrantProposal | undefined {
    return proposals[grantId];
  },
  setReady(grantId: string, key: string, ready: boolean): void {
    const proposal = this.getProposal(grantId);
    proposal.ready = { ...proposal.ready, [key]: ready };
    proposal.updatedAt = new Date().toISOString();
    persist();
  },
  getProposal(grantId: string): GrantProposal {
    return proposals[grantId] ?? seedFromGrant(grantId);
  },
  getSection(grantId: string, key: string): ProposalSection | undefined {
    return this.getProposal(grantId).sections.find((s) => s.key === key);
  },
  updateSection(grantId: string, key: string, content: string, by?: string): GrantProposal {
    const proposal = this.getProposal(grantId);
    proposal.sections = proposal.sections.map((s) => (s.key === key ? { ...s, content } : s));
    if (by) noteWork(proposal, key, 'sections', by);
    proposal.updatedAt = new Date().toISOString();
    persist();
    return proposal;
  },
  saveVersion(grantId: string): ProposalVersion {
    const proposal = this.getProposal(grantId);
    const v = (proposal.versions[proposal.versions.length - 1]?.v ?? 0) + 1;
    const version: ProposalVersion = { v, savedAt: new Date().toISOString(), sections: proposal.sections.map((s) => ({ ...s })) };
    proposal.versions = [...proposal.versions, version];
    persist();
    return version;
  },
  restoreVersion(grantId: string, v: number): GrantProposal {
    const proposal = this.getProposal(grantId);
    const version = proposal.versions.find((x) => x.v === v);
    if (version) {
      proposal.sections = version.sections.map((s) => ({ ...s }));
      proposal.updatedAt = new Date().toISOString();
      persist();
    }
    return proposal;
  },
  saveDocument(grantId: string, html: string, by: string, workedOn?: string | null): GrantProposal {
    const proposal = this.getProposal(grantId);
    proposal.docHtml = html;
    if (workedOn) noteWork(proposal, workedOn, 'document', by);
    proposal.docUpdatedAt = new Date().toISOString();
    proposal.docUpdatedBy = by;
    proposal.updatedAt = proposal.docUpdatedAt;
    persist();
    return proposal;
  },
  snapshotDocument(grantId: string, by: string): ProposalDocVersion | undefined {
    const proposal = this.getProposal(grantId);
    if (!proposal.docHtml) return undefined;
    const list = proposal.docVersions ?? [];
    const version: ProposalDocVersion = { v: (list[list.length - 1]?.v ?? 0) + 1, savedAt: new Date().toISOString(), savedBy: by, html: proposal.docHtml };
    proposal.docVersions = [...list, version].slice(-20); // keep the last 20
    persist();
    return version;
  },
  latestVersion(grantId: string): ProposalVersion | undefined {
    const proposal = this.getProposal(grantId);
    return proposal.versions[proposal.versions.length - 1];
  },
};
