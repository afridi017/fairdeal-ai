import React, { useState } from 'react';
import {
  Activity,
  Database,
  FileSearch,
  LayoutDashboard,
  ListChecks,
  Menu,
  Settings,
  ShieldCheck,
  X,
} from 'lucide-react';

export type NavPage =
  | 'overview'
  | 'disputes'
  | 'workspace'
  | 'evidence'
  | 'audit'
  | 'settings';

const NAV_ITEMS: Array<{
  id: NavPage;
  label: string;
  icon: React.ComponentType<{ className?: string }>;
}> = [
  { id: 'overview', label: 'Overview', icon: LayoutDashboard },
  { id: 'disputes', label: 'Disputes', icon: ListChecks },
  { id: 'workspace', label: 'Investigation', icon: FileSearch },
  { id: 'evidence', label: 'Evidence Explorer', icon: Database },
  { id: 'audit', label: 'Activity Logs', icon: Activity },
  { id: 'settings', label: 'Settings', icon: Settings },
];

export function SidebarLayout({
  activePage,
  selectedCaseId,
  onNavigate,
  headerAction,
  children,
}: {
  activePage: NavPage;
  selectedCaseId: string | null;
  onNavigate: (page: NavPage) => void;
  headerAction?: React.ReactNode;
  children: React.ReactNode;
}) {
  const [mobileOpen, setMobileOpen] = useState(false);

  const currentLabel =
    NAV_ITEMS.find((item) => item.id === activePage)?.label ?? 'Overview';

  const navContent = (
    <div className="flex h-full flex-col bg-[#091020] border-r border-slate-800/80">
      {/* Brand header */}
      <div className="flex h-16 items-center gap-3 px-5 border-b border-slate-800/80">
        <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-md bg-gradient-to-br from-emerald-400 to-emerald-600 text-[#052016]">
          <ShieldCheck className="h-4.5 w-4.5" strokeWidth={2.2} aria-hidden="true" />
        </div>
        <div className="font-display text-[15px] font-bold tracking-tight text-slate-50 whitespace-nowrap">
          FairDeal AI
        </div>
      </div>

      {/* Primary navigation */}
      <nav className="flex-1 overflow-y-auto px-3 py-5 space-y-1" aria-label="Primary navigation">
        {NAV_ITEMS.map((item) => {
          const Icon = item.icon;
          const isActive = activePage === item.id;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => {
                onNavigate(item.id);
                setMobileOpen(false);
              }}
              className={`w-full flex items-center gap-3 rounded-md px-3 py-2.5 text-sm font-medium transition-colors duration-150 whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-400 ${
                isActive
                  ? 'bg-emerald-500/12 text-emerald-300 border border-emerald-500/25'
                  : 'text-slate-400 border border-transparent hover:bg-slate-800/50 hover:text-slate-100'
              }`}
              aria-current={isActive ? 'page' : undefined}
            >
              <Icon
                className={`h-4 w-4 shrink-0 ${isActive ? 'text-emerald-400' : 'text-slate-500'}`}
                aria-hidden="true"
              />
              <span>{item.label}</span>
            </button>
          );
        })}
      </nav>

      {/* Quiet guardrail footer */}
      <div className="border-t border-slate-800/80 p-4 space-y-1.5 text-xs text-slate-400">
        <div className="font-medium text-slate-200">Human approval required</div>
        <p className="leading-relaxed text-slate-400">
          Automated payouts, refunds, and customer or merchant messages remain disabled.
        </p>
        <div className="pt-2 text-[11px] text-slate-500">
          Bogo Liv · BuildSprint 2026
        </div>
      </div>
    </div>
  );

  return (
    <div className="min-h-screen flex fd-canvas text-slate-100">
      {/* Desktop sidebar */}
      <aside className="hidden lg:block lg:w-64 lg:shrink-0 lg:sticky lg:top-0 lg:h-screen">
        {navContent}
      </aside>

      {/* Mobile slide-over drawer */}
      {mobileOpen ? (
        <div className="fixed inset-0 z-50 flex lg:hidden">
          <button
            type="button"
            aria-label="Close navigation menu"
            className="fixed inset-0 bg-black/65 backdrop-blur-xs"
            onClick={() => setMobileOpen(false)}
          />
          <div className="relative z-10 w-64 max-w-[82vw] h-full shadow-2xl">
            <button
              type="button"
              aria-label="Close sidebar"
              onClick={() => setMobileOpen(false)}
              className="absolute right-3 top-4 p-1.5 text-slate-400 hover:text-white rounded-md focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-400"
            >
              <X className="h-5 w-5" />
            </button>
            {navContent}
          </div>
        </div>
      ) : null}

      {/* Main workspace column */}
      <div className="flex-1 min-w-0 flex flex-col">
        <header className="sticky top-0 z-30 h-16 fd-glass border-b px-4 sm:px-6 lg:px-8 flex items-center justify-between gap-4">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setMobileOpen(true)}
              className="lg:hidden -ml-2 p-2 text-slate-300 hover:text-white rounded-md focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-400"
              aria-label="Open navigation menu"
            >
              <Menu className="h-5 w-5" />
            </button>
            <div className="flex items-center gap-2 text-sm min-w-0">
              <span className="font-display font-semibold text-slate-100 whitespace-nowrap shrink-0">
                {currentLabel}
              </span>
              {activePage === 'workspace' && selectedCaseId ? (
                <>
                  <span className="text-slate-600" aria-hidden="true">/</span>
                  <span className="font-mono text-xs sm:text-sm text-emerald-300 truncate tabular-nums">
                    {selectedCaseId}
                  </span>
                </>
              ) : null}
            </div>
          </div>

          <div className="flex items-center gap-3 shrink-0">{headerAction}</div>
        </header>

        <main className="flex-1 px-4 sm:px-6 lg:px-8 py-7 max-w-[1440px] w-full mx-auto">
          {children}
        </main>
      </div>
    </div>
  );
}
