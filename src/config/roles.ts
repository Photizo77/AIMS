// src/config/roles.ts
import type { Role } from '@/types';

export const ROLE_LABELS: Record<Role, string> = {
  CD: 'Country Director',
  ED: 'Executive Director',
  SYS_ADMIN: 'System Administrator',
  COMPANY_ADMIN: 'Company Administrator',
  FINANCE: 'Finance Officer',
  GRANTS_MANAGER: 'Grants Manager (Team Lead)',
  GRANT_WRITER: 'Grant Writer',
  INNOVATOR: 'Innovator / Developer',
  HEAD_OF_INNOVATIONS: 'Head of Innovations',
};

export const ROLE_HIERARCHY: Record<Role, number> = {
  CD: 100,
  ED: 95,
  SYS_ADMIN: 90,
  COMPANY_ADMIN: 80,
  FINANCE: 70,
  GRANTS_MANAGER: 65,
  HEAD_OF_INNOVATIONS: 60,
  GRANT_WRITER: 50,
  INNOVATOR: 40,
};

// Module access map: which roles can access which modules
const MODULE_ACCESS: Record<string, Role[]> = {
  dashboard: ['CD', 'ED', 'SYS_ADMIN', 'COMPANY_ADMIN', 'FINANCE', 'GRANTS_MANAGER', 'GRANT_WRITER', 'INNOVATOR', 'HEAD_OF_INNOVATIONS'],
  feed: ['CD', 'ED', 'SYS_ADMIN', 'COMPANY_ADMIN', 'FINANCE', 'GRANTS_MANAGER', 'GRANT_WRITER', 'INNOVATOR', 'HEAD_OF_INNOVATIONS'],
  attendance: ['CD', 'ED', 'SYS_ADMIN', 'COMPANY_ADMIN', 'FINANCE', 'GRANTS_MANAGER', 'GRANT_WRITER', 'INNOVATOR', 'HEAD_OF_INNOVATIONS'],
  hr_admin: ['CD', 'ED', 'SYS_ADMIN', 'COMPANY_ADMIN'],
  grants: ['CD', 'ED', 'SYS_ADMIN', 'COMPANY_ADMIN', 'GRANTS_MANAGER', 'GRANT_WRITER'],
  innovations: ['CD', 'ED', 'SYS_ADMIN', 'COMPANY_ADMIN', 'INNOVATOR', 'HEAD_OF_INNOVATIONS'],
  finance: ['CD', 'ED', 'SYS_ADMIN', 'FINANCE'],
  procurement: ['CD', 'ED', 'SYS_ADMIN', 'FINANCE'],
  approvals: ['CD', 'ED', 'FINANCE'],
  documents: ['CD', 'ED', 'SYS_ADMIN', 'COMPANY_ADMIN', 'FINANCE', 'GRANTS_MANAGER', 'GRANT_WRITER', 'INNOVATOR', 'HEAD_OF_INNOVATIONS'],
  knowledge: ['CD', 'ED', 'SYS_ADMIN', 'COMPANY_ADMIN', 'FINANCE', 'GRANTS_MANAGER', 'GRANT_WRITER', 'INNOVATOR', 'HEAD_OF_INNOVATIONS'],
  research: ['CD', 'ED', 'SYS_ADMIN', 'COMPANY_ADMIN', 'FINANCE', 'GRANTS_MANAGER', 'GRANT_WRITER', 'INNOVATOR', 'HEAD_OF_INNOVATIONS'],
  forms: ['CD', 'ED', 'SYS_ADMIN', 'COMPANY_ADMIN', 'FINANCE', 'GRANTS_MANAGER', 'GRANT_WRITER', 'INNOVATOR', 'HEAD_OF_INNOVATIONS'],
  inventory: ['CD', 'ED', 'SYS_ADMIN', 'COMPANY_ADMIN'],
  calendar: ['CD', 'ED', 'SYS_ADMIN', 'COMPANY_ADMIN', 'FINANCE', 'GRANTS_MANAGER', 'GRANT_WRITER', 'INNOVATOR', 'HEAD_OF_INNOVATIONS'],
  reports: ['CD', 'ED', 'SYS_ADMIN', 'COMPANY_ADMIN', 'FINANCE'],
  crm: ['CD', 'ED', 'SYS_ADMIN', 'COMPANY_ADMIN'],
  analytics: ['CD', 'ED', 'SYS_ADMIN', 'COMPANY_ADMIN', 'FINANCE', 'GRANTS_MANAGER', 'GRANT_WRITER', 'INNOVATOR', 'HEAD_OF_INNOVATIONS'],
  rbac: ['SYS_ADMIN'],
  settings: ['CD', 'ED', 'SYS_ADMIN', 'COMPANY_ADMIN', 'FINANCE', 'GRANTS_MANAGER', 'GRANT_WRITER', 'INNOVATOR', 'HEAD_OF_INNOVATIONS'],
};

/** Union of all module keys used for route protection */
export type ModuleKey = keyof typeof MODULE_ACCESS;

/** Every module key in the system (used by the System Administrator sweep) */
export const ALL_MODULES: string[] = Object.keys(MODULE_ACCESS);

/**
 * Check if a role has access to a specific module.
 * The System Administrator is the technical owner of the platform and has
 * access to EVERY part of the system — including modules that are otherwise
 * restricted to specific business roles.
 */
export function hasModuleAccess(role: Role, module: string): boolean {
  if (role === 'SYS_ADMIN') return true;
  const allowedRoles = MODULE_ACCESS[module];
  if (!allowedRoles) return false;
  return allowedRoles.includes(role);
}
/**
 * Innovation leads run the innovation team: allocate tasks, review proposals
 * and manage any project. The Head of Innovations role, and the System
 * Administrator (who has every right in AIMS).
 */
export function isInnovationLead(role: Role): boolean {
  return role === 'HEAD_OF_INNOVATIONS' || role === 'SYS_ADMIN';
}

/**
 * The title to show for a person. Gloria Atare holds two roles on one
 * account: System Administrator (her access) and Head of Innovations (she
 * leads the innovation team). A System Administrator in the Innovations
 * department is shown with both.
 */
export function displayTitle(p: { role: Role; department?: string | null }): string {
  if (p.role === 'SYS_ADMIN' && /innovation/i.test(p.department ?? '')) return 'Head of Innovations & System Administrator';
  return ROLE_LABELS[p.role] ?? p.role;
}
