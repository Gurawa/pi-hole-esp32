import React from 'react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { ArrowRight, Check, Cpu, Database, HardDrive, ShieldAlert, ShieldCheck, Wifi } from 'lucide-react';
import type { SummaryStats } from '../engine/types';

interface DashboardViewProps {
  summary: SummaryStats;
  onQuickRule: (domain: string, type: 0 | 1) => Promise<void>;
  onNavigate: (tab: 'queries' | 'gravity' | 'hardware') => void;
}

const QUERY_TYPE_COLORS = ['#00a65a', '#00c0ef', '#f39c12', '#dd4b39', '#64748b', '#8b5cf6'];

function formatUptime(sec: number): string {
  const h = Math.floor(sec / 3600);
  const m = Math.floor((sec % 3600) / 60);
  return `${h}h ${m}m`;
}

export const DashboardView: React.FC<DashboardViewProps> = ({
  summary,
  onQuickRule,
  onNavigate,
}) => {
  const { queries, gravity, hardware } = summary;
  const budget = hardware.budget;

  const queryTypeEntries = Object.entries(summary.queryTypes).map(([name, value]) => ({
    name,
    value,
  }));

  const maxPermitted = summary.topPermitted[0]?.count ?? 1;
  const maxBlocked = summary.topBlocked[0]?.count ?? 1;
  const maxClient = summary.topClients[0]?.count ?? 1;

  return (
    <div className="space-y-6">
      {/* Classic 4-Column Pi-hole KPI Strip */}
      <section aria-label="DNS sinkhole summary metrics" className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
        <div className="bg-[#00a65a] text-white rounded-md p-4 flex flex-col justify-between">
          <div className="flex items-start justify-between gap-2">
            <div>
              <p className="text-xs font-medium text-white/85">Total Queries (24h)</p>
              <p className="text-3xl font-bold font-mono tabular-nums mt-1">
                {queries.total.toLocaleString()}
              </p>
            </div>
            <ShieldCheck className="w-8 h-8 text-white/35 shrink-0" aria-hidden="true" />
          </div>
          <p className="text-xs text-white/85 mt-3 font-mono tabular-nums">
            {queries.uniqueClients} active clients · {queries.cached.toLocaleString()} cached
          </p>
        </div>

        <div className="bg-[#dd4b39] text-white rounded-md p-4 flex flex-col justify-between">
          <div className="flex items-start justify-between gap-2">
            <div>
              <p className="text-xs font-medium text-white/85">Queries Blocked</p>
              <p className="text-3xl font-bold font-mono tabular-nums mt-1">
                {queries.blocked.toLocaleString()}
              </p>
            </div>
            <ShieldAlert className="w-8 h-8 text-white/35 shrink-0" aria-hidden="true" />
          </div>
          <p className="text-xs text-white/85 mt-3">
            Mode: {summary.blockingMode} · {summary.blocking === 'enabled' ? 'Sinkhole Active' : 'Paused'}
          </p>
        </div>

        <div className="bg-[#00c0ef] text-white rounded-md p-4 flex flex-col justify-between">
          <div className="flex items-start justify-between gap-2">
            <div>
              <p className="text-xs font-medium text-white/90">Percentage Blocked</p>
              <p className="text-3xl font-bold font-mono tabular-nums mt-1">
                {queries.percentBlocked.toFixed(1)}%
              </p>
            </div>
            <Cpu className="w-8 h-8 text-white/35 shrink-0" aria-hidden="true" />
          </div>
          <p className="text-xs text-white/90 mt-3 font-mono tabular-nums">
            Bloom FP est. {budget.estimatedBloomFpPercent}% · k={gravity.bloomK}
          </p>
        </div>

        <div className="bg-[#f39c12] text-white rounded-md p-4 flex flex-col justify-between">
          <div className="flex items-start justify-between gap-2">
            <div>
              <p className="text-xs font-medium text-white/90">Domains on PHG1 Gravity</p>
              <p className="text-3xl font-bold font-mono tabular-nums mt-1">
                {gravity.domainsBeingBlocked.toLocaleString()}
              </p>
            </div>
            <Database className="w-8 h-8 text-white/35 shrink-0" aria-hidden="true" />
          </div>
          <button
            type="button"
            onClick={() => onNavigate('gravity')}
            className="text-xs text-white/95 hover:text-white mt-3 inline-flex items-center gap-1 font-medium cursor-pointer"
          >
            <span className="font-mono tabular-nums">
              {(gravity.binarySizeBytes / 1024).toFixed(1)} KB PHG1 binary
            </span>
            <ArrowRight className="w-3.5 h-3.5" aria-hidden="true" />
          </button>
        </div>
      </section>

      {/* ESP32 Microcontroller Telemetry Bar */}
      <section
        aria-label="ESP32 hardware telemetry"
        className="bg-white dark:bg-slate-900 border border-[#d2d6de] dark:border-slate-700 rounded-md p-4"
      >
        <div className="flex flex-wrap items-center justify-between gap-3 pb-3 border-b border-slate-200 dark:border-slate-800">
          <div>
            <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
              ESP32 Microcontroller Runtime Telemetry
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
              {budget.board.name} · {budget.board.chip} @ {budget.board.clockMhz} MHz · Uptime{' '}
              <span className="font-mono tabular-nums">{formatUptime(hardware.uptimeSec)}</span>
            </p>
          </div>
          <button
            type="button"
            onClick={() => onNavigate('hardware')}
            className="px-3 py-1.5 text-xs font-medium text-slate-700 dark:text-slate-200 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 rounded border border-slate-200 dark:border-slate-700 whitespace-nowrap shrink-0 cursor-pointer"
          >
            Open Hardware Profiler
          </button>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-4 gap-5 pt-4">
          <div>
            <div className="flex items-center justify-between text-xs mb-1.5">
              <span className="text-slate-600 dark:text-slate-300 font-medium">Internal SRAM</span>
              <span className="font-mono tabular-nums text-slate-900 dark:text-slate-100 font-semibold">
                {Math.round(budget.sramTotalUsedBytes / 1024)} / {Math.round(budget.board.sramBytes / 1024)} KB ({budget.sramPercent}%)
              </span>
            </div>
            <div className="h-2 bg-slate-200 dark:bg-slate-800 rounded overflow-hidden">
              <div
                className={`h-full transition-all duration-150 ${
                  budget.sramPercent > 85
                    ? 'bg-[#dd4b39]'
                    : budget.sramPercent > 70
                      ? 'bg-[#f39c12]'
                      : 'bg-[#00a65a]'
                }`}
                style={{ width: `${Math.min(100, budget.sramPercent)}%` }}
              />
            </div>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-1 font-mono tabular-nums">
              {Math.round(budget.sramFreeBytes / 1024)} KB free heap · Bloom {(budget.sramBloomBytes / 1024).toFixed(0)} KB
            </p>
          </div>

          <div>
            <div className="flex items-center justify-between text-xs mb-1.5">
              <span className="text-slate-600 dark:text-slate-300 font-medium">
                {budget.board.psramBytes > 0 ? 'OPI PSRAM Index' : 'Flash mmap Gravity'}
              </span>
              <span className="font-mono tabular-nums text-slate-900 dark:text-slate-100 font-semibold">
                {budget.board.psramBytes > 0
                  ? `${(budget.psramUsedBytes / 1024).toFixed(1)} KB / ${(budget.board.psramBytes / 1048576).toFixed(0)} MB`
                  : `${(budget.flashGravityUsedBytes / 1024).toFixed(1)} / ${(budget.board.gravityPartitionBytes / 1024).toFixed(0)} KB`}
              </span>
            </div>
            <div className="h-2 bg-slate-200 dark:bg-slate-800 rounded overflow-hidden">
              <div
                className="h-full bg-[#00c0ef] transition-all duration-150"
                style={{
                  width: `${Math.max(
                    3,
                    budget.board.psramBytes > 0 ? budget.psramPercent : budget.flashGravityPercent
                  )}%`,
                }}
              />
            </div>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-1 font-mono tabular-nums">
              Max capacity: {budget.maxDomainsCapacity.toLocaleString()} domains
            </p>
          </div>

          <div>
            <div className="flex items-center justify-between text-xs mb-1.5">
              <span className="text-slate-600 dark:text-slate-300 font-medium">LRU DNS Cache & Ring Log</span>
              <span className="font-mono tabular-nums text-slate-900 dark:text-slate-100 font-semibold">
                {hardware.cacheEntries}/{hardware.cacheMaxSlots}
              </span>
            </div>
            <div className="h-2 bg-slate-200 dark:bg-slate-800 rounded overflow-hidden">
              <div
                className="h-full bg-slate-600 dark:bg-slate-400 transition-all duration-150"
                style={{
                  width: `${Math.max(4, (hardware.cacheEntries / Math.max(1, hardware.cacheMaxSlots)) * 100)}%`,
                }}
              />
            </div>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-1 font-mono tabular-nums">
              Ring log: {hardware.ringEntries}/{hardware.ringMaxSlots} slots
            </p>
          </div>

          <div className="flex flex-col justify-between">
            <div className="flex items-center justify-between text-xs">
              <span className="text-slate-600 dark:text-slate-300 font-medium inline-flex items-center gap-1.5">
                <Wifi className="w-3.5 h-3.5 text-slate-400" aria-hidden="true" />
                Interface
              </span>
              <span className="font-mono tabular-nums text-slate-900 dark:text-slate-100">
                {hardware.linkLabel}
              </span>
            </div>
            <div className="flex items-center justify-between text-xs mt-2">
              <span className="text-slate-600 dark:text-slate-300 font-medium inline-flex items-center gap-1.5">
                <HardDrive className="w-3.5 h-3.5 text-slate-400" aria-hidden="true" />
                SoC Temp / Power
              </span>
              <span className="font-mono tabular-nums text-slate-900 dark:text-slate-100">
                {hardware.cpuTempC}°C · ~{budget.board.typicalPowerMw} mW
              </span>
            </div>
          </div>
        </div>
      </section>

      {/* Charts Row: Queries Over 24h + Query Types */}
      <section className="grid grid-cols-1 lg:grid-cols-3 gap-4">
        <div className="lg:col-span-2 bg-white dark:bg-slate-900 border border-[#d2d6de] dark:border-slate-700 rounded-md p-4">
          <div className="flex items-center justify-between gap-2 mb-4">
            <div>
              <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                Total Queries Over Last 24 Hours
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Forwarded · Cached · Sinkholed by ESP32 PHG1 Gravity
              </p>
            </div>
            <button
              type="button"
              onClick={() => onNavigate('queries')}
              className="text-xs font-medium text-[#96060c] dark:text-red-400 hover:underline whitespace-nowrap shrink-0 cursor-pointer"
            >
              Inspect Live Query Log
            </button>
          </div>
          <div className="h-64 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={summary.history} margin={{ top: 4, right: 8, left: -16, bottom: 0 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="#94a3b8" strokeOpacity={0.22} />
                <XAxis dataKey="label" tick={{ fontSize: 11, fill: '#64748b' }} interval={2} />
                <YAxis tick={{ fontSize: 11, fill: '#64748b' }} />
                <Tooltip
                  contentStyle={{
                    backgroundColor: '#1e293b',
                    borderColor: '#334155',
                    borderRadius: '6px',
                    color: '#f8fafc',
                    fontSize: '12px',
                  }}
                />
                <Bar dataKey="forwarded" stackId="a" name="Forwarded" fill="#00a65a" />
                <Bar dataKey="cached" stackId="a" name="Cached" fill="#00c0ef" />
                <Bar dataKey="blocked" stackId="a" name="Blocked" fill="#dd4b39" radius={[2, 2, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </div>

        <div className="bg-white dark:bg-slate-900 border border-[#d2d6de] dark:border-slate-700 rounded-md p-4 flex flex-col">
          <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
            Query Types (Ring Buffer)
          </h2>
          <p className="text-xs text-slate-500 dark:text-slate-400 mb-3">
            RFC 1035 QTYPE distribution handled by lwIP port 53
          </p>
          {queryTypeEntries.length === 0 ? (
            <div className="flex-1 flex items-center justify-center text-xs text-slate-500">
              No queries in ring buffer yet.
            </div>
          ) : (
            <div className="flex-1 flex flex-col justify-between">
              <div className="h-44 w-full">
                <ResponsiveContainer width="100%" height="100%">
                  <PieChart>
                    <Pie
                      data={queryTypeEntries}
                      dataKey="value"
                      nameKey="name"
                      innerRadius={44}
                      outerRadius={72}
                      paddingAngle={2}
                    >
                      {queryTypeEntries.map((entry, idx) => (
                        <Cell
                          key={entry.name}
                          fill={QUERY_TYPE_COLORS[idx % QUERY_TYPE_COLORS.length]}
                        />
                      ))}
                    </Pie>
                    <Tooltip
                      contentStyle={{
                        backgroundColor: '#1e293b',
                        borderColor: '#334155',
                        borderRadius: '6px',
                        color: '#f8fafc',
                        fontSize: '12px',
                      }}
                    />
                  </PieChart>
                </ResponsiveContainer>
              </div>
              <div className="grid grid-cols-2 gap-2 pt-2 border-t border-slate-200 dark:border-slate-800 text-xs">
                {queryTypeEntries.map((entry, idx) => (
                  <div key={entry.name} className="flex items-center justify-between gap-2">
                    <span className="inline-flex items-center gap-1.5 text-slate-700 dark:text-slate-300">
                      <span
                        className="w-2.5 h-2.5 rounded-xs shrink-0"
                        style={{ backgroundColor: QUERY_TYPE_COLORS[idx % QUERY_TYPE_COLORS.length] }}
                      />
                      {entry.name}
                    </span>
                    <span className="font-mono tabular-nums font-medium text-slate-900 dark:text-slate-100">
                      {entry.value}
                    </span>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      </section>

      {/* Top Permitted, Top Blocked & Top Clients */}
      <section className="grid grid-cols-1 lg:grid-cols-3 gap-4">
        {/* Top Permitted Domains */}
        <div className="bg-white dark:bg-slate-900 border border-[#d2d6de] dark:border-slate-700 rounded-md overflow-hidden">
          <div className="px-4 py-3 border-b border-slate-200 dark:border-slate-800">
            <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
              Top Permitted Domains
            </h2>
          </div>
          {summary.topPermitted.length === 0 ? (
            <p className="p-4 text-xs text-slate-500">No permitted queries recorded.</p>
          ) : (
            <table className="w-full text-xs">
              <thead>
                <tr className="border-b border-slate-200 dark:border-slate-800 text-slate-500 dark:text-slate-400">
                  <th className="text-left font-medium px-4 py-2">Domain</th>
                  <th className="text-right font-medium px-3 py-2">Hits</th>
                  <th className="text-right font-medium px-4 py-2">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {summary.topPermitted.map((row) => (
                  <tr key={row.key} className="hover:bg-slate-50 dark:hover:bg-slate-800/60">
                    <td className="px-4 py-2 font-mono text-slate-800 dark:text-slate-200 truncate max-w-[170px]" title={row.key}>
                      <div>{row.key}</div>
                      <div className="h-1 bg-slate-100 dark:bg-slate-800 rounded mt-1 overflow-hidden">
                        <div
                          className="h-full bg-[#00a65a]"
                          style={{ width: `${(row.count / maxPermitted) * 100}%` }}
                        />
                      </div>
                    </td>
                    <td className="px-3 py-2 text-right font-mono tabular-nums text-slate-700 dark:text-slate-300">
                      {row.count}
                    </td>
                    <td className="px-4 py-2 text-right">
                      <button
                        type="button"
                        onClick={() => onQuickRule(row.key, 1)}
                        className="text-xs font-medium text-[#dd4b39] hover:underline whitespace-nowrap cursor-pointer"
                        aria-label={`Denylist ${row.key}`}
                      >
                        Deny
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>

        {/* Top Blocked Domains */}
        <div className="bg-white dark:bg-slate-900 border border-[#d2d6de] dark:border-slate-700 rounded-md overflow-hidden">
          <div className="px-4 py-3 border-b border-slate-200 dark:border-slate-800">
            <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
              Top Blocked Domains
            </h2>
          </div>
          {summary.topBlocked.length === 0 ? (
            <p className="p-4 text-xs text-slate-500">No blocked queries recorded.</p>
          ) : (
            <table className="w-full text-xs">
              <thead>
                <tr className="border-b border-slate-200 dark:border-slate-800 text-slate-500 dark:text-slate-400">
                  <th className="text-left font-medium px-4 py-2">Domain</th>
                  <th className="text-right font-medium px-3 py-2">Hits</th>
                  <th className="text-right font-medium px-4 py-2">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {summary.topBlocked.map((row) => (
                  <tr key={row.key} className="hover:bg-slate-50 dark:hover:bg-slate-800/60">
                    <td className="px-4 py-2 font-mono text-slate-800 dark:text-slate-200 truncate max-w-[170px]" title={row.key}>
                      <div>{row.key}</div>
                      <div className="h-1 bg-slate-100 dark:bg-slate-800 rounded mt-1 overflow-hidden">
                        <div
                          className="h-full bg-[#dd4b39]"
                          style={{ width: `${(row.count / maxBlocked) * 100}%` }}
                        />
                      </div>
                    </td>
                    <td className="px-3 py-2 text-right font-mono tabular-nums text-slate-700 dark:text-slate-300">
                      {row.count}
                    </td>
                    <td className="px-4 py-2 text-right">
                      <button
                        type="button"
                        onClick={() => onQuickRule(row.key, 0)}
                        className="text-xs font-medium text-[#00a65a] hover:underline whitespace-nowrap inline-flex items-center gap-0.5 cursor-pointer"
                        aria-label={`Allowlist ${row.key}`}
                      >
                        <Check className="w-3 h-3" aria-hidden="true" />
                        Allow
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>

        {/* Top Clients */}
        <div className="bg-white dark:bg-slate-900 border border-[#d2d6de] dark:border-slate-700 rounded-md overflow-hidden">
          <div className="px-4 py-3 border-b border-slate-200 dark:border-slate-800">
            <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
              Top LAN Clients
            </h2>
          </div>
          {summary.topClients.length === 0 ? (
            <p className="p-4 text-xs text-slate-500">No client activity in ring buffer.</p>
          ) : (
            <table className="w-full text-xs">
              <thead>
                <tr className="border-b border-slate-200 dark:border-slate-800 text-slate-500 dark:text-slate-400">
                  <th className="text-left font-medium px-4 py-2">Client</th>
                  <th className="text-right font-medium px-4 py-2">Requests</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {summary.topClients.map((row) => (
                  <tr key={row.key} className="hover:bg-slate-50 dark:hover:bg-slate-800/60">
                    <td className="px-4 py-2">
                      <div className="font-medium text-slate-800 dark:text-slate-200">
                        {row.label || row.key}
                      </div>
                      <div className="text-[11px] font-mono text-slate-500 dark:text-slate-400">
                        {row.key}
                      </div>
                      <div className="h-1 bg-slate-100 dark:bg-slate-800 rounded mt-1 overflow-hidden">
                        <div
                          className="h-full bg-[#00c0ef]"
                          style={{ width: `${(row.count / maxClient) * 100}%` }}
                        />
                      </div>
                    </td>
                    <td className="px-4 py-2 text-right font-mono tabular-nums text-slate-700 dark:text-slate-300">
                      {row.count}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>
      </section>
    </div>
  );
};
