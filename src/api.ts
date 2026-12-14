import type {
  AdlistRecord,
  BlockingMode,
  BoardId,
  CliResult,
  ClientRecord,
  CnameRecord,
  DnsRecordType,
  DomainRule,
  FirmwareFileEntry,
  GravityCompileResult,
  GroupRecord,
  LocalDnsRecord,
  QueryLogItem,
  RuleType,
  SearchResult,
  SummaryStats,
} from './engine/types';

async function request<T>(url: string, init?: RequestInit): Promise<T> {
  const res = await fetch(url, {
    headers: { 'Content-Type': 'application/json', ...(init?.headers ?? {}) },
    ...init,
  });
  if (res.status === 204) {
    return undefined as T;
  }
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error((data as { error?: string }).error || `Request failed (${res.status})`);
  }
  return data as T;
}

export const api = {
  getSummary: () => request<SummaryStats>('/api/stats/summary'),

  setBlocking: (blocking: boolean, timer: number | null = null, mode?: BlockingMode) =>
    request<{ blocking: 'enabled' | 'disabled'; timer: number | null; mode: BlockingMode }>(
      '/api/dns/blocking',
      {
        method: 'POST',
        body: JSON.stringify({ blocking, timer, mode }),
      }
    ),

  simulateQuery: (payload: {
    domain: string;
    type: DnsRecordType;
    clientIp: string;
    liveLookup?: boolean;
  }) =>
    request<{ entry: QueryLogItem; summary: SummaryStats }>('/api/dns/simulate', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  simulateBurst: (count = 4) =>
    request<{ entries: QueryLogItem[]; summary: SummaryStats }>('/api/dns/burst', {
      method: 'POST',
      body: JSON.stringify({ count }),
    }),

  getQueries: (params?: { search?: string; status?: string; type?: string; client?: string }) => {
    const qs = new URLSearchParams();
    if (params?.search) qs.set('search', params.search);
    if (params?.status && params.status !== 'ALL') qs.set('status', params.status);
    if (params?.type && params.type !== 'ALL') qs.set('type', params.type);
    if (params?.client && params.client !== 'ALL') qs.set('client', params.client);
    const suffix = qs.toString() ? `?${qs.toString()}` : '';
    return request<{ queries: QueryLogItem[] }>(`/api/queries${suffix}`);
  },

  getDomains: () => request<{ domains: DomainRule[] }>('/api/domains'),
  addDomain: (payload: { domain: string; type: RuleType; comment?: string; groups?: number[] }) =>
    request<{ rule: DomainRule }>('/api/domains', { method: 'POST', body: JSON.stringify(payload) }),
  updateDomain: (id: number, patch: Partial<Pick<DomainRule, 'enabled' | 'comment' | 'groups'>>) =>
    request<{ rule: DomainRule }>(`/api/domains/${id}`, { method: 'PATCH', body: JSON.stringify(patch) }),
  deleteDomain: (id: number) => request<void>(`/api/domains/${id}`, { method: 'DELETE' }),

  getLists: () => request<{ lists: AdlistRecord[] }>('/api/lists'),
  addList: (payload: { address: string; type: 0 | 1; comment?: string; groups?: number[] }) =>
    request<{ adlist: AdlistRecord }>('/api/lists', { method: 'POST', body: JSON.stringify(payload) }),
  toggleList: (id: number, enabled: boolean) =>
    request<{ adlist: AdlistRecord }>(`/api/lists/${id}`, {
      method: 'PATCH',
      body: JSON.stringify({ enabled }),
    }),
  deleteList: (id: number) => request<void>(`/api/lists/${id}`, { method: 'DELETE' }),

  getGroups: () => request<{ groups: GroupRecord[] }>('/api/groups'),
  addGroup: (name: string, description: string) =>
    request<{ group: GroupRecord }>('/api/groups', {
      method: 'POST',
      body: JSON.stringify({ name, description }),
    }),
  toggleGroup: (id: number, enabled: boolean) =>
    request<{ group: GroupRecord }>(`/api/groups/${id}`, {
      method: 'PATCH',
      body: JSON.stringify({ enabled }),
    }),
  deleteGroup: (id: number) => request<void>(`/api/groups/${id}`, { method: 'DELETE' }),

  getClients: () => request<{ clients: ClientRecord[] }>('/api/clients'),
  addClient: (payload: {
    ip: string;
    hostname?: string;
    mac?: string;
    comment?: string;
    groups?: number[];
  }) => request<{ client: ClientRecord }>('/api/clients', { method: 'POST', body: JSON.stringify(payload) }),
  updateClientGroups: (id: number, groups: number[]) =>
    request<{ client: ClientRecord }>(`/api/clients/${id}`, {
      method: 'PATCH',
      body: JSON.stringify({ groups }),
    }),
  deleteClient: (id: number) => request<void>(`/api/clients/${id}`, { method: 'DELETE' }),

  getLocalDns: () => request<{ records: LocalDnsRecord[]; cnames: CnameRecord[] }>('/api/local-dns'),
  addLocalDns: (domain: string, ip: string) =>
    request<{ record: LocalDnsRecord }>('/api/local-dns', {
      method: 'POST',
      body: JSON.stringify({ domain, ip }),
    }),
  deleteLocalDns: (id: number) => request<void>(`/api/local-dns/${id}`, { method: 'DELETE' }),
  addCname: (domain: string, target: string) =>
    request<{ record: CnameRecord }>('/api/cnames', {
      method: 'POST',
      body: JSON.stringify({ domain, target }),
    }),
  deleteCname: (id: number) => request<void>(`/api/cnames/${id}`, { method: 'DELETE' }),

  searchLists: (domain: string, partial: boolean) =>
    request<SearchResult>(`/api/search/${encodeURIComponent(domain)}?partial=${partial}`),

  compileGravity: (attemptRemote = true) =>
    request<GravityCompileResult & { summary: SummaryStats; lists: AdlistRecord[] }>(
      '/api/action/gravity',
      { method: 'POST', body: JSON.stringify({ attemptRemote }) }
    ),

  flushLogs: () => request<{ ok: boolean; summary: SummaryStats }>('/api/action/flush/logs', { method: 'POST' }),
  flushCache: () =>
    request<{ ok: boolean; cleared: number; summary: SummaryStats }>('/api/action/flush/cache', {
      method: 'POST',
    }),
  flushNetwork: () =>
    request<{ ok: boolean; summary: SummaryStats }>('/api/action/flush/network', { method: 'POST' }),

  setBoard: (boardId: BoardId) =>
    request<{ summary: SummaryStats }>('/api/hardware/board', {
      method: 'POST',
      body: JSON.stringify({ boardId }),
    }),

  updateConfig: (payload: {
    blockingMode?: BlockingMode;
    queryLogging?: boolean;
    upstreamServers?: string[];
  }) =>
    request<{ summary: SummaryStats }>('/api/config', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  importTeleporter: (payload: Record<string, unknown>) =>
    request<{ ok: boolean; summary: SummaryStats }>('/api/teleporter/import', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  runCli: (command: string) =>
    request<{ result: CliResult; summary: SummaryStats }>('/api/cli', {
      method: 'POST',
      body: JSON.stringify({ command }),
    }),

  getFirmwareFiles: () => request<{ files: FirmwareFileEntry[] }>('/api/firmware/files'),
};
