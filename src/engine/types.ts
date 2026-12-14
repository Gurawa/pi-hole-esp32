export type BoardId = 'esp32-s3-n16r8' | 'esp32-wroom-32' | 'wt32-eth01';

export type BlockingMode = 'NULL' | 'NXDOMAIN' | 'NODATA';

export type RuleType = 0 | 1 | 2 | 3; // 0=exact allow, 1=exact deny, 2=wildcard allow, 3=wildcard deny

export type QueryStatusCode =
  | 'BLOCKED_GRAVITY'
  | 'BLOCKED_EXACT'
  | 'BLOCKED_WILDCARD'
  | 'ALLOWED_EXACT'
  | 'ALLOWED_WILDCARD'
  | 'ALLOWED_ANTIGRAV'
  | 'LOCAL_DNS'
  | 'CACHED'
  | 'FORWARDED'
  | 'BLOCKING_DISABLED';

export type DnsRecordType = 'A' | 'AAAA' | 'HTTPS' | 'PTR' | 'TXT' | 'SRV' | 'CNAME';

export interface BoardProfile {
  id: BoardId;
  name: string;
  chip: string;
  clockMhz: number;
  cores: number;
  network: string;
  sramBytes: number;
  psramBytes: number;
  flashBytes: number;
  gravityPartitionBytes: number;
  defaultBloomBytes: number;
  defaultCacheSlots: number;
  defaultRingSlots: number;
  usesFlashMmap: boolean;
  typicalPowerMw: number;
}

export interface MemoryBudgetReport {
  board: BoardProfile;
  domainCount: number;
  antigravityCount: number;
  bloomBytes: number;
  gravityIndexBytes: number;
  binaryTotalBytes: number;
  sramBaseUsedBytes: number;
  sramBloomBytes: number;
  sramCacheBytes: number;
  sramRingBytes: number;
  sramTotalUsedBytes: number;
  sramFreeBytes: number;
  sramPercent: number;
  psramUsedBytes: number;
  psramFreeBytes: number;
  psramPercent: number;
  flashGravityUsedBytes: number;
  flashGravityPercent: number;
  maxDomainsCapacity: number;
  estimatedBloomFpPercent: number;
  status: 'nominal' | 'warning' | 'overflow';
  warnings: string[];
}

export interface GroupRecord {
  id: number; // 0..15 (bitmask index; 0 = Default)
  name: string;
  enabled: boolean;
  description: string;
  dateAdded: number;
  dateModified: number;
}

export interface DomainRule {
  id: number;
  type: RuleType;
  domain: string;
  enabled: boolean;
  comment: string;
  groups: number[]; // Empty means all groups (0xFFFF) matching Pi-hole LEFT JOIN
  dateAdded: number;
  dateModified: number;
}

export interface AdlistRecord {
  id: number;
  address: string;
  type: 0 | 1; // 0=blocklist (gravity), 1=allowlist (antigravity)
  enabled: boolean;
  comment: string;
  groups: number[];
  dateAdded: number;
  dateUpdated: number | null;
  number: number;
  invalidDomains: number;
  abpEntries: number;
  status: 0 | 1 | 2 | 3 | 4; // 0=never, 1=updated, 2=unchanged, 3=cached fallback, 4=failed
  builtInKey?: string;
}

export interface ClientRecord {
  id: number;
  ip: string;
  hostname: string;
  mac: string;
  comment: string;
  groups: number[];
  queries: number;
  dateAdded: number;
}

export interface LocalDnsRecord {
  id: number;
  domain: string;
  ip: string;
}

export interface CnameRecord {
  id: number;
  domain: string;
  target: string;
}

export interface PipelineStep {
  stage: string;
  detail: string;
  outcome: 'pass' | 'match' | 'skip' | 'block' | 'allow';
  costUs: number;
}

export interface PipelineTrace {
  normalizedDomain: string;
  fnv1a64Hex: string;
  clientGroupMaskHex: string;
  suffixesChecked: string[];
  bloomProbedBits: number[];
  bloomHit: boolean;
  binarySearchSteps: number;
  matchedRule: string | null;
  replySummary: string;
  totalUs: number;
  steps: PipelineStep[];
}

export interface QueryLogItem {
  id: number;
  timestamp: number;
  type: DnsRecordType;
  domain: string;
  clientIp: string;
  clientName: string;
  status: QueryStatusCode;
  reply: string;
  latencyUs: number;
  upstream: string | null;
  matchedList: string | null;
  trace: PipelineTrace;
}

export interface HistoryBucket {
  timestamp: number;
  label: string;
  total: number;
  blocked: number;
  cached: number;
  forwarded: number;
}

export interface TopEntry {
  key: string;
  label?: string;
  count: number;
}

export interface SummaryStats {
  blocking: 'enabled' | 'disabled';
  blockingTimerRemainingSec: number | null;
  blockingMode: BlockingMode;
  queryLogging: boolean;
  upstreamServers: string[];
  queries: {
    total: number;
    blocked: number;
    percentBlocked: number;
    cached: number;
    forwarded: number;
    uniqueDomains: number;
    uniqueClients: number;
  };
  gravity: {
    domainsBeingBlocked: number;
    antigravityDomains: number;
    lastUpdated: number;
    binarySizeBytes: number;
    crc32Hex: string;
    bloomBytes: number;
    bloomK: number;
    backupCount: number;
  };
  hardware: {
    boardId: BoardId;
    uptimeSec: number;
    cpuTempC: number;
    wifiRssiDbm: number | null;
    linkLabel: string;
    cacheEntries: number;
    cacheMaxSlots: number;
    ringEntries: number;
    ringMaxSlots: number;
    budget: MemoryBudgetReport;
  };
  topPermitted: TopEntry[];
  topBlocked: TopEntry[];
  topClients: TopEntry[];
  queryTypes: Record<string, number>;
  history: HistoryBucket[];
}

export interface GravityCompileResult {
  ok: boolean;
  durationMs: number;
  gravityCount: number;
  antigravityCount: number;
  binarySizeBytes: number;
  crc32Hex: string;
  logs: string[];
}

export interface SearchResult {
  domain: string;
  partial: boolean;
  domains: Array<{ domain: string; type: string; kind: string; enabled: boolean }>;
  gravity: Array<{ address: string; type: 'block' | 'allow'; domain: string }>;
}

export interface CliResult {
  command: string;
  exitCode: number;
  lines: Array<{ level: 'info' | 'ok' | 'err' | 'plain' | 'accent'; text: string }>;
}

export interface FirmwareFileEntry {
  path: string;
  language: 'ini' | 'csv' | 'cpp';
  description: string;
  content: string;
}
