import React, { useCallback, useEffect, useState } from 'react';
import {
  Activity,
  Cpu,
  Database,
  FileCode2,
  LayoutDashboard,
  Menu,
  Moon,
  Shield,
  ShieldOff,
  Sun,
  Terminal,
  X,
} from 'lucide-react';
import { api } from './api';
import { BOARD_PROFILES } from './engine/phg1';
import type {
  AdlistRecord,
  BoardId,
  ClientRecord,
  CnameRecord,
  DomainRule,
  GroupRecord,
  LocalDnsRecord,
  SummaryStats,
} from './engine/types';
import { DashboardView } from './components/DashboardView';
import { FirmwareStudioView } from './components/FirmwareStudioView';
import { GravityView } from './components/GravityView';
import { HardwareProfilerView } from './components/HardwareProfilerView';
import { PiHoleLogo } from './components/PiHoleLogo';
import { PolicyView } from './components/PolicyView';
import { QueryLogView } from './components/QueryLogView';
import { SerialCliView } from './components/SerialCliView';

type NavTab = 'dashboard' | 'queries' | 'policies' | 'gravity' | 'hardware' | 'cli' | 'firmware';

const NAV_ITEMS: Array<{ id: NavTab; label: string; icon: React.ComponentType<{ className?: string }> }> = [
  { id: 'dashboard', label: 'Dashboard', icon: LayoutDashboard },
  { id: 'queries', label: 'Query Log & Simulator', icon: Activity },
  { id: 'policies', label: 'Domains & Groups', icon: Shield },
  { id: 'gravity', label: 'Adlists & Gravity', icon: Database },
  { id: 'hardware', label: 'Hardware Profiler', icon: Cpu },
  { id: 'cli', label: 'Serial CLI', icon: Terminal },
  { id: 'firmware', label: 'ESP32 Firmware', icon: FileCode2 },
];

const TAB_TITLES: Record<NavTab, string> = {
  dashboard: 'Dashboard',
  queries: 'Query Log & DNS Simulator',
  policies: 'Domains, Groups & Local DNS',
  gravity: 'Adlists & PHG1 Gravity',
  hardware: 'Hardware Profiler & Settings',
  cli: 'UART Serial CLI Console',
  firmware: 'ESP32 C++ Firmware Studio',
};

function formatCountdown(sec: number): string {
  const m = Math.floor(sec / 60);
  const s = sec % 60;
  return `${m}:${String(s).padStart(2, '0')}`;
}

export const App: React.FC = () => {
  const [activeTab, setActiveTab] = useState<NavTab>('dashboard');
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [disableMenuOpen, setDisableMenuOpen] = useState(false);
  const [darkMode, setDarkMode] = useState<boolean>(() => {
    try {
      return window.localStorage.getItem('esp32-hole-theme') === 'dark';
    } catch {
      return false;
    }
  });

  const [summary, setSummary] = useState<SummaryStats | null>(null);
  const [domains, setDomains] = useState<DomainRule[]>([]);
  const [groups, setGroups] = useState<GroupRecord[]>([]);
  const [clients, setClients] = useState<ClientRecord[]>([]);
  const [adlists, setAdlists] = useState<AdlistRecord[]>([]);
  const [localDns, setLocalDns] = useState<LocalDnsRecord[]>([]);
  const [cnames, setCnames] = useState<CnameRecord[]>([]);
  const [toast, setToast] = useState<string | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);

  const notify = useCallback((msg: string) => {
    setToast(msg);
  }, []);

  useEffect(() => {
    if (!toast) return;
    const id = window.setTimeout(() => setToast(null), 3500);
    return () => window.clearTimeout(id);
  }, [toast]);

  useEffect(() => {
    document.documentElement.classList.toggle('dark', darkMode);
    try {
      window.localStorage.setItem('esp32-hole-theme', darkMode ? 'dark' : 'light');
    } catch {
      // ignore storage failure
    }
  }, [darkMode]);

  const refreshAll = useCallback(async () => {
    try {
      const [sum, doms, grps, clis, lsts, ldns] = await Promise.all([
        api.getSummary(),
        api.getDomains(),
        api.getGroups(),
        api.getClients(),
        api.getLists(),
        api.getLocalDns(),
      ]);
      setSummary(sum);
      setDomains(doms.domains);
      setGroups(grps.groups);
      setClients(clis.clients);
      setAdlists(lsts.lists);
      setLocalDns(ldns.records);
      setCnames(ldns.cnames);
      setLoadError(null);
    } catch (err) {
      setLoadError(err instanceof Error ? err.message : 'Unable to reach ESP32-Hole API');
    }
  }, []);

  useEffect(() => {
    refreshAll();
  }, [refreshAll]);

  const blockingState = summary?.blocking;
  const blockingTimerSec = summary?.blockingTimerRemainingSec ?? null;

  // Countdown tick when blocking is disabled with a timer
  useEffect(() => {
    if (blockingState !== 'disabled' || !blockingTimerSec) {
      return;
    }
    const id = window.setInterval(() => {
      setSummary((prev) => {
        if (!prev || prev.blocking === 'enabled' || prev.blockingTimerRemainingSec === null) {
          return prev;
        }
        if (prev.blockingTimerRemainingSec <= 1) {
          refreshAll();
          return { ...prev, blocking: 'enabled', blockingTimerRemainingSec: null };
        }
        return { ...prev, blockingTimerRemainingSec: prev.blockingTimerRemainingSec - 1 };
      });
    }, 1000);
    return () => window.clearInterval(id);
  }, [blockingState, blockingTimerSec, refreshAll]);

  const handleToggleBlocking = async (enable: boolean, timerSeconds: number | null = null) => {
    setDisableMenuOpen(false);
    try {
      await api.setBlocking(enable, timerSeconds);
      const updated = await api.getSummary();
      setSummary(updated);
      if (enable) {
        notify('Pi-hole blocking enabled');
      } else if (timerSeconds) {
        notify(`Pi-hole blocking paused for ${timerSeconds >= 60 ? `${timerSeconds / 60}m` : `${timerSeconds}s`}`);
      } else {
        notify('Pi-hole blocking disabled indefinitely');
      }
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Failed to toggle blocking');
    }
  };

  const handleQuickRule = async (domain: string, type: 0 | 1) => {
    try {
      await api.addDomain({
        domain,
        type,
        comment: 'Quick action from dashboard',
        groups: [0],
      });
      await refreshAll();
      notify(`Added ${domain} to ${type === 0 ? 'Allowlist' : 'Denylist'}`);
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Could not update domain rule');
    }
  };

  const handleBoardSelect = async (boardId: BoardId) => {
    try {
      const res = await api.setBoard(boardId);
      setSummary(res.summary);
      notify(`Switched MCU target to ${BOARD_PROFILES[boardId].name}`);
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Could not switch board');
    }
  };

  const renderSidebarContent = () => (
    <div className="flex flex-col h-full bg-[#222d32] text-slate-200 select-none">
      {/* Brand Lockup */}
      <div className="h-14 px-4 bg-[#1a2226] border-b border-slate-800 flex items-center justify-between">
        <div className="flex items-center gap-2.5 min-w-0">
          <PiHoleLogo className="w-7 h-7 shrink-0" />
          <span className="font-display font-bold text-base tracking-tight text-white whitespace-nowrap truncate">
            ESP32-Hole
          </span>
        </div>
        <button
          type="button"
          onClick={() => setMobileMenuOpen(false)}
          aria-label="Close navigation menu"
          className="lg:hidden p-1 text-slate-400 hover:text-white cursor-pointer"
        >
          <X className="w-5 h-5" aria-hidden="true" />
        </button>
      </div>

      {/* Live Blocking Status & Disable Timer */}
      <div className="p-4 border-b border-slate-700/70 space-y-2.5">
        <div className="flex items-center justify-between text-xs">
          <span className="text-slate-400 font-medium">DNS Sinkhole</span>
          <span
            className={`font-semibold ${
              summary?.blocking === 'disabled' ? 'text-amber-400' : 'text-emerald-400'
            }`}
          >
            {summary?.blocking === 'disabled'
              ? summary.blockingTimerRemainingSec
                ? `Paused (${formatCountdown(summary.blockingTimerRemainingSec)})`
                : 'Disabled'
              : 'Active'}
          </span>
        </div>

        {summary?.blocking === 'disabled' ? (
          <button
            type="button"
            onClick={() => handleToggleBlocking(true)}
            className="w-full py-2 px-3 text-xs font-semibold text-white bg-[#00a65a] hover:bg-[#008d4c] rounded inline-flex items-center justify-center gap-1.5 cursor-pointer"
          >
            <Shield className="w-3.5 h-3.5" aria-hidden="true" />
            Enable Blocking
          </button>
        ) : (
          <div className="space-y-1.5">
            <button
              type="button"
              onClick={() => setDisableMenuOpen((v) => !v)}
              aria-expanded={disableMenuOpen}
              className="w-full py-2 px-3 text-xs font-semibold text-white bg-[#96060c] hover:bg-[#7d050a] rounded inline-flex items-center justify-center gap-1.5 cursor-pointer"
            >
              <ShieldOff className="w-3.5 h-3.5" aria-hidden="true" />
              Disable Blocking
            </button>
            {disableMenuOpen && (
              <div className="grid grid-cols-2 gap-1.5 pt-1">
                {[
                  { label: '10 seconds', sec: 10 },
                  { label: '30 seconds', sec: 30 },
                  { label: '5 minutes', sec: 300 },
                  { label: 'Indefinitely', sec: null },
                ].map((opt) => (
                  <button
                    key={opt.label}
                    type="button"
                    onClick={() => handleToggleBlocking(false, opt.sec)}
                    className="py-1.5 px-2 text-[11px] font-medium text-slate-200 bg-[#2c3b41] hover:bg-[#374a52] rounded text-center cursor-pointer"
                  >
                    {opt.label}
                  </button>
                ))}
              </div>
            )}
          </div>
        )}
      </div>

      {/* Primary Sidebar Navigation */}
      <nav aria-label="Primary navigation" className="flex-1 py-3 px-2 space-y-1 overflow-y-auto">
        {NAV_ITEMS.map((item) => {
          const Icon = item.icon;
          const active = activeTab === item.id;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => {
                setActiveTab(item.id);
                setMobileMenuOpen(false);
              }}
              className={`w-full flex items-center gap-3 px-3 py-2.5 text-xs font-medium rounded transition-colors cursor-pointer whitespace-nowrap ${
                active
                  ? 'bg-[#2c3b41] text-white'
                  : 'text-slate-300 hover:bg-[#1e282c] hover:text-white'
              }`}
            >
              <Icon
                className={`w-4 h-4 shrink-0 ${active ? 'text-[#f87171]' : 'text-slate-400'}`}
                aria-hidden="true"
              />
              <span>{item.label}</span>
            </button>
          );
        })}
      </nav>

      {/* Quiet Firmware Footer Info */}
      <div className="px-4 py-3 border-t border-slate-700/70 text-[11px] text-slate-400 space-y-0.5 font-mono">
        <div>Core Port v6.0.0-esp32</div>
        <div>PHG1 Binary · lwIP :53</div>
      </div>
    </div>
  );

  return (
    <div className="min-h-screen flex bg-[#ecf0f5] dark:bg-[#0f172a] text-slate-900 dark:text-slate-100">
      {/* Desktop Fixed Sidebar */}
      <aside className="hidden lg:block w-64 shrink-0 border-r border-slate-800 sticky top-0 h-screen">
        {renderSidebarContent()}
      </aside>

      {/* Mobile Drawer Sidebar */}
      {mobileMenuOpen && (
        <div className="fixed inset-0 z-50 lg:hidden flex">
          <div className="w-64 h-full">{renderSidebarContent()}</div>
          <button
            type="button"
            aria-label="Dismiss sidebar overlay"
            onClick={() => setMobileMenuOpen(false)}
            className="flex-1 bg-black/50"
          />
        </div>
      )}

      {/* Main Content Area */}
      <div className="flex-1 flex flex-col min-w-0">
        {/* Clean Single-Row Top Header */}
        <header className="h-14 bg-white dark:bg-slate-900 border-b border-[#d2d6de] dark:border-slate-800 px-4 lg:px-6 flex items-center justify-between gap-4 sticky top-0 z-30">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setMobileMenuOpen(true)}
              aria-label="Open navigation menu"
              className="lg:hidden p-1.5 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 rounded cursor-pointer"
            >
              <Menu className="w-5 h-5" aria-hidden="true" />
            </button>
            <div className="flex items-center gap-2 text-sm min-w-0">
              <span className="text-slate-400 hidden sm:inline whitespace-nowrap">ESP32-Hole</span>
              <span className="text-slate-300 dark:text-slate-600 hidden sm:inline">/</span>
              <h1 className="font-display font-semibold text-slate-900 dark:text-slate-100 truncate">
                {TAB_TITLES[activeTab]}
              </h1>
            </div>
          </div>

          <div className="flex items-center gap-3 shrink-0">
            {summary && (
              <select
                aria-label="Select ESP32 target board"
                value={summary.hardware.boardId}
                onChange={(e) => handleBoardSelect(e.target.value as BoardId)}
                className="px-2.5 py-1.5 text-xs font-mono bg-slate-50 dark:bg-slate-800 border border-slate-300 dark:border-slate-700 rounded text-slate-800 dark:text-slate-200 max-w-[190px] sm:max-w-none"
              >
                <option value="esp32-s3-n16r8">ESP32-S3 (16MB / 8MB PSRAM)</option>
                <option value="esp32-wroom-32">ESP32-WROOM-32 (4MB mmap)</option>
                <option value="wt32-eth01">WT32-ETH01 (Wired ETH)</option>
              </select>
            )}

            <button
              type="button"
              onClick={() => setDarkMode((d) => !d)}
              aria-label={darkMode ? 'Switch to light theme' : 'Switch to dark theme'}
              className="p-2 text-slate-600 dark:text-slate-300 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 rounded border border-slate-200 dark:border-slate-700 cursor-pointer shrink-0"
            >
              {darkMode ? (
                <Sun className="w-4 h-4" aria-hidden="true" />
              ) : (
                <Moon className="w-4 h-4" aria-hidden="true" />
              )}
            </button>
          </div>
        </header>

        {/* Main Workspace Viewport */}
        <main className="flex-1 p-4 lg:p-6 max-w-[1440px] w-full mx-auto">
          {loadError ? (
            <div className="bg-white dark:bg-slate-900 border border-red-300 dark:border-red-800 rounded-md p-6 text-center space-y-3">
              <p className="text-sm font-semibold text-[#dd4b39]">{loadError}</p>
              <button
                type="button"
                onClick={refreshAll}
                className="px-4 py-2 text-xs font-semibold text-white bg-[#96060c] rounded cursor-pointer"
              >
                Retry Connection
              </button>
            </div>
          ) : !summary ? (
            <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4 animate-pulse">
              {[0, 1, 2, 3].map((n) => (
                <div key={n} className="h-28 bg-slate-200 dark:bg-slate-800 rounded-md" />
              ))}
            </div>
          ) : (
            <>
              {activeTab === 'dashboard' && (
                <DashboardView
                  summary={summary}
                  onQuickRule={handleQuickRule}
                  onNavigate={(tab) => setActiveTab(tab)}
                />
              )}
              {activeTab === 'queries' && (
                <QueryLogView
                  clients={clients}
                  onStateChanged={setSummary}
                  onQuickRule={handleQuickRule}
                  onNotify={notify}
                />
              )}
              {activeTab === 'policies' && (
                <PolicyView
                  domains={domains}
                  groups={groups}
                  clients={clients}
                  localDns={localDns}
                  cnames={cnames}
                  onRefresh={refreshAll}
                  onNotify={notify}
                />
              )}
              {activeTab === 'gravity' && (
                <GravityView
                  adlists={adlists}
                  summary={summary}
                  onCompiled={setSummary}
                  onRefresh={refreshAll}
                  onNotify={notify}
                />
              )}
              {activeTab === 'hardware' && (
                <HardwareProfilerView
                  summary={summary}
                  onSummaryUpdate={setSummary}
                  onRefreshAll={refreshAll}
                  onNotify={notify}
                />
              )}
              {activeTab === 'cli' && (
                <SerialCliView onStateChanged={setSummary} onRefreshAll={refreshAll} />
              )}
              {activeTab === 'firmware' && (
                <FirmwareStudioView boardId={summary.hardware.boardId} onNotify={notify} />
              )}
            </>
          )}
        </main>
      </div>

      {/* Non-blocking Action Toast */}
      {toast && (
        <div
          role="status"
          aria-live="polite"
          className="fixed bottom-4 right-4 z-50 bg-[#1a2226] text-slate-100 border border-slate-700 px-4 py-2.5 rounded-md shadow-lg text-xs font-medium max-w-md"
        >
          {toast}
        </div>
      )}
    </div>
  );
};

export default App;
