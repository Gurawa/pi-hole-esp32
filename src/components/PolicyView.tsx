import React, { useState } from 'react';
import { Plus, Trash2 } from 'lucide-react';
import { api } from '../api';
import type {
  ClientRecord,
  CnameRecord,
  DomainRule,
  GroupRecord,
  LocalDnsRecord,
  RuleType,
} from '../engine/types';

interface PolicyViewProps {
  domains: DomainRule[];
  groups: GroupRecord[];
  clients: ClientRecord[];
  localDns: LocalDnsRecord[];
  cnames: CnameRecord[];
  onRefresh: () => Promise<void>;
  onNotify: (msg: string) => void;
}

const RULE_LABELS: Record<RuleType, { label: string; colorClass: string }> = {
  0: { label: 'Exact Allow', colorClass: 'text-[#00a65a] dark:text-emerald-400' },
  1: { label: 'Exact Deny', colorClass: 'text-[#dd4b39] dark:text-red-400' },
  2: { label: 'Wildcard Allow (Suffix)', colorClass: 'text-[#0284c7] dark:text-sky-400' },
  3: { label: 'Wildcard Deny (Suffix)', colorClass: 'text-[#d97706] dark:text-amber-400' },
};

export const PolicyView: React.FC<PolicyViewProps> = ({
  domains,
  groups,
  clients,
  localDns,
  cnames,
  onRefresh,
  onNotify,
}) => {
  const [subTab, setSubTab] = useState<'domains' | 'groups' | 'clients' | 'localdns'>('domains');

  // Domain form
  const [newDomain, setNewDomain] = useState('');
  const [newRuleType, setNewRuleType] = useState<RuleType>(1);
  const [newRuleComment, setNewRuleComment] = useState('');
  const [newRuleGroups, setNewRuleGroups] = useState<number[]>([0]);
  const [domainError, setDomainError] = useState('');

  // Group form
  const [newGroupName, setNewGroupName] = useState('');
  const [newGroupDesc, setNewGroupDesc] = useState('');

  // Client form
  const [newClientIp, setNewClientIp] = useState('');
  const [newClientHost, setNewClientHost] = useState('');
  const [newClientMac, setNewClientMac] = useState('');
  const [newClientGroups, setNewClientGroups] = useState<number[]>([0]);

  // Local DNS & CNAME forms
  const [newDnsDomain, setNewDnsDomain] = useState('');
  const [newDnsIp, setNewDnsIp] = useState('');
  const [newCnameDom, setNewCnameDom] = useState('');
  const [newCnameTarget, setNewCnameTarget] = useState('');

  const toggleInList = (arr: number[], id: number): number[] =>
    arr.includes(id) ? arr.filter((x) => x !== id) : [...arr, id];

  const handleAddDomain = async (e: React.FormEvent) => {
    e.preventDefault();
    setDomainError('');
    try {
      await api.addDomain({
        domain: newDomain.trim(),
        type: newRuleType,
        comment: newRuleComment,
        groups: newRuleGroups,
      });
      setNewDomain('');
      setNewRuleComment('');
      await onRefresh();
      onNotify(`Added ${RULE_LABELS[newRuleType].label} rule for ${newDomain.trim()}`);
    } catch (err) {
      setDomainError(err instanceof Error ? err.message : 'Failed to add rule');
    }
  };

  const handleAddGroup = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await api.addGroup(newGroupName, newGroupDesc);
      setNewGroupName('');
      setNewGroupDesc('');
      await onRefresh();
      onNotify(`Created hardware bitmask group "${newGroupName.trim()}"`);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Failed to create group');
    }
  };

  const handleAddClient = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await api.addClient({
        ip: newClientIp,
        hostname: newClientHost,
        mac: newClientMac,
        groups: newClientGroups,
      });
      setNewClientIp('');
      setNewClientHost('');
      setNewClientMac('');
      await onRefresh();
      onNotify(`Added client ${newClientIp.trim()}`);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Failed to add client');
    }
  };

  const handleAddLocalDns = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await api.addLocalDns(newDnsDomain, newDnsIp);
      setNewDnsDomain('');
      setNewDnsIp('');
      await onRefresh();
      onNotify(`Added Local DNS A record ${newDnsDomain.trim()} -> ${newDnsIp.trim()}`);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Failed to add Local DNS record');
    }
  };

  const handleAddCname = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await api.addCname(newCnameDom, newCnameTarget);
      setNewCnameDom('');
      setNewCnameTarget('');
      await onRefresh();
      onNotify(`Added CNAME ${newCnameDom.trim()} -> ${newCnameTarget.trim()}`);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Failed to add CNAME record');
    }
  };

  return (
    <div className="space-y-5">
      {/* Sub-navigation segmented bar */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="inline-flex items-center gap-1 p-1 bg-slate-200/80 dark:bg-slate-800 rounded-md">
          {[
            { id: 'domains', label: `Domain Rules (${domains.length})` },
            { id: 'groups', label: `16-Bit Groups (${groups.length}/16)` },
            { id: 'clients', label: `Clients (${clients.length})` },
            { id: 'localdns', label: `Local DNS & CNAME (${localDns.length + cnames.length})` },
          ].map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => setSubTab(tab.id as typeof subTab)}
              className={`px-3 py-1.5 text-xs font-medium rounded whitespace-nowrap transition-colors cursor-pointer ${
                subTab === tab.id
                  ? 'bg-white dark:bg-slate-700 text-slate-900 dark:text-white shadow-xs'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>
        <p className="text-xs text-slate-500 dark:text-slate-400">
          ESP32 evaluates group rules in 1 CPU cycle via <span className="font-mono">(client_mask &amp; rule_mask) != 0</span>
        </p>
      </div>

      {/* DOMAINS TAB */}
      {subTab === 'domains' && (
        <div className="space-y-4">
          <section className="bg-white dark:bg-slate-900 border border-[#d2d6de] dark:border-slate-700 rounded-md p-4">
            <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100 mb-3">
              Add Custom Domain or Suffix Wildcard Rule
            </h2>
            <form onSubmit={handleAddDomain} className="grid grid-cols-1 md:grid-cols-12 gap-3 items-end">
              <div className="md:col-span-4">
                <label htmlFor="new-domain" className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                  Domain
                </label>
                <input
                  id="new-domain"
                  type="text"
                  value={newDomain}
                  onChange={(e) => setNewDomain(e.target.value)}
                  placeholder="e.g. tracker.example.com"
                  className="w-full px-3 py-2 text-xs font-mono bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded text-slate-900 dark:text-slate-100"
                  required
                />
              </div>

              <div className="md:col-span-3">
                <label htmlFor="new-rule-type" className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                  Rule Type
                </label>
                <select
                  id="new-rule-type"
                  value={newRuleType}
                  onChange={(e) => setNewRuleType(Number(e.target.value) as RuleType)}
                  className="w-full px-2.5 py-2 text-xs bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded text-slate-900 dark:text-slate-100"
                >
                  <option value={0}>Exact Allow (type 0)</option>
                  <option value={1}>Exact Deny (type 1)</option>
                  <option value={2}>Wildcard Suffix Allow (type 2)</option>
                  <option value={3}>Wildcard Suffix Deny (type 3)</option>
                </select>
              </div>

              <div className="md:col-span-3">
                <label htmlFor="new-rule-comment" className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                  Comment
                </label>
                <input
                  id="new-rule-comment"
                  type="text"
                  value={newRuleComment}
                  onChange={(e) => setNewRuleComment(e.target.value)}
                  placeholder="Optional note"
                  className="w-full px-3 py-2 text-xs bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded text-slate-900 dark:text-slate-100"
                />
              </div>

              <div className="md:col-span-2">
                <button
                  type="submit"
                  className="w-full px-4 py-2 text-xs font-semibold text-white bg-[#96060c] hover:bg-[#7d050a] rounded inline-flex items-center justify-center gap-1.5 cursor-pointer"
                >
                  <Plus className="w-3.5 h-3.5" aria-hidden="true" />
                  Add Rule
                </button>
              </div>

              <div className="md:col-span-12 flex flex-wrap items-center gap-3 text-xs pt-1">
                <span className="text-slate-500 dark:text-slate-400">Assign to Groups:</span>
                {groups.map((g) => (
                  <label key={g.id} className="inline-flex items-center gap-1.5 text-slate-700 dark:text-slate-300 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={newRuleGroups.includes(g.id)}
                      onChange={() => setNewRuleGroups((prev) => toggleInList(prev, g.id))}
                    />
                    <span>{g.name}</span>
                  </label>
                ))}
              </div>
              {domainError && (
                <p className="md:col-span-12 text-xs text-[#dd4b39] font-medium">{domainError}</p>
              )}
            </form>
          </section>

          <section className="bg-white dark:bg-slate-900 border border-[#d2d6de] dark:border-slate-700 rounded-md overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full text-xs">
                <thead className="bg-slate-50 dark:bg-slate-800/70 border-b border-slate-200 dark:border-slate-700 text-slate-500 dark:text-slate-400">
                  <tr>
                    <th className="text-left font-medium px-4 py-2.5">Domain</th>
                    <th className="text-left font-medium px-3 py-2.5">Type</th>
                    <th className="text-left font-medium px-3 py-2.5">Groups</th>
                    <th className="text-left font-medium px-3 py-2.5">Comment</th>
                    <th className="text-center font-medium px-3 py-2.5">Status</th>
                    <th className="text-right font-medium px-4 py-2.5">Delete</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                  {domains.map((rule) => (
                    <tr key={rule.id} className="hover:bg-slate-50 dark:hover:bg-slate-800/50">
                      <td className="px-4 py-2.5 font-mono text-slate-900 dark:text-slate-100">
                        {rule.domain}
                      </td>
                      <td className={`px-3 py-2.5 font-medium ${RULE_LABELS[rule.type].colorClass}`}>
                        {RULE_LABELS[rule.type].label}
                      </td>
                      <td className="px-3 py-2.5 text-slate-600 dark:text-slate-400">
                        {rule.groups.length === 0
                          ? 'All Groups (0xFFFF)'
                          : rule.groups
                              .map((gid) => groups.find((g) => g.id === gid)?.name ?? `#${gid}`)
                              .join(' · ')}
                      </td>
                      <td className="px-3 py-2.5 text-slate-500 dark:text-slate-400">
                        {rule.comment || '—'}
                      </td>
                      <td className="px-3 py-2.5 text-center">
                        <button
                          type="button"
                          onClick={async () => {
                            await api.updateDomain(rule.id, { enabled: !rule.enabled });
                            await onRefresh();
                          }}
                          className={`text-xs font-medium hover:underline cursor-pointer ${
                            rule.enabled
                              ? 'text-[#00a65a] dark:text-emerald-400'
                              : 'text-slate-400'
                          }`}
                        >
                          {rule.enabled ? 'Enabled' : 'Disabled'}
                        </button>
                      </td>
                      <td className="px-4 py-2.5 text-right">
                        <button
                          type="button"
                          aria-label={`Delete rule ${rule.domain}`}
                          onClick={async () => {
                            await api.deleteDomain(rule.id);
                            await onRefresh();
                            onNotify(`Deleted rule ${rule.domain}`);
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
        </div>
      )}

      {/* GROUPS TAB */}
      {subTab === 'groups' && (
        <div className="space-y-4">
          <section className="bg-white dark:bg-slate-900 border border-[#d2d6de] dark:border-slate-700 rounded-md p-4">
            <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100 mb-3">
              Create Hardware Bitmask Policy Group
            </h2>
            <form onSubmit={handleAddGroup} className="grid grid-cols-1 md:grid-cols-12 gap-3 items-end">
              <div className="md:col-span-4">
                <label htmlFor="group-name" className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                  Group Name
                </label>
                <input
                  id="group-name"
                  type="text"
                  value={newGroupName}
                  onChange={(e) => setNewGroupName(e.target.value)}
                  placeholder="e.g. Guest VLAN"
                  className="w-full px-3 py-2 text-xs bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded text-slate-900 dark:text-slate-100"
                  required
                />
              </div>
              <div className="md:col-span-6">
                <label htmlFor="group-desc" className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                  Description
                </label>
                <input
                  id="group-desc"
                  type="text"
                  value={newGroupDesc}
                  onChange={(e) => setNewGroupDesc(e.target.value)}
                  placeholder="Policy intent for devices in this group"
                  className="w-full px-3 py-2 text-xs bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded text-slate-900 dark:text-slate-100"
                />
              </div>
              <div className="md:col-span-2">
                <button
                  type="submit"
                  className="w-full px-4 py-2 text-xs font-semibold text-white bg-[#96060c] hover:bg-[#7d050a] rounded cursor-pointer"
                >
                  Add Group
                </button>
              </div>
            </form>
          </section>

          <section className="bg-white dark:bg-slate-900 border border-[#d2d6de] dark:border-slate-700 rounded-md overflow-hidden">
            <table className="w-full text-xs">
              <thead className="bg-slate-50 dark:bg-slate-800/70 border-b border-slate-200 dark:border-slate-700 text-slate-500 dark:text-slate-400">
                <tr>
                  <th className="text-left font-medium px-4 py-2.5">Bit Slot</th>
                  <th className="text-left font-medium px-3 py-2.5">Name</th>
                  <th className="text-left font-medium px-3 py-2.5">Description</th>
                  <th className="text-center font-medium px-3 py-2.5">Status</th>
                  <th className="text-right font-medium px-4 py-2.5">Delete</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {groups.map((g) => (
                  <tr key={g.id} className="hover:bg-slate-50 dark:hover:bg-slate-800/50">
                    <td className="px-4 py-2.5 font-mono tabular-nums text-slate-600 dark:text-slate-400">
                      bit {g.id} (0x{(1 << g.id).toString(16).padStart(4, '0')})
                    </td>
                    <td className="px-3 py-2.5 font-medium text-slate-900 dark:text-slate-100">
                      {g.name}
                    </td>
                    <td className="px-3 py-2.5 text-slate-500 dark:text-slate-400">
                      {g.description || '—'}
                    </td>
                    <td className="px-3 py-2.5 text-center">
                      <button
                        type="button"
                        onClick={async () => {
                          await api.toggleGroup(g.id, !g.enabled);
                          await onRefresh();
                        }}
                        className={`text-xs font-medium hover:underline cursor-pointer ${
                          g.enabled ? 'text-[#00a65a] dark:text-emerald-400' : 'text-slate-400'
                        }`}
                      >
                        {g.enabled ? 'Enabled' : 'Disabled'}
                      </button>
                    </td>
                    <td className="px-4 py-2.5 text-right">
                      {g.id === 0 ? (
                        <span className="text-[11px] text-slate-400">Protected</span>
                      ) : (
                        <button
                          type="button"
                          aria-label={`Delete group ${g.name}`}
                          onClick={async () => {
                            await api.deleteGroup(g.id);
                            await onRefresh();
                            onNotify(`Deleted group "${g.name}"`);
                          }}
                          className="p-1 text-slate-400 hover:text-[#dd4b39] cursor-pointer"
                        >
                          <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                        </button>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </section>
        </div>
      )}

      {/* CLIENTS TAB */}
      {subTab === 'clients' && (
        <div className="space-y-4">
          <section className="bg-white dark:bg-slate-900 border border-[#d2d6de] dark:border-slate-700 rounded-md p-4">
            <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100 mb-3">
              Register LAN Client Policy Mapping
            </h2>
            <form onSubmit={handleAddClient} className="grid grid-cols-1 md:grid-cols-12 gap-3 items-end">
              <div className="md:col-span-3">
                <label htmlFor="client-ip" className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                  IPv4 Address
                </label>
                <input
                  id="client-ip"
                  type="text"
                  value={newClientIp}
                  onChange={(e) => setNewClientIp(e.target.value)}
                  placeholder="192.168.1.75"
                  className="w-full px-3 py-2 text-xs font-mono bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded text-slate-900 dark:text-slate-100"
                  required
                />
              </div>
              <div className="md:col-span-4">
                <label htmlFor="client-host" className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                  Hostname
                </label>
                <input
                  id="client-host"
                  type="text"
                  value={newClientHost}
                  onChange={(e) => setNewClientHost(e.target.value)}
                  placeholder="office-desktop.lan"
                  className="w-full px-3 py-2 text-xs font-mono bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded text-slate-900 dark:text-slate-100"
                />
              </div>
              <div className="md:col-span-3">
                <label htmlFor="client-mac" className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                  MAC Address
                </label>
                <input
                  id="client-mac"
                  type="text"
                  value={newClientMac}
                  onChange={(e) => setNewClientMac(e.target.value)}
                  placeholder="AA:BB:CC:DD:EE:FF"
                  className="w-full px-3 py-2 text-xs font-mono bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded text-slate-900 dark:text-slate-100"
                />
              </div>
              <div className="md:col-span-2">
                <button
                  type="submit"
                  className="w-full px-4 py-2 text-xs font-semibold text-white bg-[#96060c] hover:bg-[#7d050a] rounded cursor-pointer"
                >
                  Add Client
                </button>
              </div>
              <div className="md:col-span-12 flex flex-wrap items-center gap-3 text-xs pt-1">
                <span className="text-slate-500">Assigned Groups:</span>
                {groups.map((g) => (
                  <label key={g.id} className="inline-flex items-center gap-1.5 text-slate-700 dark:text-slate-300 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={newClientGroups.includes(g.id)}
                      onChange={() => setNewClientGroups((prev) => toggleInList(prev, g.id))}
                    />
                    <span>{g.name}</span>
                  </label>
                ))}
              </div>
            </form>
          </section>

          <section className="bg-white dark:bg-slate-900 border border-[#d2d6de] dark:border-slate-700 rounded-md overflow-hidden">
            <table className="w-full text-xs">
              <thead className="bg-slate-50 dark:bg-slate-800/70 border-b border-slate-200 dark:border-slate-700 text-slate-500 dark:text-slate-400">
                <tr>
                  <th className="text-left font-medium px-4 py-2.5">IP / Hostname</th>
                  <th className="text-left font-medium px-3 py-2.5">MAC</th>
                  <th className="text-left font-medium px-3 py-2.5">Group Bitmask Membership</th>
                  <th className="text-right font-medium px-3 py-2.5">Queries</th>
                  <th className="text-right font-medium px-4 py-2.5">Delete</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {clients.map((c) => (
                  <tr key={c.id} className="hover:bg-slate-50 dark:hover:bg-slate-800/50">
                    <td className="px-4 py-2.5">
                      <div className="font-mono font-medium text-slate-900 dark:text-slate-100">{c.ip}</div>
                      <div className="text-[11px] text-slate-500">{c.hostname}</div>
                    </td>
                    <td className="px-3 py-2.5 font-mono text-slate-500 dark:text-slate-400">{c.mac}</td>
                    <td className="px-3 py-2.5">
                      <div className="flex flex-wrap gap-2">
                        {groups.map((g) => (
                          <label key={g.id} className="inline-flex items-center gap-1 text-slate-700 dark:text-slate-300 cursor-pointer">
                            <input
                              type="checkbox"
                              checked={c.groups.includes(g.id)}
                              onChange={async () => {
                                const next = toggleInList(c.groups, g.id);
                                await api.updateClientGroups(c.id, next.length ? next : [0]);
                                await onRefresh();
                              }}
                            />
                            <span>{g.name}</span>
                          </label>
                        ))}
                      </div>
                    </td>
                    <td className="px-3 py-2.5 text-right font-mono tabular-nums text-slate-700 dark:text-slate-300">
                      {c.queries}
                    </td>
                    <td className="px-4 py-2.5 text-right">
                      <button
                        type="button"
                        aria-label={`Delete client ${c.ip}`}
                        onClick={async () => {
                          await api.deleteClient(c.id);
                          await onRefresh();
                          onNotify(`Removed client ${c.ip}`);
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
          </section>
        </div>
      )}

      {/* LOCAL DNS & CNAME TAB */}
      {subTab === 'localdns' && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          <section className="bg-white dark:bg-slate-900 border border-[#d2d6de] dark:border-slate-700 rounded-md p-4 space-y-4">
            <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
              Local DNS Records (A / AAAA)
            </h2>
            <form onSubmit={handleAddLocalDns} className="flex flex-wrap gap-2">
              <input
                type="text"
                aria-label="Local DNS domain"
                value={newDnsDomain}
                onChange={(e) => setNewDnsDomain(e.target.value)}
                placeholder="printer.lan"
                className="flex-1 min-w-[140px] px-3 py-1.5 text-xs font-mono bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded text-slate-900 dark:text-slate-100"
                required
              />
              <input
                type="text"
                aria-label="Local DNS IP address"
                value={newDnsIp}
                onChange={(e) => setNewDnsIp(e.target.value)}
                placeholder="192.168.1.90"
                className="w-36 px-3 py-1.5 text-xs font-mono bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded text-slate-900 dark:text-slate-100"
                required
              />
              <button
                type="submit"
                className="px-3 py-1.5 text-xs font-semibold text-white bg-[#96060c] hover:bg-[#7d050a] rounded cursor-pointer"
              >
                Add A Record
              </button>
            </form>
            <table className="w-full text-xs">
              <thead className="border-b border-slate-200 dark:border-slate-800 text-slate-500">
                <tr>
                  <th className="text-left py-2 font-medium">Domain</th>
                  <th className="text-left py-2 font-medium">IP Address</th>
                  <th className="text-right py-2 font-medium">Delete</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {localDns.map((rec) => (
                  <tr key={rec.id}>
                    <td className="py-2 font-mono text-slate-900 dark:text-slate-100">{rec.domain}</td>
                    <td className="py-2 font-mono text-slate-600 dark:text-slate-400">{rec.ip}</td>
                    <td className="py-2 text-right">
                      <button
                        type="button"
                        aria-label={`Delete local DNS ${rec.domain}`}
                        onClick={async () => {
                          await api.deleteLocalDns(rec.id);
                          await onRefresh();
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
          </section>

          <section className="bg-white dark:bg-slate-900 border border-[#d2d6de] dark:border-slate-700 rounded-md p-4 space-y-4">
            <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
              Local CNAME Records
            </h2>
            <form onSubmit={handleAddCname} className="flex flex-wrap gap-2">
              <input
                type="text"
                aria-label="CNAME alias domain"
                value={newCnameDom}
                onChange={(e) => setNewCnameDom(e.target.value)}
                placeholder="alias.lan"
                className="flex-1 min-w-[130px] px-3 py-1.5 text-xs font-mono bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded text-slate-900 dark:text-slate-100"
                required
              />
              <input
                type="text"
                aria-label="CNAME target domain"
                value={newCnameTarget}
                onChange={(e) => setNewCnameTarget(e.target.value)}
                placeholder="pi.hole"
                className="flex-1 min-w-[130px] px-3 py-1.5 text-xs font-mono bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded text-slate-900 dark:text-slate-100"
                required
              />
              <button
                type="submit"
                className="px-3 py-1.5 text-xs font-semibold text-white bg-[#96060c] hover:bg-[#7d050a] rounded cursor-pointer"
              >
                Add CNAME
              </button>
            </form>
            <table className="w-full text-xs">
              <thead className="border-b border-slate-200 dark:border-slate-800 text-slate-500">
                <tr>
                  <th className="text-left py-2 font-medium">Alias</th>
                  <th className="text-left py-2 font-medium">Target</th>
                  <th className="text-right py-2 font-medium">Delete</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {cnames.map((rec) => (
                  <tr key={rec.id}>
                    <td className="py-2 font-mono text-slate-900 dark:text-slate-100">{rec.domain}</td>
                    <td className="py-2 font-mono text-slate-600 dark:text-slate-400">{rec.target}</td>
                    <td className="py-2 text-right">
                      <button
                        type="button"
                        aria-label={`Delete CNAME ${rec.domain}`}
                        onClick={async () => {
                          await api.deleteCname(rec.id);
                          await onRefresh();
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
          </section>
        </div>
      )}
    </div>
  );
};
