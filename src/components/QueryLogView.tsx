import React, { useEffect, useState } from 'react';
import { Activity, Play, RefreshCw, Search, ShieldAlert, ShieldCheck, Square } from 'lucide-react';
import { api } from '../api';
import type { ClientRecord, DnsRecordType, QueryLogItem, QueryStatusCode, SummaryStats } from '../engine/types';

interface QueryLogViewProps {
  clients: ClientRecord[];
  onStateChanged: (summary: SummaryStats) => void;
  onQuickRule: (domain: string, type: 0 | 1) => Promise<void>;
  onNotify: (msg: string) => void;
}

const STATUS_META: Record<QueryStatusCode, { label: string; colorClass: string }> = {
  BLOCKED_GRAVITY: { label: 'Blocked (PHG1 Gravity)', colorClass: 'text-[#dd4b39] dark:text-red-400' },
  BLOCKED_EXACT: { label: 'Blocked (Exact Deny)', colorClass: 'text-[#dd4b39] dark:text-red-400' },
  BLOCKED_WILDCARD: { label: 'Blocked (Suffix Wildcard)', colorClass: 'text-[#dd4b39] dark:text-red-400' },
  ALLOWED_EXACT: { label: 'Permitted (Exact Allow)', colorClass: 'text-[#00a65a] dark:text-emerald-400' },
  ALLOWED_WILDCARD: { label: 'Permitted (Suffix Allow)', colorClass: 'text-[#00a65a] dark:text-emerald-400' },
  ALLOWED_ANTIGRAV: { label: 'Permitted (Antigravity)', colorClass: 'text-[#00a65a] dark:text-emerald-400' },
  LOCAL_DNS: { label: 'Local DNS / CNAME', colorClass: 'text-[#0284c7] dark:text-sky-400' },
  CACHED: { label: 'OK (LRU Cache)', colorClass: 'text-[#0284c7] dark:text-sky-400' },
  FORWARDED: { label: 'OK (Forwarded)', colorClass: 'text-[#00a65a] dark:text-emerald-400' },
  BLOCKING_DISABLED: { label: 'Bypassed (Paused)', colorClass: 'text-[#d97706] dark:text-amber-400' },
};

function formatTime(tsSec: number): string {
  return new Date(tsSec * 1000).toLocaleTimeString([], {
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hour12: false,
  });
}

export const QueryLogView: React.FC<QueryLogViewProps> = ({
  clients,
  onStateChanged,
  onQuickRule,
  onNotify,
}) => {
  const [queries, setQueries] = useState<QueryLogItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [selectedQuery, setSelectedQuery] = useState<QueryLogItem | null>(null);

  // Simulator controls
  const [simDomain, setSimDomain] = useState('googleads.g.doubleclick.net');
  const [simType, setSimType] = useState<DnsRecordType>('A');
  const [simClient, setSimClient] = useState('192.168.1.10');
  const [liveLookup, setLiveLookup] = useState(false);
  const [simBusy, setSimBusy] = useState(false);
  const [autoStream, setAutoStream] = useState(false);

  // Filters
  const [searchFilter, setSearchFilter] = useState('');
  const [statusFilter, setStatusFilter] = useState<'ALL' | 'BLOCKED' | 'PERMITTED'>('ALL');
  const [typeFilter, setTypeFilter] = useState<string>('ALL');

  const loadQueries = async () => {
    try {
      const res = await api.getQueries({
        search: searchFilter || undefined,
        status: statusFilter,
        type: typeFilter,
      });
      setQueries(res.queries);
      setSelectedQuery((prev) =>
        prev ? res.queries.find((q) => q.id === prev.id) ?? res.queries[0] ?? null : res.queries[0] ?? null
      );
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadQueries();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [searchFilter, statusFilter, typeFilter]);

  useEffect(() => {
    if (!autoStream) return;
    const id = window.setInterval(async () => {
      try {
        const res = await api.simulateBurst(2);
        onStateChanged(res.summary);
        await loadQueries();
      } catch {
        setAutoStream(false);
      }
    }, 2500);
    return () => window.clearInterval(id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [autoStream]);

  const handleSimulate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!simDomain.trim()) return;
    setSimBusy(true);
    try {
      const res = await api.simulateQuery({
        domain: simDomain.trim(),
        type: simType,
        clientIp: simClient,
        liveLookup,
      });
      onStateChanged(res.summary);
      setSelectedQuery(res.entry);
      await loadQueries();
      onNotify(`Evaluated ${res.entry.domain} -> ${STATUS_META[res.entry.status].label} (${res.entry.latencyUs} µs)`);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Simulation failed');
    } finally {
      setSimBusy(false);
    }
  };

  const handleBurst = async () => {
    const res = await api.simulateBurst(5);
    onStateChanged(res.summary);
    await loadQueries();
    onNotify(`Simulated 5 LAN DNS packets across ${clients.length} clients`);
  };

  return (
    <div className="space-y-5">
      {/* Live RFC 1035 DNS Packet Simulator */}
      <section className="bg-white dark:bg-slate-900 border border-[#d2d6de] dark:border-slate-700 rounded-md p-4">
        <div className="flex flex-wrap items-center justify-between gap-3 mb-3">
          <div>
            <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
              Live ESP32 RFC 1035 DNS Packet Simulator
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Send a DNS lookup through the 6-stage lwIP + PHG1 Bloom/Binary Search pipeline and inspect exact MCU execution trace.
            </p>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={handleBurst}
              className="px-3 py-1.5 text-xs font-medium text-slate-700 dark:text-slate-200 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 rounded border border-slate-200 dark:border-slate-700 whitespace-nowrap shrink-0 cursor-pointer"
            >
              Send 5 LAN Packets
            </button>
            <button
              type="button"
              onClick={() => setAutoStream((v) => !v)}
              className={`px-3 py-1.5 text-xs font-medium rounded border whitespace-nowrap shrink-0 inline-flex items-center gap-1.5 cursor-pointer ${
                autoStream
                  ? 'bg-[#dd4b39] text-white border-[#dd4b39]'
                  : 'bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-200 border-slate-300 dark:border-slate-600 hover:bg-slate-50 dark:hover:bg-slate-700'
              }`}
            >
              {autoStream ? (
                <>
                  <Square className="w-3 h-3" aria-hidden="true" />
                  Stop Traffic Stream
                </>
              ) : (
                <>
                  <Activity className="w-3.5 h-3.5" aria-hidden="true" />
                  Stream LAN Traffic
                </>
              )}
            </button>
          </div>
        </div>

        <form onSubmit={handleSimulate} className="grid grid-cols-1 md:grid-cols-12 gap-3 items-end">
          <div className="md:col-span-5">
            <label htmlFor="sim-domain" className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
              Query Domain (QNAME)
            </label>
            <input
              id="sim-domain"
              type="text"
              value={simDomain}
              onChange={(e) => setSimDomain(e.target.value)}
              placeholder="e.g. ads.doubleclick.net or github.com"
              className="w-full px-3 py-2 text-xs font-mono bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-[#96060c]"
              required
            />
          </div>

          <div className="md:col-span-2">
            <label htmlFor="sim-type" className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
              Record Type
            </label>
            <select
              id="sim-type"
              value={simType}
              onChange={(e) => setSimType(e.target.value as DnsRecordType)}
              className="w-full px-2.5 py-2 text-xs font-mono bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded text-slate-900 dark:text-slate-100"
            >
              <option value="A">A</option>
              <option value="AAAA">AAAA</option>
              <option value="HTTPS">HTTPS</option>
              <option value="TXT">TXT</option>
              <option value="PTR">PTR</option>
            </select>
          </div>

          <div className="md:col-span-3">
            <label htmlFor="sim-client" className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
              Source Client (Group Policy)
            </label>
            <select
              id="sim-client"
              value={simClient}
              onChange={(e) => setSimClient(e.target.value)}
              className="w-full px-2.5 py-2 text-xs font-mono bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded text-slate-900 dark:text-slate-100"
            >
              {clients.map((c) => (
                <option key={c.id} value={c.ip}>
                  {c.ip} ({c.hostname})
                </option>
              ))}
            </select>
          </div>

          <div className="md:col-span-2">
            <button
              type="submit"
              disabled={simBusy}
              className="w-full px-4 py-2 text-xs font-semibold text-white bg-[#96060c] hover:bg-[#7d050a] disabled:opacity-50 rounded inline-flex items-center justify-center gap-1.5 whitespace-nowrap cursor-pointer"
            >
              <Play className="w-3.5 h-3.5" aria-hidden="true" />
              {simBusy ? 'Running...' : 'Run DNS Lookup'}
            </button>
          </div>

          <div className="md:col-span-12 flex flex-wrap items-center justify-between gap-2 pt-1 text-xs text-slate-600 dark:text-slate-400">
            <label className="inline-flex items-center gap-2 cursor-pointer">
              <input
                type="checkbox"
                checked={liveLookup}
                onChange={(e) => setLiveLookup(e.target.checked)}
                className="rounded border-slate-300"
              />
              <span>Resolve permitted queries via live upstream DNS</span>
            </label>
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-slate-500">Quick test:</span>
              {['googleads.g.doubleclick.net', 'log-va.tiktokv.com', 'us-east.samsungacr.com', 'dns.lan', 'docs.espressif.com'].map(
                (preset) => (
                  <button
                    key={preset}
                    type="button"
                    onClick={() => setSimDomain(preset)}
                    className="font-mono text-[11px] text-[#0284c7] dark:text-sky-400 hover:underline cursor-pointer"
                  >
                    {preset}
                  </button>
                )
              )}
            </div>
          </div>
        </form>
      </section>

      {/* Main Split: Query Log Table + Selected Pipeline Trace */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-4 items-start">
        <section className="xl:col-span-8 bg-white dark:bg-slate-900 border border-[#d2d6de] dark:border-slate-700 rounded-md overflow-hidden">
          <div className="p-3 border-b border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-3">
            <div className="relative flex-1 min-w-[200px]">
              <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" aria-hidden="true" />
              <input
                type="text"
                aria-label="Filter query log by domain or client"
                value={searchFilter}
                onChange={(e) => setSearchFilter(e.target.value)}
                placeholder="Filter by domain or client IP..."
                className="w-full pl-8 pr-3 py-1.5 text-xs bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-700 rounded text-slate-900 dark:text-slate-100"
              />
            </div>

            <div className="flex items-center gap-1 p-0.5 bg-slate-100 dark:bg-slate-800 rounded">
              {(['ALL', 'BLOCKED', 'PERMITTED'] as const).map((tab) => (
                <button
                  key={tab}
                  type="button"
                  onClick={() => setStatusFilter(tab)}
                  className={`px-2.5 py-1 text-xs font-medium rounded transition-colors cursor-pointer ${
                    statusFilter === tab
                      ? 'bg-white dark:bg-slate-700 text-slate-900 dark:text-white shadow-xs'
                      : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                  }`}
                >
                  {tab === 'ALL' ? 'All' : tab === 'BLOCKED' ? 'Blocked' : 'Permitted'}
                </button>
              ))}
            </div>

            <select
              aria-label="Filter by DNS record type"
              value={typeFilter}
              onChange={(e) => setTypeFilter(e.target.value)}
              className="px-2 py-1.5 text-xs font-mono bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-700 rounded text-slate-900 dark:text-slate-100"
            >
              <option value="ALL">All Types</option>
              <option value="A">A</option>
              <option value="AAAA">AAAA</option>
              <option value="HTTPS">HTTPS</option>
              <option value="TXT">TXT</option>
            </select>

            <button
              type="button"
              onClick={loadQueries}
              aria-label="Refresh query log"
              className="p-1.5 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 rounded cursor-pointer"
            >
              <RefreshCw className="w-3.5 h-3.5" aria-hidden="true" />
            </button>
          </div>

          <div className="overflow-x-auto max-h-[540px] overflow-y-auto">
            {loading ? (
              <p className="p-6 text-xs text-slate-500 text-center">Loading ESP32 ring buffer...</p>
            ) : queries.length === 0 ? (
              <div className="p-8 text-center">
                <p className="text-sm font-medium text-slate-700 dark:text-slate-300">
                  No queries match the current filter
                </p>
                <p className="text-xs text-slate-500 mt-1">
                  Run a lookup above or click "Send 5 LAN Packets" to populate the ESP32 ring buffer.
                </p>
              </div>
            ) : (
              <table className="w-full text-xs">
                <thead className="bg-slate-50 dark:bg-slate-800/70 sticky top-0 border-b border-slate-200 dark:border-slate-700 text-slate-500 dark:text-slate-400">
                  <tr>
                    <th className="text-left font-medium px-2.5 py-2">Time</th>
                    <th className="text-left font-medium px-2 py-2">Type</th>
                    <th className="text-left font-medium px-2.5 py-2">Domain</th>
                    <th className="text-left font-medium px-2 py-2">Client</th>
                    <th className="text-left font-medium px-2 py-2">Status</th>
                    <th className="text-right font-medium px-2 py-2 whitespace-nowrap">µs</th>
                    <th className="text-right font-medium px-2.5 py-2">Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                  {queries.map((q) => {
                    const isBlocked = q.status.startsWith('BLOCKED');
                    const isSelected = selectedQuery?.id === q.id;
                    return (
                      <tr
                        key={q.id}
                        onClick={() => setSelectedQuery(q)}
                        className={`cursor-pointer transition-colors ${
                          isSelected
                            ? 'bg-red-50/70 dark:bg-red-950/30'
                            : 'hover:bg-slate-50 dark:hover:bg-slate-800/50'
                        }`}
                      >
                        <td className="px-2.5 py-2 font-mono tabular-nums text-slate-500 dark:text-slate-400 whitespace-nowrap">
                          {formatTime(q.timestamp)}
                        </td>
                        <td className="px-2 py-2 font-mono text-slate-700 dark:text-slate-300">
                          {q.type}
                        </td>
                        <td className="px-2.5 py-2 font-mono text-slate-900 dark:text-slate-100 max-w-[165px] truncate" title={q.domain}>
                          {q.domain}
                        </td>
                        <td className="px-2 py-2 font-mono text-slate-600 dark:text-slate-400 whitespace-nowrap">
                          {q.clientIp}
                        </td>
                        <td className={`px-2 py-2 font-medium whitespace-nowrap ${STATUS_META[q.status].colorClass}`}>
                          <span className="inline-flex items-center gap-1">
                            {isBlocked ? (
                              <ShieldAlert className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                            ) : (
                              <ShieldCheck className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                            )}
                            {STATUS_META[q.status].label}
                          </span>
                        </td>
                        <td className="px-2 py-2 text-right font-mono tabular-nums text-slate-600 dark:text-slate-400">
                          {q.latencyUs}
                        </td>
                        <td className="px-2.5 py-2 text-right whitespace-nowrap">
                          <button
                            type="button"
                            aria-label={`${isBlocked ? 'Allowlist' : 'Denylist'} ${q.domain}`}
                            onClick={async (e) => {
                              e.stopPropagation();
                              await onQuickRule(q.domain, isBlocked ? 0 : 1);
                            }}
                            className={`text-xs font-medium hover:underline cursor-pointer ${
                              isBlocked
                                ? 'text-[#00a65a] dark:text-emerald-400'
                                : 'text-[#dd4b39] dark:text-red-400'
                            }`}
                          >
                            {isBlocked ? 'Allow' : 'Deny'}
                          </button>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            )}
          </div>
        </section>

        {/* Pipeline Execution Trace Inspector */}
        <aside className="xl:col-span-4 bg-white dark:bg-slate-900 border border-[#d2d6de] dark:border-slate-700 rounded-md p-4">
          <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
            ESP32 Lookup Pipeline Trace
          </h3>
          {!selectedQuery ? (
            <p className="text-xs text-slate-500 mt-2">Select any query row to inspect FNV-1a 64-bit hashes, Bloom filter bit probes, and binary search steps.</p>
          ) : (
            <div className="mt-3 space-y-3">
              <div className="pb-3 border-b border-slate-200 dark:border-slate-800 space-y-1 text-xs">
                <div className="font-mono font-semibold text-slate-900 dark:text-slate-100 break-all">
                  {selectedQuery.domain}
                </div>
                <div className="text-slate-500 dark:text-slate-400 font-mono tabular-nums">
                  FNV-1a 64: {selectedQuery.trace.fnv1a64Hex}
                </div>
                <div className="text-slate-500 dark:text-slate-400 font-mono tabular-nums">
                  Group Mask: {selectedQuery.trace.clientGroupMaskHex} · Total: {selectedQuery.trace.totalUs} µs
                </div>
                <div className="text-slate-700 dark:text-slate-300 pt-1">
                  Reply: <span className="font-mono">{selectedQuery.reply}</span>
                </div>
              </div>

              <ol className="space-y-2.5 text-xs">
                {selectedQuery.trace.steps.map((step, idx) => (
                  <li
                    key={`${step.stage}-${idx}`}
                    className="pb-2.5 border-b border-slate-100 dark:border-slate-800 last:border-0 last:pb-0"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-medium text-slate-900 dark:text-slate-100">
                        {step.stage}
                      </span>
                      <span className="font-mono tabular-nums text-[11px] text-slate-500">
                        +{step.costUs} µs
                      </span>
                    </div>
                    <p
                      className={`mt-1 font-mono text-[11px] leading-relaxed ${
                        step.outcome === 'block'
                          ? 'text-[#dd4b39] dark:text-red-400'
                          : step.outcome === 'allow'
                            ? 'text-[#00a65a] dark:text-emerald-400'
                            : 'text-slate-600 dark:text-slate-400'
                      }`}
                    >
                      {step.detail}
                    </p>
                  </li>
                ))}
              </ol>

              {selectedQuery.trace.bloomProbedBits.length > 0 && (
                <div className="pt-2 border-t border-slate-200 dark:border-slate-800 text-[11px] font-mono text-slate-500 dark:text-slate-400">
                  Bloom bit offsets probed: [{selectedQuery.trace.bloomProbedBits.join(', ')}]
                </div>
              )}
            </div>
          )}
        </aside>
      </div>
    </div>
  );
};
