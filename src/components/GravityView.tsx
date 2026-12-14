import React, { useState } from 'react';
import { Download, Play, Plus, Search, Trash2 } from 'lucide-react';
import { api } from '../api';
import type { AdlistRecord, SearchResult, SummaryStats } from '../engine/types';

interface GravityViewProps {
  adlists: AdlistRecord[];
  summary: SummaryStats;
  onCompiled: (summary: SummaryStats) => void;
  onRefresh: () => Promise<void>;
  onNotify: (msg: string) => void;
}

const ADLIST_STATUS_TEXT: Record<AdlistRecord['status'], string> = {
  0: 'Pending compile',
  1: 'Downloaded & updated',
  2: 'Unchanged (cached)',
  3: 'Built-in bundle',
  4: 'Download failed',
};

export const GravityView: React.FC<GravityViewProps> = ({
  adlists,
  summary,
  onCompiled,
  onRefresh,
  onNotify,
}) => {
  const [newUrl, setNewUrl] = useState('');
  const [newType, setNewType] = useState<0 | 1>(0);
  const [newComment, setNewComment] = useState('');
  const [addError, setAddError] = useState('');

  const [compiling, setCompiling] = useState(false);
  const [compileLogs, setCompileLogs] = useState<string[]>([
    `[i] Active PHG1 Binary: ${summary.gravity.domainsBeingBlocked.toLocaleString()} gravity + ${summary.gravity.antigravityDomains.toLocaleString()} antigravity domains`,
    `[✓] Image size: ${(summary.gravity.binarySizeBytes / 1024).toFixed(1)} KB | CRC32: ${summary.gravity.crc32Hex}`,
  ]);

  // `pihole -q` search tool
  const [queryTerm, setQueryTerm] = useState('doubleclick.net');
  const [queryPartial, setQueryPartial] = useState(false);
  const [searchResult, setSearchResult] = useState<SearchResult | null>(null);
  const [searching, setSearching] = useState(false);

  const handleAddAdlist = async (e: React.FormEvent) => {
    e.preventDefault();
    setAddError('');
    try {
      await api.addList({ address: newUrl.trim(), type: newType, comment: newComment });
      setNewUrl('');
      setNewComment('');
      await onRefresh();
      onNotify('Adlist added — run Compile PHG1 Gravity to pack it into gravity.phg1.bin');
    } catch (err) {
      setAddError(err instanceof Error ? err.message : 'Failed to add adlist');
    }
  };

  const handleCompile = async (attemptRemote: boolean) => {
    setCompiling(true);
    setCompileLogs(['[i] Starting PHG1 binary Gravity compilation...']);
    try {
      const res = await api.compileGravity(attemptRemote);
      setCompileLogs(res.logs);
      onCompiled(res.summary);
      await onRefresh();
      onNotify(
        `Compiled PHG1 Gravity (${res.gravityCount.toLocaleString()} domains, ${(
          res.binarySizeBytes / 1024
        ).toFixed(1)} KB)`
      );
    } catch (err) {
      setCompileLogs([`[✗] Gravity compilation failed: ${err instanceof Error ? err.message : 'Error'}`]);
    } finally {
      setCompiling(false);
    }
  };

  const handleSearch = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!queryTerm.trim()) return;
    setSearching(true);
    try {
      const res = await api.searchLists(queryTerm.trim(), queryPartial);
      setSearchResult(res);
    } finally {
      setSearching(false);
    }
  };

  return (
    <div className="space-y-5">
      {/* PHG1 Binary Gravity Compiler Card */}
      <section className="bg-white dark:bg-slate-900 border border-[#d2d6de] dark:border-slate-700 rounded-md p-4">
        <div className="flex flex-wrap items-start justify-between gap-4 pb-3 border-b border-slate-200 dark:border-slate-800">
          <div>
            <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
              PHG1 Binary Gravity Compiler (`pihole -g` → ESP32 Flash Image)
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
              Parses hosts &amp; ABP <span className="font-mono">||domain^</span> lists, computes 64-bit FNV-1a hashes, packs an SRAM Bloom filter, and outputs a ready-to-flash binary partition.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              disabled={compiling}
              onClick={() => handleCompile(true)}
              className="px-4 py-2 text-xs font-semibold text-white bg-[#96060c] hover:bg-[#7d050a] disabled:opacity-50 rounded inline-flex items-center gap-1.5 whitespace-nowrap cursor-pointer"
            >
              <Play className="w-3.5 h-3.5" aria-hidden="true" />
              {compiling ? 'Compiling PHG1...' : 'Compile PHG1 Gravity'}
            </button>
            <a
              href="/api/gravity/export.bin"
              download="gravity.phg1.bin"
              className="px-3.5 py-2 text-xs font-medium text-slate-700 dark:text-slate-200 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 rounded border border-slate-200 dark:border-slate-700 inline-flex items-center gap-1.5 whitespace-nowrap"
            >
              <Download className="w-3.5 h-3.5" aria-hidden="true" />
              Download gravity.phg1.bin ({(summary.gravity.binarySizeBytes / 1024).toFixed(1)} KB)
            </a>
          </div>
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-4 gap-4 py-3 text-xs border-b border-slate-200 dark:border-slate-800">
          <div>
            <span className="text-slate-500 dark:text-slate-400 block">Gravity Domains</span>
            <span className="font-mono tabular-nums font-semibold text-slate-900 dark:text-slate-100 text-sm">
              {summary.gravity.domainsBeingBlocked.toLocaleString()}
            </span>
          </div>
          <div>
            <span className="text-slate-500 dark:text-slate-400 block">Antigravity (Allow)</span>
            <span className="font-mono tabular-nums font-semibold text-slate-900 dark:text-slate-100 text-sm">
              {summary.gravity.antigravityDomains.toLocaleString()}
            </span>
          </div>
          <div>
            <span className="text-slate-500 dark:text-slate-400 block">SRAM Bloom Bitset</span>
            <span className="font-mono tabular-nums font-semibold text-slate-900 dark:text-slate-100 text-sm">
              {(summary.gravity.bloomBytes / 1024).toFixed(0)} KB (k={summary.gravity.bloomK})
            </span>
          </div>
          <div>
            <span className="text-slate-500 dark:text-slate-400 block">Payload CRC32</span>
            <span className="font-mono tabular-nums font-semibold text-slate-900 dark:text-slate-100 text-sm">
              {summary.gravity.crc32Hex}
            </span>
          </div>
        </div>

        <div
          className="mt-3 bg-[#1a2226] text-slate-200 rounded p-3 font-mono text-xs max-h-52 overflow-y-auto space-y-1"
          aria-live="polite"
        >
          {compileLogs.map((line, i) => (
            <div
              key={`${i}-${line.slice(0, 16)}`}
              className={
                line.includes('[✓]')
                  ? 'text-emerald-400'
                  : line.includes('[✗]')
                    ? 'text-red-400'
                    : 'text-slate-300'
              }
            >
              {line}
            </div>
          ))}
        </div>
      </section>

      {/* Adlists CRUD Table */}
      <section className="bg-white dark:bg-slate-900 border border-[#d2d6de] dark:border-slate-700 rounded-md p-4 space-y-4">
        <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
          Configured Adlists (Blocklists &amp; Antigravity Allowlists)
        </h2>

        <form onSubmit={handleAddAdlist} className="grid grid-cols-1 md:grid-cols-12 gap-3 items-end">
          <div className="md:col-span-5">
            <label htmlFor="adlist-url" className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
              Remote List URL
            </label>
            <input
              id="adlist-url"
              type="url"
              value={newUrl}
              onChange={(e) => setNewUrl(e.target.value)}
              placeholder="https://raw.githubusercontent.com/.../hosts"
              className="w-full px-3 py-2 text-xs font-mono bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded text-slate-900 dark:text-slate-100"
              required
            />
          </div>
          <div className="md:col-span-2">
            <label htmlFor="adlist-type" className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
              List Type
            </label>
            <select
              id="adlist-type"
              value={newType}
              onChange={(e) => setNewType(Number(e.target.value) as 0 | 1)}
              className="w-full px-2.5 py-2 text-xs bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded text-slate-900 dark:text-slate-100"
            >
              <option value={0}>Blocklist (Gravity)</option>
              <option value={1}>Allowlist (Antigravity)</option>
            </select>
          </div>
          <div className="md:col-span-3">
            <label htmlFor="adlist-comment" className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
              Comment
            </label>
            <input
              id="adlist-comment"
              type="text"
              value={newComment}
              onChange={(e) => setNewComment(e.target.value)}
              placeholder="Optional description"
              className="w-full px-3 py-2 text-xs bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded text-slate-900 dark:text-slate-100"
            />
          </div>
          <div className="md:col-span-2">
            <button
              type="submit"
              className="w-full px-4 py-2 text-xs font-semibold text-white bg-[#96060c] hover:bg-[#7d050a] rounded inline-flex items-center justify-center gap-1.5 cursor-pointer"
            >
              <Plus className="w-3.5 h-3.5" aria-hidden="true" />
              Add List
            </button>
          </div>
          {addError && <p className="md:col-span-12 text-xs text-[#dd4b39]">{addError}</p>}
        </form>

        <div className="overflow-x-auto">
          <table className="w-full text-xs">
            <thead className="bg-slate-50 dark:bg-slate-800/70 border-y border-slate-200 dark:border-slate-700 text-slate-500 dark:text-slate-400">
              <tr>
                <th className="text-left font-medium px-3 py-2">Address &amp; Comment</th>
                <th className="text-left font-medium px-3 py-2">Type</th>
                <th className="text-right font-medium px-3 py-2">Domains</th>
                <th className="text-left font-medium px-3 py-2">Last Status</th>
                <th className="text-center font-medium px-3 py-2">Enabled</th>
                <th className="text-right font-medium px-3 py-2">Delete</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
              {adlists.map((list) => (
                <tr key={list.id} className="hover:bg-slate-50 dark:hover:bg-slate-800/50">
                  <td className="px-3 py-2.5 max-w-[340px]">
                    <div className="font-mono text-slate-900 dark:text-slate-100 truncate" title={list.address}>
                      {list.address}
                    </div>
                    <div className="text-[11px] text-slate-500 dark:text-slate-400">
                      {list.comment || 'No comment'} · {list.abpEntries} ABP entries
                    </div>
                  </td>
                  <td className="px-3 py-2.5 whitespace-nowrap">
                    <span className={list.type === 0 ? 'text-[#dd4b39] dark:text-red-400 font-medium' : 'text-[#00a65a] dark:text-emerald-400 font-medium'}>
                      {list.type === 0 ? 'Blocklist' : 'Allowlist'}
                    </span>
                  </td>
                  <td className="px-3 py-2.5 text-right font-mono tabular-nums text-slate-700 dark:text-slate-300">
                    {list.number.toLocaleString()}
                  </td>
                  <td className="px-3 py-2.5 text-slate-600 dark:text-slate-400 whitespace-nowrap">
                    {ADLIST_STATUS_TEXT[list.status]}
                  </td>
                  <td className="px-3 py-2.5 text-center">
                    <button
                      type="button"
                      onClick={async () => {
                        await api.toggleList(list.id, !list.enabled);
                        await onRefresh();
                      }}
                      className={`text-xs font-medium hover:underline cursor-pointer ${
                        list.enabled ? 'text-[#00a65a] dark:text-emerald-400' : 'text-slate-400'
                      }`}
                    >
                      {list.enabled ? 'Enabled' : 'Disabled'}
                    </button>
                  </td>
                  <td className="px-3 py-2.5 text-right">
                    <button
                      type="button"
                      aria-label={`Delete adlist ${list.address}`}
                      onClick={async () => {
                        await api.deleteList(list.id);
                        await onRefresh();
                        onNotify('Removed adlist');
                      }}
                      className="p-1 text-slate-400 hover:text-[#dd4b39] cursor-pointer"
                    >
                      <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      {/* `pihole -q` Query Adlists Tool */}
      <section className="bg-white dark:bg-slate-900 border border-[#d2d6de] dark:border-slate-700 rounded-md p-4 space-y-3">
        <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
          Query Adlists (`pihole -q`)
        </h2>
        <form onSubmit={handleSearch} className="flex flex-wrap items-center gap-3">
          <div className="relative flex-1 min-w-[220px]">
            <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" aria-hidden="true" />
            <input
              type="text"
              aria-label="Search domain in adlists"
              value={queryTerm}
              onChange={(e) => setQueryTerm(e.target.value)}
              placeholder="Enter domain (e.g. doubleclick.net)"
              className="w-full pl-8 pr-3 py-2 text-xs font-mono bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded text-slate-900 dark:text-slate-100"
            />
          </div>
          <label className="inline-flex items-center gap-1.5 text-xs text-slate-700 dark:text-slate-300 cursor-pointer">
            <input
              type="checkbox"
              checked={queryPartial}
              onChange={(e) => setQueryPartial(e.target.checked)}
            />
            <span>Partial match (--partial)</span>
          </label>
          <button
            type="submit"
            disabled={searching}
            className="px-4 py-2 text-xs font-semibold text-white bg-slate-800 dark:bg-slate-700 hover:bg-slate-900 rounded cursor-pointer"
          >
            {searching ? 'Searching...' : 'Search Lists'}
          </button>
        </form>

        {searchResult && (
          <div className="pt-2 border-t border-slate-200 dark:border-slate-800 space-y-2 text-xs">
            <p className="text-slate-600 dark:text-slate-400">
              Found <strong className="font-mono text-slate-900 dark:text-slate-100">{searchResult.domains.length}</strong> custom rule(s) and{' '}
              <strong className="font-mono text-slate-900 dark:text-slate-100">{searchResult.gravity.length}</strong> PHG1 Gravity entry(s){' '}
              {searchResult.partial ? 'partially' : 'exactly'} matching{' '}
              <span className="font-mono text-slate-900 dark:text-slate-100">{searchResult.domain}</span>.
            </p>
            {searchResult.domains.length > 0 && (
              <ul className="space-y-1 font-mono text-[11px]">
                {searchResult.domains.map((d, idx) => (
                  <li key={idx} className="text-emerald-700 dark:text-emerald-400">
                    - {d.domain} ({d.kind} {d.type})
                  </li>
                ))}
              </ul>
            )}
            {searchResult.gravity.length > 0 && (
              <ul className="space-y-1 font-mono text-[11px] max-h-40 overflow-y-auto">
                {searchResult.gravity.map((g, idx) => (
                  <li
                    key={idx}
                    className={
                      g.type === 'block'
                        ? 'text-[#dd4b39] dark:text-red-400'
                        : 'text-[#00a65a] dark:text-emerald-400'
                    }
                  >
                    - {g.domain} [{g.type}] ← {g.address}
                  </li>
                ))}
              </ul>
            )}
          </div>
        )}
      </section>
    </div>
  );
};
