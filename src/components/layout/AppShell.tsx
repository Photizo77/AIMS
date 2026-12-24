// src/components/layout/AppShell.tsx
import { useEffect, useState } from 'react';
import { Outlet, useLocation } from 'react-router-dom';
import { ErrorBoundary } from '@/components/ErrorBoundary';
import { TopNavBar } from './TopNavBar';
import { SideNavBar } from './SideNavBar';
import { Toaster } from '@/components/ui/Toaster';
import { GrantsAssistant } from '@/components/grants/GrantsAssistant';
import { FlagForEDModal } from '@/components/grants/FlagForEDModal';
import { FormLibraryModal } from '@/components/forms/FormLibraryModal';
import { EmployeeOnboardingModal } from '@/components/hr/EmployeeOnboardingForm';
import { GlobalSearch } from '@/components/layout/GlobalSearch';
import { cn } from '@/lib/utils';
import { armFlashSync, flashAllSystemData } from '@/lib/storage';

export function AppShell() {
  const location = useLocation();
  // Each page opens at its top, not where the last page was scrolled to.
  useEffect(() => { window.scrollTo(0, 0); }, [location.pathname]);
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [collapsed, setCollapsed] = useState(() => localStorage.getItem('sidebar-collapsed') === 'true');
  useEffect(() => { localStorage.setItem('sidebar-collapsed', String(collapsed)); }, [collapsed]);

  // Boot-time wiring: cross-tab flash sync, a browser-console flash hook and a
  // ?flash=1 URL trigger so the reset can run straight from any browser.
  useEffect(() => {
    // Expose window.aimsFlash() for console / automation use in the browser
    (window as unknown as { aimsFlash?: () => void }).aimsFlash = () => {
      flashAllSystemData();
      window.location.reload();
    };

    // URL trigger: append ?flash=1 to flash from the address bar
    const params = new URLSearchParams(window.location.search);
    if (params.get('flash') === '1') {
      window.history.replaceState({}, '', window.location.pathname);
      flashAllSystemData();
      window.location.reload();
      return;
    }

    // Any other open AIMS tab flashes → wipe this tab too and reload together
    armFlashSync();
  }, []);

  return (
    <div className="min-h-screen bg-[var(--aims-page)]">
      <TopNavBar sidebarCollapsed={collapsed} onMenu={() => setSidebarOpen(true)} />

      <div className="hidden md:block fixed left-0 top-0 h-screen z-30">
        <SideNavBar collapsed={collapsed} onToggle={() => setCollapsed((c) => !c)} />
      </div>

      {sidebarOpen && (
        <>
          <div
            className="fixed inset-0 z-50 bg-black/30 md:hidden"
            onClick={() => setSidebarOpen(false)}
          />
          <div className="md:hidden fixed left-0 top-0 h-screen z-[60]">
            <SideNavBar collapsed={false} onToggle={() => setSidebarOpen(false)} onNavigate={() => setSidebarOpen(false)} />
          </div>
        </>
      )}

      <main className={cn('pt-16 min-h-screen transition-[padding] duration-300', collapsed ? 'md:pl-14' : 'md:pl-64')}>
        <div className="p-6 max-w-[1440px] mx-auto">
          <ErrorBoundary resetKey={location.pathname}>
            <Outlet />
          </ErrorBoundary>
        </div>
      </main>

      <Toaster />

      {/* Floating ARDHI Grants Assistant — available on every page */}
      <GrantsAssistant />

      {/* Flag-for-ED modal — available on every page (CD capability) */}
      <FlagForEDModal />

      {/* ARDHI Forms Library modal — opens any form in context */}
      <FormLibraryModal />

      {/* ARDHI Employee Information Form — HR adds employee data (onboarding) */}
      <EmployeeOnboardingModal />

      {/* Global search (Ctrl+K) */}
      <GlobalSearch />
    </div>
  );
}