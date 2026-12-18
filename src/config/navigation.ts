// src/config/navigation.ts
import type { NavItem, Role } from '@/types';

const CD_NAV_ITEMS: NavItem[] = [
  { title: 'Dashboard', href: '/dashboard', icon: 'dashboard', roles: ['CD'] },
  { title: 'Grants', href: '/grants', icon: 'volunteer_activism', roles: ['CD'] },
  { title: 'Approvals (Read-only)', href: '/approvals?view=readonly', icon: 'visibility', roles: ['CD'] },
  { title: 'Finance & Procurement', href: '/finance', icon: 'account_balance', roles: ['CD'] },
  { title: 'Attendance', href: '/attendance', icon: 'schedule', roles: ['CD'] },
  { title: 'HR & Admin Summary', href: '/hr', icon: 'people', roles: ['CD'] },
  { title: 'Innovations & Tasks', href: '/innovations', icon: 'lightbulb', roles: ['CD'] },
  { title: 'Documents', href: '/documents', icon: 'folder', roles: ['CD'] },
  { title: 'Inventory', href: '/inventory', icon: 'inventory_2', roles: ['CD'] },
  { title: 'Feed', href: '/feed', icon: 'feed', roles: ['CD'] },
  { title: 'Email', href: '/email', icon: 'mail', roles: ['CD'] },
  { title: 'Calendar', href: '/calendar', icon: 'calendar_month', roles: ['CD'] },
  { title: 'Reports', href: '/reports', icon: 'summarize', roles: ['CD'] },
  { title: 'My Account', href: '/settings', icon: 'account_circle', roles: ['CD'] },
];

const ED_NAV_ITEMS: NavItem[] = [
  { title: 'Dashboard', href: '/dashboard', icon: 'dashboard', roles: ['ED'] },
  { title: 'Grants', href: '/grants', icon: 'volunteer_activism', roles: ['ED'] },
  { title: 'Approvals Queue', href: '/approvals', icon: 'approval', roles: ['ED'] },
  { title: 'Finance & Procurement', href: '/dashboard?view=finance', icon: 'account_balance', roles: ['ED'] },
  { title: 'Attendance', href: '/attendance', icon: 'schedule', roles: ['ED'] },
  { title: 'HR & People Management', href: '/hr', icon: 'people', roles: ['ED'] },
  { title: 'Innovations & Tasks', href: '/dashboard?view=innovations', icon: 'lightbulb', roles: ['ED'] },
  { title: 'Inventory', href: '/inventory', icon: 'inventory_2', roles: ['ED'] },
  { title: 'Documents', href: '/documents', icon: 'folder', roles: ['ED'] },
  { title: 'Feed', href: '/feed', icon: 'feed', roles: ['ED'] },
  { title: 'Email', href: '/email', icon: 'mail', roles: ['ED'] },
  { title: 'Calendar', href: '/calendar', icon: 'calendar_month', roles: ['ED'] },
  { title: 'Reports', href: '/reports', icon: 'summarize', roles: ['ED'] },
  { title: 'My Account', href: '/settings', icon: 'account_circle', roles: ['ED'] },
];

const COMPANY_ADMIN_NAV_ITEMS: NavItem[] = [
  { title: 'Dashboard', href: '/dashboard', icon: 'dashboard', roles: ['COMPANY_ADMIN'] },
  { title: 'User Management', href: '/user-management', icon: 'manage_accounts', roles: ['COMPANY_ADMIN'] },
  { title: 'Attendance', href: '/attendance', icon: 'schedule', roles: ['COMPANY_ADMIN'] },
  { title: 'HR & People Management', href: '/hr', icon: 'people', roles: ['COMPANY_ADMIN'] },
  { title: 'Inventory Management', href: '/inventory', icon: 'inventory_2', roles: ['COMPANY_ADMIN'] },
  { title: 'Documents', href: '/documents', icon: 'folder', roles: ['COMPANY_ADMIN'] },
  { title: 'Feed', href: '/feed', icon: 'feed', roles: ['COMPANY_ADMIN'] },
  { title: 'Email', href: '/email', icon: 'mail', roles: ['COMPANY_ADMIN'] },
  { title: 'My Account', href: '/settings', icon: 'account_circle', roles: ['COMPANY_ADMIN'] },
];

// The System Administrator owns the platform and can reach EVERY module.
const SYS_ADMIN_NAV_ITEMS: NavItem[] = [
  { title: 'Dashboard', href: '/dashboard', icon: 'dashboard', roles: ['SYS_ADMIN'] },
  { title: 'User Management', href: '/user-management', icon: 'manage_accounts', roles: ['SYS_ADMIN'] },
  { title: 'HR & People', href: '/hr', icon: 'people', roles: ['SYS_ADMIN'] },
  { title: 'Attendance', href: '/attendance', icon: 'schedule', roles: ['SYS_ADMIN'] },
  { title: 'Finance', href: '/finance', icon: 'account_balance', roles: ['SYS_ADMIN'] },
  { title: 'Requisition Queue', href: '/approvals', icon: 'approval', roles: ['SYS_ADMIN'] },
  { title: 'Procurement', href: '/procurement', icon: 'local_shipping', roles: ['SYS_ADMIN'] },
  { title: 'Grants', href: '/grants', icon: 'volunteer_activism', roles: ['SYS_ADMIN'] },
  { title: 'Innovations & Tasks', href: '/innovations', icon: 'lightbulb', roles: ['SYS_ADMIN'] },
  { title: 'Inventory', href: '/inventory', icon: 'inventory_2', roles: ['SYS_ADMIN'] },
  { title: 'Documents', href: '/documents', icon: 'folder', roles: ['SYS_ADMIN'] },
  { title: 'Knowledge Base', href: '/knowledge', icon: 'menu_book', roles: ['SYS_ADMIN'] },
  { title: 'Research', href: '/research', icon: 'science', roles: ['SYS_ADMIN'] },
  { title: 'CRM', href: '/crm', icon: 'handshake', roles: ['SYS_ADMIN'] },
  { title: 'Forms Library', href: '/forms', icon: 'description', roles: ['SYS_ADMIN'] },
  { title: 'Reports', href: '/reports', icon: 'summarize', roles: ['SYS_ADMIN'] },
  { title: 'Analytics & Telemetry', href: '/analytics', icon: 'monitoring', roles: ['SYS_ADMIN'] },
  { title: 'Roles & Audit', href: '/rbac', icon: 'admin_panel_settings', roles: ['SYS_ADMIN'] },
  { title: 'Calendar', href: '/calendar', icon: 'calendar_month', roles: ['SYS_ADMIN'] },
  { title: 'Feed', href: '/feed', icon: 'feed', roles: ['SYS_ADMIN'] },
  { title: 'Email', href: '/email', icon: 'mail', roles: ['SYS_ADMIN'] },
  { title: 'AI Assistant', href: '/ai-assistant', icon: 'smart_toy', roles: ['SYS_ADMIN'] },
  { title: 'My Account', href: '/settings', icon: 'account_circle', roles: ['SYS_ADMIN'] },
];

const FINANCE_NAV_ITEMS: NavItem[] = [
  { title: 'Dashboard', href: '/dashboard', icon: 'dashboard', roles: ['FINANCE'] },
  { title: 'Records', href: '/finance', icon: 'receipt_long', roles: ['FINANCE'] },
  { title: 'Grants & donors', href: '/finance?tab=funds', icon: 'volunteer_activism', roles: ['FINANCE'] },
  { title: 'Requisitions', href: '/approvals', icon: 'request_quote', roles: ['FINANCE'] },
  { title: 'Procurement', href: '/procurement', icon: 'local_shipping', roles: ['FINANCE'] },
  { title: 'Reports', href: '/reports', icon: 'summarize', roles: ['FINANCE'] },
  { title: 'My Attendance', href: '/attendance', icon: 'schedule', roles: ['FINANCE'] },
  { title: 'Feed', href: '/feed', icon: 'feed', roles: ['FINANCE'] },
  { title: 'Email', href: '/email', icon: 'mail', roles: ['FINANCE'] },
  { title: 'My Account', href: '/settings', icon: 'account_circle', roles: ['FINANCE'] },
];

const GRANT_WRITER_NAV_ITEMS: NavItem[] = [
  { title: 'Dashboard', href: '/dashboard', icon: 'dashboard', roles: ['GRANT_WRITER', 'GRANTS_MANAGER'] },
  { title: 'Grants', href: '/grants', icon: 'volunteer_activism', roles: ['GRANT_WRITER', 'GRANTS_MANAGER'] },
  { title: 'AI Assistant', href: '/ai-assistant', icon: 'smart_toy', roles: ['GRANT_WRITER', 'GRANTS_MANAGER'] },
  { title: 'My Attendance', href: '/attendance', icon: 'schedule', roles: ['GRANT_WRITER', 'GRANTS_MANAGER'] },
  { title: 'Calendar', href: '/calendar', icon: 'calendar_month', roles: ['GRANT_WRITER', 'GRANTS_MANAGER'] },
  { title: 'Feed', href: '/feed', icon: 'feed', roles: ['GRANT_WRITER', 'GRANTS_MANAGER'] },
  { title: 'Email', href: '/email', icon: 'mail', roles: ['GRANT_WRITER', 'GRANTS_MANAGER'] },
  { title: 'My Account', href: '/settings', icon: 'account_circle', roles: ['GRANT_WRITER', 'GRANTS_MANAGER'] },
];

const INNOVATOR_NAV_ITEMS: NavItem[] = [
  { title: 'Dashboard', href: '/dashboard', icon: 'dashboard', roles: ['INNOVATOR'] },
  { title: 'Innovations & Tasks', href: '/innovations', icon: 'lightbulb', roles: ['INNOVATOR'] },
  { title: 'My Attendance', href: '/attendance', icon: 'schedule', roles: ['INNOVATOR'] },
  { title: 'Calendar', href: '/calendar', icon: 'calendar_month', roles: ['INNOVATOR'] },
  { title: 'Feed', href: '/feed', icon: 'feed', roles: ['INNOVATOR'] },
  { title: 'Email', href: '/email', icon: 'mail', roles: ['INNOVATOR'] },
  { title: 'My Account', href: '/settings', icon: 'account_circle', roles: ['INNOVATOR'] },
];

const HEAD_OF_INNOVATIONS_NAV_ITEMS: NavItem[] = [
  { title: 'Dashboard', href: '/dashboard', icon: 'dashboard', roles: ['HEAD_OF_INNOVATIONS'] },
  { title: 'Innovations & Tasks', href: '/innovations', icon: 'lightbulb', roles: ['HEAD_OF_INNOVATIONS'] },
  { title: 'Documents', href: '/documents', icon: 'folder', roles: ['HEAD_OF_INNOVATIONS'] },
  { title: 'Research', href: '/research', icon: 'science', roles: ['HEAD_OF_INNOVATIONS'] },
  { title: 'My Attendance', href: '/attendance', icon: 'schedule', roles: ['HEAD_OF_INNOVATIONS'] },
  { title: 'Calendar', href: '/calendar', icon: 'calendar_month', roles: ['HEAD_OF_INNOVATIONS'] },
  { title: 'Feed', href: '/feed', icon: 'feed', roles: ['HEAD_OF_INNOVATIONS'] },
  { title: 'Email', href: '/email', icon: 'mail', roles: ['HEAD_OF_INNOVATIONS'] },
  { title: 'AI Assistant', href: '/ai-assistant', icon: 'smart_toy', roles: ['HEAD_OF_INNOVATIONS'] },
  { title: 'My Account', href: '/settings', icon: 'account_circle', roles: ['HEAD_OF_INNOVATIONS'] },
];

export const NAV_ITEMS: NavItem[] = [
  ...CD_NAV_ITEMS, ...ED_NAV_ITEMS, ...COMPANY_ADMIN_NAV_ITEMS, ...SYS_ADMIN_NAV_ITEMS,
  ...FINANCE_NAV_ITEMS, ...GRANT_WRITER_NAV_ITEMS, ...INNOVATOR_NAV_ITEMS, ...HEAD_OF_INNOVATIONS_NAV_ITEMS,
];

export function getVisibleNavItems(userRole: Role): NavItem[] {
  if (userRole === 'CD') return CD_NAV_ITEMS;
  if (userRole === 'ED') return ED_NAV_ITEMS;
  if (userRole === 'COMPANY_ADMIN') return COMPANY_ADMIN_NAV_ITEMS;
  if (userRole === 'SYS_ADMIN') return SYS_ADMIN_NAV_ITEMS;
  if (userRole === 'FINANCE') return FINANCE_NAV_ITEMS;
  if (userRole === 'GRANT_WRITER' || userRole === 'GRANTS_MANAGER') return GRANT_WRITER_NAV_ITEMS;
  if (userRole === 'INNOVATOR') return INNOVATOR_NAV_ITEMS;
  if (userRole === 'HEAD_OF_INNOVATIONS') return HEAD_OF_INNOVATIONS_NAV_ITEMS;
  return [];
}

/**
 * Role-aware landing page after login (single source of truth):
 * CD/ED → Executive dashboard · FINANCE → Cash flow analytics ·
 * GRANTS roles → Grants pipeline · INNOVATOR → Tasks workspace ·
 * SYS_ADMIN → Telemetry dashboard · COMPANY_ADMIN → User management.
 */
export function roleLanding(role: Role): string {
  switch (role) {
    case 'FINANCE': return '/finance';
    case 'GRANT_WRITER':
    case 'GRANTS_MANAGER': return '/grants';
    case 'INNOVATOR': return '/innovations';
    case 'COMPANY_ADMIN': return '/user-management';
    default: return '/dashboard'; // CD, ED, SYS_ADMIN and fallback
  }
}