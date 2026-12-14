import React, { useRef, useState } from 'react';
import { AlertTriangle, CheckCircle2, Cpu, Download, RotateCcw, Upload } from 'lucide-react';
import { api } from '../api';
import { BOARD_PROFILES, computeHardwareBudget } from '../engine/phg1';
import type { BlockingMode, BoardId, SummaryStats } from '../engine/types';

interface HardwareProfilerViewProps {
  summary: SummaryStats;
  onSummaryUpdate: (summary: SummaryStats) => void;
  onRefreshAll: () => Promise<void>;
  onNotify: (msg: string) => void;
}

const BOARD_LIST: BoardId[] = ['esp32-s3-n16r8', 'esp32-wroom-32', 'wt32-eth01'];

export const HardwareProfilerView: React.FC<HardwareProfilerViewProps> = ({
  summary,
  onSummaryUpdate,
  onRefreshAll,
  onNotify,
}) => {
  const activeBoardId = summary.hardware.boardId;
  const [whatIfDomains, setWhatIfDomains] = useState(100_000);
  const [upstreamText, setUpstreamText] = useState(summary.upstreamServers.join(', '));
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const liveBudget = summary.hardware.budget;
  const projectedBudget = computeHardwareBudget(
    activeBoardId,
    whatIfDomains,
    summary.gravity.antigravityDomains,
    32
  );

  const handleBoardSwitch = async (boardId: BoardId) => {
    const res = await api.setBoard(boardId);
    onSummaryUpdate(res.summary);
    onNotify(`Switched active ESP32 hardware target to ${BOARD_PROFILES[boardId].name}`);
  };

  const handleSaveConfig = async (e: React.FormEvent) => {
    e.preventDefault();
    const servers = upstreamText
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean);
    const res = await api.updateConfig({ upstreamServers: servers });
    onSummaryUpdate(res.summary);
    onNotify(`Updated upstream DNS resolvers: ${servers.join(', ')}`);
  };

  const handleBlockingMode = async (mode: BlockingMode) => {
    const res = await api.updateConfig({ blockingMode: mode });
    onSummaryUpdate(res.summary);
    onNotify(`Set DNS blocking reply mode to ${mode}`);
  };

  const handleImportTeleporter = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const text = await file.text();
      const parsed = JSON.parse(text) as Record<string, unknown>;
      const res = await api.importTeleporter(parsed);
      onSummaryUpdate(res.summary);
      await onRefreshAll();
      onNotify('Restored ESP32-Hole Teleporter configuration');
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Invalid Teleporter JSON file');
    } finally {
      if (fileInputRef.current) fileInputRef.current.value = '';
    }
  };

  return (
    <div className="space-y-5">
      {/* Target Hardware Profile Selector */}
      <section className="grid grid-cols-1 lg:grid-cols-3 gap-4">
        {BOARD_LIST.map((id) => {
          const b = BOARD_PROFILES[id];
          const isSelected = id === activeBoardId;
          const bBudget = computeHardwareBudget(
            id,
            summary.gravity.domainsBeingBlocked,
            summary.gravity.antigravityDomains,
            16
          );
          return (
            <button
              key={id}
              type="button"
              onClick={() => handleBoardSwitch(id)}
              className={`text-left p-4 rounded-md border transition-colors cursor-pointer ${
                isSelected
                  ? 'bg-white dark:bg-slate-900 border-[#96060c] ring-1 ring-[#96060c]'
                  : 'bg-white dark:bg-slate-900 border-[#d2d6de] dark:border-slate-700 hover:border-slate-400 dark:hover:border-slate-500'
              }`}
            >
              <div className="flex items-start justify-between gap-2">
                <div>
                  <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                    {b.name}
                  </h3>
                  <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                    {b.chip} · {b.network}
                  </p>
                </div>
                <Cpu
                  className={`w-4 h-4 shrink-0 ${
                    isSelected ? 'text-[#96060c] dark:text-red-400' : 'text-slate-400'
                  }`}
                  aria-hidden="true"
                />
              </div>

              <div className="grid grid-cols-3 gap-2 mt-4 pt-3 border-t border-slate-100 dark:border-slate-800 text-xs font-mono tabular-nums">
                <div>
                  <span className="text-[11px] font-sans text-slate-500 block">SRAM</span>
                  <span className="text-slate-900 dark:text-slate-100">{Math.round(b.sramBytes / 1024)} KB</span>
                </div>
                <div>
                  <span className="text-[11px] font-sans text-slate-500 block">PSRAM</span>
                  <span className="text-slate-900 dark:text-slate-100">
                    {b.psramBytes > 0 ? `${b.psramBytes / 1048576} MB` : 'None (mmap)'}
                  </span>
                </div>
                <div>
                  <span className="text-[11px] font-sans text-slate-500 block">Max Domains</span>
                  <span className="text-slate-900 dark:text-slate-100">
                    ~{Math.floor(bBudget.maxDomainsCapacity / 1000)}k
                  </span>
                </div>
              </div>
            </button>
          );
        })}
      </section>

      {/* What-If Domain Scale Stress Calculator */}
      <section className="bg-white dark:bg-slate-900 border border-[#d2d6de] dark:border-slate-700 rounded-md p-4 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
              ESP32 Memory &amp; Flash Partition Stress Calculator
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Simulate scaling your blocklist size on <strong>{liveBudget.board.name}</strong> to verify SRAM heap headroom, Flash partition fit, and Bloom false-positive rate.
            </p>
          </div>
          <span
            className={`text-xs font-semibold inline-flex items-center gap-1.5 ${
              projectedBudget.status === 'overflow'
                ? 'text-[#dd4b39] dark:text-red-400'
                : projectedBudget.status === 'warning'
                  ? 'text-[#d97706] dark:text-amber-400'
                  : 'text-[#00a65a] dark:text-emerald-400'
            }`}
          >
            {projectedBudget.status === 'nominal' ? (
              <CheckCircle2 className="w-4 h-4" aria-hidden="true" />
            ) : (
              <AlertTriangle className="w-4 h-4" aria-hidden="true" />
            )}
            {projectedBudget.status === 'nominal'
              ? 'Fits cleanly within MCU budget'
              : projectedBudget.status === 'warning'
                ? 'Approaching MCU threshold'
                : 'Exceeds target hardware partition'}
          </span>
        </div>

        <div>
          <div className="flex items-center justify-between text-xs mb-1.5">
            <label htmlFor="scale-slider" className="font-medium text-slate-700 dark:text-slate-300">
              Projected Gravity Domain Count
            </label>
            <span className="font-mono tabular-nums font-semibold text-slate-900 dark:text-slate-100">
              {whatIfDomains.toLocaleString()} domains ({(projectedBudget.binaryTotalBytes / 1024).toFixed(1)} KB PHG1 binary)
            </span>
          </div>
          <input
            id="scale-slider"
            type="range"
            min={5000}
            max={500000}
            step={5000}
            value={whatIfDomains}
            onChange={(e) => setWhatIfDomains(Number(e.target.value))}
            className="w-full accent-[#96060c]"
          />
          <div className="flex justify-between text-[11px] font-mono text-slate-400 mt-1">
            <span>5k</span>
            <span>100k (StevenBlack Full)</span>
            <span>250k (OISD Small+)</span>
            <span>500k (PSRAM Max)</span>
          </div>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-4 pt-2">
          <div className="p-3 rounded bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700">
            <div className="flex justify-between text-xs mb-1">
              <span className="text-slate-600 dark:text-slate-300">Internal SRAM</span>
              <span className="font-mono tabular-nums font-semibold text-slate-900 dark:text-slate-100">
                {projectedBudget.sramPercent}%
              </span>
            </div>
            <div className="h-2 bg-slate-200 dark:bg-slate-700 rounded overflow-hidden">
              <div
                className={`h-full ${projectedBudget.sramPercent > 80 ? 'bg-[#dd4b39]' : 'bg-[#00a65a]'}`}
                style={{ width: `${Math.min(100, projectedBudget.sramPercent)}%` }}
              />
            </div>
            <p className="text-[11px] font-mono text-slate-500 dark:text-slate-400 mt-1.5 tabular-nums">
              Free Heap: {Math.round(projectedBudget.sramFreeBytes / 1024)} KB · Bloom: {Math.round(projectedBudget.sramBloomBytes / 1024)} KB
            </p>
          </div>

          <div className="p-3 rounded bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700">
            <div className="flex justify-between text-xs mb-1">
              <span className="text-slate-600 dark:text-slate-300">Flash Gravity Partition</span>
              <span className="font-mono tabular-nums font-semibold text-slate-900 dark:text-slate-100">
                {projectedBudget.flashGravityPercent}%
              </span>
            </div>
            <div className="h-2 bg-slate-200 dark:bg-slate-700 rounded overflow-hidden">
              <div
                className={`h-full ${projectedBudget.flashGravityPercent > 95 ? 'bg-[#dd4b39]' : 'bg-[#00c0ef]'}`}
                style={{ width: `${Math.min(100, projectedBudget.flashGravityPercent)}%` }}
              />
            </div>
            <p className="text-[11px] font-mono text-slate-500 dark:text-slate-400 mt-1.5 tabular-nums">
              {(projectedBudget.flashGravityUsedBytes / 1024).toFixed(0)} KB / {(projectedBudget.board.gravityPartitionBytes / 1024).toFixed(0)} KB
            </p>
          </div>

          <div className="p-3 rounded bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700">
            <div className="flex justify-between text-xs mb-1">
              <span className="text-slate-600 dark:text-slate-300">Bloom False-Positive Rate</span>
              <span className="font-mono tabular-nums font-semibold text-slate-900 dark:text-slate-100">
                {projectedBudget.estimatedBloomFpPercent}%
              </span>
            </div>
            <div className="h-2 bg-slate-200 dark:bg-slate-700 rounded overflow-hidden">
              <div
                className={`h-full ${projectedBudget.estimatedBloomFpPercent > 5 ? 'bg-[#f39c12]' : 'bg-[#00a65a]'}`}
                style={{ width: `${Math.min(100, Math.max(4, projectedBudget.estimatedBloomFpPercent * 10))}%` }}
              />
            </div>
            <p className="text-[11px] font-mono text-slate-500 dark:text-slate-400 mt-1.5 tabular-nums">
              8 bytes/domain · zero false negatives
            </p>
          </div>
        </div>

        {projectedBudget.warnings.length > 0 && (
          <ul className="space-y-1 text-xs text-[#d97706] dark:text-amber-400 pt-1">
            {projectedBudget.warnings.map((w, i) => (
              <li key={i}>• {w}</li>
            ))}
          </ul>
        )}
      </section>

      {/* DNS Runtime Settings, Maintenance & Teleporter Backup */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <section className="bg-white dark:bg-slate-900 border border-[#d2d6de] dark:border-slate-700 rounded-md p-4 space-y-4">
          <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
            DNS Sinkhole &amp; Upstream Resolver Settings
          </h2>

          <div>
            <span className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5">
              Blocking Reply Mode (`dns.blocking.mode`)
            </span>
            <div className="inline-flex items-center gap-1 p-1 bg-slate-100 dark:bg-slate-800 rounded">
              {(['NULL', 'NXDOMAIN', 'NODATA'] as BlockingMode[]).map((mode) => (
                <button
                  key={mode}
                  type="button"
                  onClick={() => handleBlockingMode(mode)}
                  className={`px-3 py-1.5 text-xs font-mono font-medium rounded cursor-pointer ${
                    summary.blockingMode === mode
                      ? 'bg-white dark:bg-slate-700 text-slate-900 dark:text-white shadow-xs'
                      : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                  }`}
                >
                  {mode}
                </button>
              ))}
            </div>
          </div>

          <form onSubmit={handleSaveConfig} className="space-y-2">
            <label htmlFor="upstream-dns" className="block text-xs font-medium text-slate-700 dark:text-slate-300">
              Upstream DNS Servers (comma-separated)
            </label>
            <div className="flex gap-2">
              <input
                id="upstream-dns"
                type="text"
                value={upstreamText}
                onChange={(e) => setUpstreamText(e.target.value)}
                className="flex-1 px-3 py-2 text-xs font-mono bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded text-slate-900 dark:text-slate-100"
              />
              <button
                type="submit"
                className="px-4 py-2 text-xs font-semibold text-white bg-[#96060c] hover:bg-[#7d050a] rounded cursor-pointer"
              >
                Save
              </button>
            </div>
          </form>

          <div className="pt-2 border-t border-slate-200 dark:border-slate-800 flex items-center justify-between text-xs">
            <div>
              <span className="font-medium text-slate-800 dark:text-slate-200 block">
                Ring-Buffer Query Logging (`pihole logging`)
              </span>
              <span className="text-slate-500 dark:text-slate-400">
                Disable to save PSRAM/SRAM cycles on ultra-busy LANs
              </span>
            </div>
            <button
              type="button"
              onClick={async () => {
                const res = await api.updateConfig({ queryLogging: !summary.queryLogging });
                onSummaryUpdate(res.summary);
                onNotify(`Query logging ${!summary.queryLogging ? 'enabled' : 'disabled'}`);
              }}
              className={`px-3 py-1.5 text-xs font-medium rounded border cursor-pointer ${
                summary.queryLogging
                  ? 'bg-[#00a65a] text-white border-[#00a65a]'
                  : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 border-slate-300 dark:border-slate-600'
              }`}
            >
              {summary.queryLogging ? 'Enabled' : 'Disabled'}
            </button>
          </div>
        </section>

        <section className="bg-white dark:bg-slate-900 border border-[#d2d6de] dark:border-slate-700 rounded-md p-4 space-y-4">
          <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
            Maintenance &amp; Teleporter Backup
          </h2>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
            <button
              type="button"
              onClick={async () => {
                const res = await api.flushCache();
                onSummaryUpdate(res.summary);
                onNotify(`Flushed ${res.cleared} entries from LRU DNS cache`);
              }}
              className="px-3 py-2 text-xs font-medium text-slate-700 dark:text-slate-200 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 rounded border border-slate-200 dark:border-slate-700 inline-flex items-center justify-center gap-1.5 cursor-pointer"
            >
              <RotateCcw className="w-3.5 h-3.5" aria-hidden="true" />
              Flush DNS Cache
            </button>
            <button
              type="button"
              onClick={async () => {
                const res = await api.flushLogs();
                onSummaryUpdate(res.summary);
                onNotify('Flushed query log ring buffer');
              }}
              className="px-3 py-2 text-xs font-medium text-slate-700 dark:text-slate-200 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 rounded border border-slate-200 dark:border-slate-700 cursor-pointer"
            >
              Flush Ring Logs
            </button>
            <button
              type="button"
              onClick={async () => {
                const res = await api.flushNetwork();
                onSummaryUpdate(res.summary);
                onNotify('Reset client network table counters');
              }}
              className="px-3 py-2 text-xs font-medium text-slate-700 dark:text-slate-200 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 rounded border border-slate-200 dark:border-slate-700 cursor-pointer"
            >
              Flush Network Table
            </button>
          </div>

          <div className="pt-3 border-t border-slate-200 dark:border-slate-800 space-y-2">
            <p className="text-xs text-slate-600 dark:text-slate-400">
              Export or restore all Groups, Domain Rules, Adlists, Clients, Local DNS, and ESP32 settings via Teleporter JSON.
            </p>
            <div className="flex flex-wrap gap-2">
              <a
                href="/api/teleporter/export"
                download="esp32-hole-teleporter.json"
                className="px-3.5 py-2 text-xs font-medium text-slate-700 dark:text-slate-200 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 rounded border border-slate-200 dark:border-slate-700 inline-flex items-center gap-1.5"
              >
                <Download className="w-3.5 h-3.5" aria-hidden="true" />
                Export Teleporter JSON
              </a>
              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                className="px-3.5 py-2 text-xs font-medium text-slate-700 dark:text-slate-200 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 rounded border border-slate-200 dark:border-slate-700 inline-flex items-center gap-1.5 cursor-pointer"
              >
                <Upload className="w-3.5 h-3.5" aria-hidden="true" />
                Import Teleporter JSON
              </button>
              <input
                ref={fileInputRef}
                type="file"
                accept="application/json"
                onChange={handleImportTeleporter}
                className="hidden"
                aria-label="Upload Teleporter JSON backup"
              />
            </div>
          </div>
        </section>
      </div>
    </div>
  );
};
