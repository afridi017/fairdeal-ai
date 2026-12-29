import { useCallback, useEffect, useState } from 'react';
import type { DashboardResponse, DisputeCase } from '../shared/types';
import { api } from './lib/api';
import { SidebarLayout, type NavPage } from './components/SidebarLayout';
import { DashboardPage } from './pages/DashboardPage';
import { DisputesPage } from './pages/DisputesPage';
import { WorkspacePage } from './pages/WorkspacePage';
import { AuditTrailPage } from './pages/AuditTrailPage';
import { EvidenceExplorerPage } from './pages/EvidenceExplorerPage';
import { SettingsPage } from './pages/SettingsPage';

export default function App() {
  const [activePage, setActivePage] = useState<NavPage>('overview');
  const [selectedCaseId, setSelectedCaseId] = useState<string>('DSP-2026-109');

  const [dashboard, setDashboard] = useState<DashboardResponse | null>(null);
  const [cases, setCases] = useState<DisputeCase[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const refreshAll = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [dashRes, casesRes] = await Promise.all([api.getDashboard(), api.getCases()]);
      setDashboard(dashRes);
      setCases(casesRes.cases);
      if (casesRes.cases.length > 0 && !casesRes.cases.some((c) => c.caseId === selectedCaseId)) {
        setSelectedCaseId(casesRes.cases[0].caseId);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to connect to FairDeal AI API.');
    } finally {
      setLoading(false);
    }
  }, [selectedCaseId]);

  useEffect(() => {
    void refreshAll();
  }, []);

  function openCase(caseId: string) {
    setSelectedCaseId(caseId);
    setActivePage('workspace');
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }

  return (
    <SidebarLayout
      activePage={activePage}
      selectedCaseId={activePage === 'workspace' ? selectedCaseId : null}
      onNavigate={(page) => {
        setActivePage(page);
        window.scrollTo({ top: 0, behavior: 'smooth' });
      }}
      headerAction={
        activePage !== 'workspace' && cases.length > 0 ? (
          <button
            type="button"
            onClick={() => openCase(selectedCaseId || cases[0].caseId)}
            className="px-3.5 py-1.5 text-xs font-medium text-emerald-300 bg-emerald-500/15 border border-emerald-500/25 hover:bg-emerald-500/25 rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            Open workspace
          </button>
        ) : null
      }
    >
      {activePage === 'overview' ? (
        <DashboardPage
          data={dashboard}
          cases={cases}
          loading={loading}
          error={error}
          onRetry={() => void refreshAll()}
          onOpenCase={openCase}
          onNavigateDisputes={() => setActivePage('disputes')}
          onNavigateAudit={() => setActivePage('audit')}
        />
      ) : null}

      {activePage === 'disputes' ? (
        <DisputesPage
          cases={cases}
          loading={loading}
          error={error}
          onRetry={() => void refreshAll()}
          onOpenCase={openCase}
        />
      ) : null}

      {activePage === 'workspace' ? (
        <WorkspacePage
          caseId={selectedCaseId}
          allCaseIds={cases.map((c) => ({
            caseId: c.caseId,
            title: c.title,
            merchantName: c.merchantName,
          }))}
          onSelectCase={(id) => setSelectedCaseId(id)}
          onBackToList={() => setActivePage('disputes')}
          onCaseMutated={() => void refreshAll()}
        />
      ) : null}

      {activePage === 'evidence' ? (
        <EvidenceExplorerPage onOpenCase={openCase} />
      ) : null}

      {activePage === 'audit' ? (
        <AuditTrailPage onOpenCase={openCase} />
      ) : null}

      {activePage === 'settings' ? <SettingsPage /> : null}
    </SidebarLayout>
  );
}
