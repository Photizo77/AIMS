// src/components/layout/TopNavBar.tsx
import { useState, useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import { ArdhiLogo } from './ArdhiLogo';
import { NotificationBell } from './NotificationBell';
import { EmailBell } from './EmailBell';
import { CheckInButton } from './CheckInButton';
import { useAuth } from '@/context/AuthContext';
import { cn } from '@/lib/utils';

interface TopNavBarProps {
  /** Left offset on desktop so the bar starts beside the sidebar */
  sidebarCollapsed: boolean;
  onMenu: () => void;
}

export function TopNavBar({ sidebarCollapsed, onMenu }: TopNavBarProps) {
  const navigate = useNavigate();
  const { user, logout } = useAuth();
  const [showMenu, setShowMenu] = useState(false);
  const [imgError, setImgError] = useState(false);

  // A new picture saved on My Account gets a fresh chance to load
  useEffect(() => { setImgError(false); }, [user?.avatarUrl]);

  const handleLogout = () => { logout(); navigate('/login', { replace: true }); };

  return (
    <header
      className={cn(
        'fixed top-0 right-0 left-0 h-16 z-40 flex items-center gap-3 px-3 sm:px-6 transition-[left] duration-300',
        'bg-[var(--aims-page)]',
        sidebarCollapsed ? 'md:left-14' : 'md:left-64'
      )}
    >
      <button
        className="md:hidden p-2 rounded-lg text-slate-700 hover:bg-white transition-colors"
        onClick={onMenu}
        aria-label="Open menu"
      >
        <span className="material-symbols-outlined text-[24px]">menu</span>
      </button>
      <div className="md:hidden shrink-0"><ArdhiLogo /></div>

      {/* Search pill — opens the global search (also Ctrl+K) */}
      <button
        onClick={() => window.dispatchEvent(new Event('aims:open-search'))}
        className="hidden sm:flex items-center justify-between gap-3 w-56 lg:w-72 h-9 pl-4 pr-3 rounded-full bg-white text-slate-400 text-xs shadow-sm hover:shadow transition-shadow"
      >
        <span>Search</span>
        <span className="flex items-center gap-1">
          <kbd className="hidden lg:inline text-[10px] font-semibold text-slate-400 border border-slate-200 rounded px-1">Ctrl K</kbd>
          <span className="material-symbols-outlined text-[18px] text-slate-500">search</span>
        </span>
      </button>

      <div className="flex-1 hidden xl:flex justify-center">
        <span className="text-sm font-bold tracking-wide text-aims-green whitespace-nowrap text-center px-2">
          ARDHI INTERNAL MANAGEMENT SYSTEM
        </span>
      </div>

      <div className="shrink-0 flex items-center gap-1 sm:gap-2 ml-auto">
        <button
          onClick={() => navigate('/forms')}
          title="Forms Library"
          className="flex items-center gap-1 px-2.5 sm:px-3 py-2 rounded-full text-slate-600 hover:bg-white hover:text-aims-green transition-colors"
        >
          <span className="material-symbols-outlined text-[20px]">description</span>
          <span className="hidden md:block text-xs font-bold">Forms</span>
        </button>
        <CheckInButton />
        <div className="hidden sm:block w-px h-6 bg-slate-300 mx-1" />
        <NotificationBell />
        <EmailBell />
        {user && (
          <div className="relative flex items-center gap-2 ml-1 pl-2 sm:pl-3 border-l border-slate-300">
            <button onClick={() => setShowMenu(!showMenu)} className="flex items-center gap-1 sm:gap-2 focus:outline-none">
              {user.avatarUrl && !imgError ? (
                <img src={user.avatarUrl} alt={user.name} className="w-9 h-9 rounded-full ring-2 ring-white object-cover" onError={() => setImgError(true)} />
              ) : (
                <div className="w-9 h-9 rounded-full bg-aims-green ring-2 ring-white flex items-center justify-center text-white text-sm font-bold">{user.name.charAt(0)}</div>
              )}
              <div className="hidden lg:block text-left">
                <p className="text-sm font-semibold text-slate-900 leading-tight">{user.name}</p>
                <p className="text-[10px] font-medium text-slate-500 leading-tight">{user.role.replace('_', ' ')}</p>
              </div>
              <span className="hidden lg:block material-symbols-outlined text-[18px] text-slate-500">expand_more</span>
            </button>
            {showMenu && (
              <>
                <div className="fixed inset-0 z-10" onClick={() => setShowMenu(false)} />
                <div className="absolute right-0 top-full mt-2 w-48 bg-white rounded-xl shadow-lg z-20 overflow-hidden">
                  <button onClick={() => { navigate('/settings'); setShowMenu(false); }} className="w-full text-left px-4 py-3 text-sm font-semibold text-slate-700 hover:bg-slate-50 flex items-center gap-2">
                    <span className="material-symbols-outlined text-[18px]">account_circle</span>Profile
                  </button>
                  <button onClick={handleLogout} className="w-full text-left px-4 py-2.5 text-sm font-semibold text-red-600 hover:bg-red-50 flex items-center gap-2 border-t border-slate-100">
                    <span className="material-symbols-outlined text-[18px]">logout</span>Sign Out
                  </button>
                </div>
              </>
            )}
          </div>
        )}
      </div>
    </header>
  );
}
