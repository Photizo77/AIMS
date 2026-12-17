// src/components/layout/SideNavBar.tsx
// Two-tone green navigation (reference design): a dark icon rail and a green
// label panel. The active item is a pill in the page colour that merges into
// the content area; the rows above and below it curve inward around it.
// The account/profile menu lives in the top bar.
import { useNavigate, useLocation } from 'react-router-dom';
import { useAuth } from '@/context/AuthContext';
import { getVisibleNavItems } from '@/config/navigation';
import { ArdhiLogo } from './ArdhiLogo';
import { cn } from '@/lib/utils';

interface SideNavBarProps {
  collapsed: boolean;
  onToggle: () => void;
  onNavigate?: () => void;
}

export function SideNavBar({ collapsed, onToggle, onNavigate }: SideNavBarProps) {
  const { user } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();

  if (!user) return null;

  const navItems = getVisibleNavItems(user.role);

  // Exactly one item active at a time
  const isActive = (href: string): boolean => {
    const [pathPart, queryPart] = href.split('?');
    if (queryPart) {
      return location.pathname === pathPart && location.search.includes(queryPart);
    }
    if (pathPart === '/dashboard') {
      return location.pathname === '/dashboard' && !location.search.includes('view=');
    }
    return location.pathname === pathPart || location.pathname.startsWith(pathPart + '/');
  };

  const activeIndex = navItems.findIndex((item) => isActive(item.href));

  return (
    <aside
      className={cn(
        'aims-side h-full flex flex-col overflow-y-auto overflow-x-hidden transition-[width] duration-300',
        collapsed ? 'w-14' : 'w-64'
      )}
    >
      {/* Header row: collapse toggle on the rail, ARDHI logo on the panel */}
      <div className="flex shrink-0 h-20">
        <div className="aims-rail w-14 shrink-0 flex items-start justify-center pt-5">
          <button
            onClick={onToggle}
            className="p-1.5 rounded-lg text-slate-800 hover:text-slate-900 hover:bg-slate-900/5 transition-colors"
            title={collapsed ? 'Expand sidebar' : 'Collapse sidebar'}
            aria-label={collapsed ? 'Expand sidebar' : 'Collapse sidebar'}
          >
            <span className="material-symbols-outlined text-[22px]">{collapsed ? 'menu' : 'menu_open'}</span>
          </button>
        </div>
        {!collapsed && (
          <div className={cn('aims-panel flex-1 flex items-center px-3 rounded-tr-[22px]', activeIndex === 0 && 'before-active')}>
            <div className="bg-white rounded-xl px-2 py-1 shadow-sm">
              <ArdhiLogo />
            </div>
          </div>
        )}
      </div>

      {/* Nav rows */}
      <nav className="flex flex-col shrink-0" aria-label="Main">
        {navItems.map((item, i) => {
          const active = i === activeIndex;
          const go = () => { navigate(item.href); onNavigate?.(); };
          return (
            <div key={item.title + item.href} className="flex h-11">
              <button
                onClick={go}
                title={item.title}
                aria-label={collapsed ? item.title : undefined}
                className={cn(
                  'aims-rail w-14 shrink-0 relative flex items-center justify-center transition-colors',
                  active ? 'text-slate-900' : 'text-slate-700 hover:text-slate-900'
                )}
              >
                {active && <span className="absolute left-0 top-2 bottom-2 w-[3px] rounded-r bg-slate-800" />}
                <span className="material-symbols-outlined text-[20px]">{item.icon}</span>
              </button>
              {!collapsed && (
                <div className={cn('aims-panel flex-1 min-w-0', active && 'pl-2', i === activeIndex - 1 && 'before-active', i === activeIndex + 1 && 'after-active')}>
                  <button
                    onClick={go}
                    className={cn(
                      'w-full h-full flex items-center px-4 text-[13px] font-semibold text-left transition-colors',
                      active ? 'aims-panel is-active' : 'text-slate-800 hover:text-slate-900 hover:bg-slate-900/5'
                    )}
                    aria-current={active ? 'page' : undefined}
                  >
                    <span className="truncate">{item.title}</span>
                  </button>
                </div>
              )}
            </div>
          );
        })}
      </nav>

      {/* Filler to the bottom of the screen */}
      <div className="flex flex-1 min-h-6">
        <div className="aims-rail w-14 shrink-0" />
        {!collapsed && (
          <div className={cn('aims-panel flex-1 rounded-br-[22px]', activeIndex === navItems.length - 1 && 'after-active')} />
        )}
      </div>
    </aside>
  );
}
