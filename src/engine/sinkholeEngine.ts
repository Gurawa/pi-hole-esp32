import {
  BOARD_PROFILES,
  binarySearch64,
  compilePhg1Binary,
  computeHardwareBudget,
  domainSuffixes,
  fnv1a64,
  formatHash64,
  isValidDomain,
  normalizeDomain,
  parseAdlistText,
  probeBloom,
  type CompiledPhg1,
} from './phg1';
import {
  INITIAL_ADLISTS,
  INITIAL_CLIENTS,
  INITIAL_CNAMES,
  INITIAL_DOMAIN_RULES,
  INITIAL_GROUPS,
  INITIAL_LOCAL_DNS,
  SAMPLE_TRAFFIC_DOMAINS,
  buildExpandedBundle,
} from './seedData';
import type {
  AdlistRecord,
  BlockingMode,
  BoardId,
  CliResult,
  ClientRecord,
  CnameRecord,
  DnsRecordType,
  DomainRule,
  GravityCompileResult,
  GroupRecord,
  HistoryBucket,
  LocalDnsRecord,
  PipelineStep,
  PipelineTrace,
  QueryLogItem,
  QueryStatusCode,
  RuleType,
  SearchResult,
  SummaryStats,
  TopEntry,
} from './types';

interface CacheSlot {
  key: string;
  reply: string;
  expiresAtMs: number;
}

export class Esp32HoleEngine {
  private boardId: BoardId = 'esp32-s3-n16r8';
  private blockingEnabled = true;
  private blockingReenableAtMs: number | null = null;
  private blockingMode: BlockingMode = 'NULL';
  private queryLogging = true;
  private upstreamServers: string[] = ['1.1.1.1', '9.9.9.9'];
  private readonly bootedAtMs = Date.now() - 4 * 3600 * 1000 - 17 * 60 * 1000;

  private groups: GroupRecord[] = INITIAL_GROUPS.map((g) => ({ ...g }));
  private domainRules: DomainRule[] = INITIAL_DOMAIN_RULES.map((r) => ({
    ...r,
    groups: [...r.groups],
  }));
  private adlists: AdlistRecord[] = INITIAL_ADLISTS.map((a) => ({
    ...a,
    groups: [...a.groups],
  }));
  private clients: ClientRecord[] = INITIAL_CLIENTS.map((c) => ({
    ...c,
    groups: [...c.groups],
  }));
  private localDns: LocalDnsRecord[] = INITIAL_LOCAL_DNS.map((d) => ({ ...d }));
  private cnames: CnameRecord[] = INITIAL_CNAMES.map((c) => ({ ...c }));

  private nextRuleId = 10;
  private nextAdlistId = 10;
  private nextClientId = 10;
  private nextLocalDnsId = 10;
  private nextCnameId = 10;
  private nextQueryId = 1;

  // Map from domain -> adlist metadata for `pihole -q` exact/partial lookup
  private gravityDomainSources = new Map<string, Array<{ adlistId: number; address: string; type: 'block' | 'allow' }>>();
  private compiled!: CompiledPhg1;
  private backupHistory: Array<{ timestamp: number; count: number; crc32Hex: string }> = [];

  private dnsCache = new Map<string, CacheSlot>();
  private queryLog: QueryLogItem[] = [];
  private historyBuckets: HistoryBucket[] = [];
  private trafficCursor = 0;

  constructor(seedTraffic = true) {
    this.compileFromBundlesSync();
    this.initHistoryBuckets();
    if (seedTraffic) {
      this.seedInitialQueries();
    }
  }

  private initHistoryBuckets(): void {
    const nowSec = Math.floor(Date.now() / 1000);
    const aligned = nowSec - (nowSec % 3600);
    this.historyBuckets = [];
    // 24 hourly buckets with realistic diurnal home-network curve
    const hourlyTotals = [
      95, 72, 64, 58, 61, 88, 165, 290, 410, 465, 430, 510,
      495, 440, 470, 520, 580, 640, 710, 690, 620, 510, 340, 210,
    ];
    for (let i = 23; i >= 0; i--) {
      const ts = aligned - i * 3600;
      const d = new Date(ts * 1000);
      const label = `${String(d.getHours()).padStart(2, '0')}:00`;
      const total = hourlyTotals[23 - i];
      const blocked = Math.round(total * (0.26 + ((23 - i) % 5) * 0.02));
      const cached = Math.round((total - blocked) * 0.32);
      const forwarded = Math.max(0, total - blocked - cached);
      this.historyBuckets.push({ timestamp: ts, label, total, blocked, cached, forwarded });
    }
  }

  private seedInitialQueries(): void {
    const nowSec = Math.floor(Date.now() / 1000);
    const weights = [5, 3, 6, 4, 7, 5, 4, 4, 3, 2, 3, 4, 3, 2, 3, 4, 3, 2, 2, 2, 2, 2, 2, 2];
    const expanded: Array<{ domain: string; type: 'A' | 'AAAA' | 'HTTPS'; clientIp: string }> = [];
    SAMPLE_TRAFFIC_DOMAINS.forEach((sample, idx) => {
      const count = weights[idx] ?? 1;
      for (let c = 0; c < count; c++) {
        expanded.push(sample);
      }
    });
    for (let i = 0; i < expanded.length; i++) {
      const sample = expanded[i];
      this.evaluateDnsQuery({
        domain: sample.domain,
        type: sample.type,
        clientIp: sample.clientIp,
        timestampOverride: nowSec - (expanded.length - i) * 12,
        updateHistory: false,
      });
    }
  }

  private compileFromBundlesSync(): void {
    const gravityDomains: string[] = [];
    const antigravityDomains: string[] = [];
    const sourceMap = new Map<string, Array<{ adlistId: number; address: string; type: 'block' | 'allow' }>>();

    const addSource = (dom: string, adlist: AdlistRecord, type: 'block' | 'allow') => {
      const list = sourceMap.get(dom) ?? [];
      if (!list.some((x) => x.adlistId === adlist.id && x.type === type)) {
        list.push({ adlistId: adlist.id, address: adlist.address, type });
      }
      sourceMap.set(dom, list);
    };

    for (const adlist of this.adlists) {
      if (!adlist.enabled) continue;
      const raw = adlist.builtInKey ? buildExpandedBundle(adlist.builtInKey) : '';
      const parsed = parseAdlistText(raw, adlist.type === 1 ? 'allow' : 'block');
      adlist.number = parsed.domains.length + parsed.allowDomains.length;
      adlist.invalidDomains = parsed.invalidDomains;
      adlist.abpEntries = parsed.abpEntries;
      adlist.dateUpdated = Math.floor(Date.now() / 1000);

      for (const dom of parsed.domains) {
        gravityDomains.push(dom);
        addSource(dom, adlist, 'block');
      }
      for (const dom of parsed.allowDomains) {
        antigravityDomains.push(dom);
        addSource(dom, adlist, 'allow');
      }
    }

    const board = BOARD_PROFILES[this.boardId];
    this.gravityDomainSources = sourceMap;
    this.compiled = compilePhg1Binary(
      gravityDomains,
      antigravityDomains,
      board.defaultBloomBytes,
      5
    );
    this.backupHistory = [
      {
        timestamp: this.compiled.buildTimestamp,
        count: this.compiled.gravityHashes.length,
        crc32Hex: this.compiled.crc32Hex,
      },
    ];
  }

  /**
   * Computes a client's 16-bit group bitmask, honoring enabled flags on groups.
   * Unassigned clients default to Group 0 (bit 0 = 0x0001).
   */
  public getClientGroupMask(clientIp: string): number {
    const enabledGroupIds = new Set(this.groups.filter((g) => g.enabled).map((g) => g.id));
    const client = this.clients.find((c) => c.ip === clientIp);
    const assigned = client && client.groups.length > 0 ? client.groups : [0];
    let mask = 0;
    for (const gid of assigned) {
      if (enabledGroupIds.has(gid) && gid >= 0 && gid < 16) {
        mask |= 1 << gid;
      }
    }
    return mask;
  }

  /**
   * Converts a rule's group array to a 16-bit bitmask.
   * Empty group array returns 0xFFFF (matches all active groups, mirroring Pi-hole's LEFT JOIN IS NULL).
   */
  public getRuleGroupMask(groups: number[]): number {
    if (groups.length === 0) return 0xffff;
    const enabledGroupIds = new Set(this.groups.filter((g) => g.enabled).map((g) => g.id));
    let mask = 0;
    for (const gid of groups) {
      if (enabledGroupIds.has(gid) && gid >= 0 && gid < 16) {
        mask |= 1 << gid;
      }
    }
    return mask;
  }

  private checkBlockingTimer(): void {
    if (!this.blockingEnabled && this.blockingReenableAtMs !== null) {
      if (Date.now() >= this.blockingReenableAtMs) {
        this.blockingEnabled = true;
        this.blockingReenableAtMs = null;
      }
    }
  }

  public setBlocking(enabled: boolean, timerSeconds: number | null = null): {
    blocking: 'enabled' | 'disabled';
    timer: number | null;
  } {
    this.blockingEnabled = enabled;
    if (!enabled && timerSeconds && timerSeconds > 0) {
      this.blockingReenableAtMs = Date.now() + timerSeconds * 1000;
    } else {
      this.blockingReenableAtMs = null;
    }
    return {
      blocking: this.blockingEnabled ? 'enabled' : 'disabled',
      timer: this.getBlockingRemainingSec(),
    };
  }

  public getBlockingRemainingSec(): number | null {
    this.checkBlockingTimer();
    if (this.blockingEnabled || this.blockingReenableAtMs === null) return null;
    const rem = Math.max(0, Math.ceil((this.blockingReenableAtMs - Date.now()) / 1000));
    return rem;
  }

  public setBoardId(boardId: BoardId): BoardId {
    if (!BOARD_PROFILES[boardId]) return this.boardId;
    this.boardId = boardId;
    // Recompile Bloom buffer sized to the selected MCU profile
    const gravityDomains: string[] = [];
    const antigravityDomains: string[] = [];
    for (const [dom, sources] of this.gravityDomainSources.entries()) {
      if (sources.some((s) => s.type === 'block')) gravityDomains.push(dom);
      if (sources.some((s) => s.type === 'allow')) antigravityDomains.push(dom);
    }
    this.compiled = compilePhg1Binary(
      gravityDomains,
      antigravityDomains,
      BOARD_PROFILES[boardId].defaultBloomBytes,
      5
    );
    return this.boardId;
  }

  public setBlockingMode(mode: BlockingMode): void {
    this.blockingMode = mode;
  }

  public setQueryLogging(enabled: boolean): void {
    this.queryLogging = enabled;
  }

  public setUpstreamServers(servers: string[]): void {
    const clean = servers.map((s) => s.trim()).filter(Boolean);
    if (clean.length > 0) this.upstreamServers = clean;
  }

  private formatBlockedReply(type: DnsRecordType): string {
    if (this.blockingMode === 'NXDOMAIN') return 'NXDOMAIN (RCODE 3)';
    if (this.blockingMode === 'NODATA') return 'NODATA (0 answers)';
    if (type === 'AAAA') return ':: (NULL IPv6)';
    return '0.0.0.0 (NULL IPv4)';
  }

  private synthesizeUpstreamReply(domain: string, type: DnsRecordType): string {
    const h = Number(fnv1a64(domain) & 0xffffffffn);
    const a = 20 + (h % 180);
    const b = (h >>> 8) & 0xff;
    const c = (h >>> 16) & 0xff;
    const d = 1 + ((h >>> 24) % 253);
    if (type === 'AAAA') {
      return `2606:4700:${(h & 0xffff).toString(16)}::${((h >>> 16) & 0xffff).toString(16)}`;
    }
    if (type === 'TXT') return '"v=spf1 include:_spf.dns ~all"';
    if (type === 'PTR') return `${domain}`;
    if (type === 'HTTPS') return `1 . alpn="h2,h3" ipv4hint=${a}.${b}.${c}.${d}`;
    return `${a}.${b}.${c}.${d}`;
  }

  /**
   * Executes the exact 6-stage ESP32-Hole DNS Sinkhole evaluation pipeline
   * matching /firmware/src/gravity_phg1.h and /firmware/src/dns_server.cpp
   */
  public evaluateDnsQuery(params: {
    domain: string;
    type?: DnsRecordType;
    clientIp?: string;
    timestampOverride?: number;
    updateHistory?: boolean;
    liveReplyOverride?: string | null;
  }): QueryLogItem {
    this.checkBlockingTimer();

    const domain = normalizeDomain(params.domain);
    const qtype: DnsRecordType = params.type ?? 'A';
    const clientIp = params.clientIp?.trim() || '192.168.1.10';
    const timestamp = params.timestampOverride ?? Math.floor(Date.now() / 1000);
    const updateHistory = params.updateHistory ?? true;

    const clientObj = this.clients.find((c) => c.ip === clientIp);
    const clientName = clientObj?.hostname ?? clientIp;
    const clientMask = this.getClientGroupMask(clientIp);
    const clientMaskHex = '0x' + clientMask.toString(16).padStart(4, '0');
    const suffixes = domainSuffixes(domain);
    const fullHash = fnv1a64(domain);
    const fullHashHex = formatHash64(fullHash);
    const isFlashMmap = BOARD_PROFILES[this.boardId].usesFlashMmap;

    const steps: PipelineStep[] = [];
    let totalUs = 8; // RFC 1035 wire QNAME parse baseline (~8µs on 240MHz Xtensa)
    steps.push({
      stage: '1. RFC 1035 Parse & Group Bitmask',
      detail: `QNAME="${domain}" (${qtype}) | FNV1a64=${fullHashHex} | Client mask=${clientMaskHex}`,
      outcome: 'pass',
      costUs: 8,
    });

    let status: QueryStatusCode = 'FORWARDED';
    let reply = '';
    let upstream: string | null = this.upstreamServers[0] ?? '1.1.1.1';
    let matchedRule: string | null = null;
    let matchedList: string | null = null;
    let bloomProbedBits: number[] = [];
    let bloomHit = false;
    let binarySearchSteps = 0;

    // Stage 1b: Local DNS & CNAME check
    const cnameHit = this.cnames.find((c) => normalizeDomain(c.domain) === domain);
    const effectiveLocalDomain = cnameHit ? normalizeDomain(cnameHit.target) : domain;
    const localHit = this.localDns.find(
      (r) => normalizeDomain(r.domain) === effectiveLocalDomain
    );

    if (localHit) {
      status = 'LOCAL_DNS';
      reply = cnameHit ? `CNAME ${cnameHit.target} → ${localHit.ip}` : localHit.ip;
      upstream = null;
      matchedRule = cnameHit ? `CNAME ${cnameHit.domain} -> ${cnameHit.target}` : `Local DNS ${localHit.domain}`;
      totalUs += 11;
      steps.push({
        stage: '2. Local DNS / CNAME Table',
        detail: `Resolved locally: ${reply}`,
        outcome: 'allow',
        costUs: 11,
      });
    } else if (!this.blockingEnabled) {
      status = 'BLOCKING_DISABLED';
      reply = params.liveReplyOverride || this.synthesizeUpstreamReply(domain, qtype);
      totalUs += 18;
      steps.push({
        stage: '2. Blocking Bypass',
        detail: 'Pi-hole blocking is currently disabled; forwarding directly upstream.',
        outcome: 'skip',
        costUs: 18,
      });
    } else {
      // Stage 2: Custom Exact Allow (type 0) & Wildcard/Suffix Allow (type 2)
      const exactAllow = this.domainRules.find(
        (r) =>
          r.enabled &&
          r.type === 0 &&
          normalizeDomain(r.domain) === domain &&
          (this.getRuleGroupMask(r.groups) & clientMask) !== 0
      );
      const wildAllow = !exactAllow
        ? this.domainRules.find(
            (r) =>
              r.enabled &&
              r.type === 2 &&
              suffixes.includes(normalizeDomain(r.domain)) &&
              (this.getRuleGroupMask(r.groups) & clientMask) !== 0
          )
        : undefined;

      if (exactAllow || wildAllow) {
        status = exactAllow ? 'ALLOWED_EXACT' : 'ALLOWED_WILDCARD';
        matchedRule = exactAllow
          ? `Exact Allow: ${exactAllow.domain}`
          : `Wildcard Allow: *.${wildAllow!.domain}`;
        reply = params.liveReplyOverride || this.synthesizeUpstreamReply(domain, qtype);
        totalUs += 14;
        steps.push({
          stage: '2. Custom Allowlist Rules',
          detail: `Matched ${matchedRule} (mask & ${clientMaskHex} != 0)`,
          outcome: 'allow',
          costUs: 14,
        });
      } else {
        // Stage 3: Custom Exact Deny (type 1) & Wildcard/Suffix Deny (type 3)
        const exactDeny = this.domainRules.find(
          (r) =>
            r.enabled &&
            r.type === 1 &&
            normalizeDomain(r.domain) === domain &&
            (this.getRuleGroupMask(r.groups) & clientMask) !== 0
        );
        const wildDeny = !exactDeny
          ? this.domainRules.find(
              (r) =>
                r.enabled &&
                r.type === 3 &&
                suffixes.includes(normalizeDomain(r.domain)) &&
                (this.getRuleGroupMask(r.groups) & clientMask) !== 0
            )
          : undefined;

        if (exactDeny || wildDeny) {
          status = exactDeny ? 'BLOCKED_EXACT' : 'BLOCKED_WILDCARD';
          matchedRule = exactDeny
            ? `Exact Deny: ${exactDeny.domain}`
            : `Wildcard Deny: *.${wildDeny!.domain}`;
          matchedList = exactDeny ? 'Custom Denylist' : 'Custom Wildcard Deny';
          reply = this.formatBlockedReply(qtype);
          upstream = null;
          totalUs += 16;
          steps.push({
            stage: '3. Custom Denylist / Suffix Rules',
            detail: `Sinkholed via ${matchedRule} -> ${reply}`,
            outcome: 'block',
            costUs: 16,
          });
        } else {
          steps.push({
            stage: '2-3. Custom Allow/Deny Rules',
            detail: `No custom rule matched for client mask ${clientMaskHex}`,
            outcome: 'pass',
            costUs: 9,
          });
          totalUs += 9;

          // Stage 4: Antigravity Binary Search across suffixes
          let antigravHitSuffix: string | null = null;
          for (const suffix of suffixes) {
            const res = binarySearch64(this.compiled.antigravityHashes, fnv1a64(suffix));
            binarySearchSteps += res.steps;
            if (res.found) {
              antigravHitSuffix = suffix;
              break;
            }
          }

          if (antigravHitSuffix) {
            status = 'ALLOWED_ANTIGRAV';
            matchedRule = `Antigravity Allow: ${antigravHitSuffix}`;
            reply = params.liveReplyOverride || this.synthesizeUpstreamReply(domain, qtype);
            totalUs += 12;
            steps.push({
              stage: '4. PHG1 Antigravity Binary Search',
              detail: `Matched allowlisted suffix "${antigravHitSuffix}" in ${binarySearchSteps} comparisons`,
              outcome: 'allow',
              costUs: 12,
            });
          } else {
            // Stage 5: SRAM Bloom Filter + PHG1 Gravity Binary Search across suffixes
            let gravityMatchedSuffix: string | null = null;
            let bloomPassedAny = false;
            let gravitySteps = 0;

            for (const suffix of suffixes) {
              const sHash = fnv1a64(suffix);
              const probe = probeBloom(this.compiled.bloom, sHash, this.compiled.bloomK);
              if (bloomProbedBits.length === 0) {
                bloomProbedBits = probe.probedBits;
              }
              if (probe.maybeContains) {
                bloomPassedAny = true;
                bloomHit = true;
                const search = binarySearch64(this.compiled.gravityHashes, sHash);
                gravitySteps += search.steps;
                if (search.found) {
                  gravityMatchedSuffix = suffix;
                  break;
                }
              }
            }
            binarySearchSteps += gravitySteps;

            const bloomCostUs = 7 * suffixes.length;
            totalUs += bloomCostUs;
            steps.push({
              stage: '4. Internal SRAM Bloom Filter',
              detail: bloomPassedAny
                ? `Candidate bit hit across [${suffixes.join(', ')}] (k=${this.compiled.bloomK}) -> verifying in PHG1 hash table`
                : `Guaranteed miss (0 false negatives) across [${suffixes.join(', ')}] -> fast-pass`,
              outcome: bloomPassedAny ? 'match' : 'pass',
              costUs: bloomCostUs,
            });

            if (gravityMatchedSuffix) {
              const searchCostUs = gravitySteps * (isFlashMmap ? 6 : 2);
              totalUs += searchCostUs;
              status = 'BLOCKED_GRAVITY';
              const src = this.gravityDomainSources.get(gravityMatchedSuffix)?.find((s) => s.type === 'block');
              matchedList = src?.address ?? 'PHG1 Gravity Binary';
              matchedRule = `PHG1 Gravity Suffix: ${gravityMatchedSuffix}`;
              reply = this.formatBlockedReply(qtype);
              upstream = null;
              steps.push({
                stage: isFlashMmap
                  ? '5. Flash mmap Sorted uint64 Binary Search'
                  : '5. PSRAM Sorted uint64 Binary Search',
                detail: `Confirmed "${gravityMatchedSuffix}" (${formatHash64(fnv1a64(gravityMatchedSuffix))}) in ${gravitySteps} hops -> ${reply}`,
                outcome: 'block',
                costUs: searchCostUs,
              });
            } else {
              if (bloomPassedAny) {
                const fpCostUs = gravitySteps * (isFlashMmap ? 6 : 2);
                totalUs += fpCostUs;
                steps.push({
                  stage: '5. PHG1 Sorted Binary Search (False-Positive Guard)',
                  detail: `Bloom candidate not present in sorted hash array (${gravitySteps} hops); continuing to cache/upstream`,
                  outcome: 'pass',
                  costUs: fpCostUs,
                });
              }

              // Stage 6: Fixed-slot LRU DNS Cache or Upstream Forward
              const cacheKey = `${domain}:${qtype}`;
              const cached = this.dnsCache.get(cacheKey);
              if (cached && cached.expiresAtMs > Date.now() && !params.liveReplyOverride) {
                status = 'CACHED';
                reply = cached.reply;
                upstream = null;
                totalUs += 10;
                steps.push({
                  stage: '6. Fixed-Slot LRU DNS Cache',
                  detail: `Cache HIT (${reply}) -> answered without upstream UDP round-trip`,
                  outcome: 'allow',
                  costUs: 10,
                });
              } else {
                status = 'FORWARDED';
                reply = params.liveReplyOverride || this.synthesizeUpstreamReply(domain, qtype);
                const maxCache = BOARD_PROFILES[this.boardId].defaultCacheSlots;
                if (this.dnsCache.size >= maxCache) {
                  const oldestKey = this.dnsCache.keys().next().value;
                  if (oldestKey) this.dnsCache.delete(oldestKey);
                }
                this.dnsCache.set(cacheKey, {
                  key: cacheKey,
                  reply,
                  expiresAtMs: Date.now() + 300_000,
                });
                const fwdUs = 45;
                totalUs += fwdUs;
                steps.push({
                  stage: '6. Upstream UDP Relay & Cache Store',
                  detail: `Forwarded to ${upstream} -> ${reply} (cached TTL 300s)`,
                  outcome: 'allow',
                  costUs: fwdUs,
                });
              }
            }
          }
        }
      }
    }

    const trace: PipelineTrace = {
      normalizedDomain: domain,
      fnv1a64Hex: fullHashHex,
      clientGroupMaskHex: clientMaskHex,
      suffixesChecked: suffixes,
      bloomProbedBits,
      bloomHit,
      binarySearchSteps,
      matchedRule,
      replySummary: reply,
      totalUs,
      steps,
    };

    const item: QueryLogItem = {
      id: this.nextQueryId++,
      timestamp,
      type: qtype,
      domain,
      clientIp,
      clientName,
      status,
      reply,
      latencyUs: totalUs,
      upstream,
      matchedList,
      trace,
    };

    if (this.queryLogging) {
      const maxRing = BOARD_PROFILES[this.boardId].defaultRingSlots;
      this.queryLog.unshift(item);
      if (this.queryLog.length > maxRing) {
        this.queryLog.length = maxRing;
      }
    }

    if (clientObj) {
      clientObj.queries++;
    }

    if (updateHistory && this.historyBuckets.length > 0) {
      const latest = this.historyBuckets[this.historyBuckets.length - 1];
      latest.total++;
      if (status.startsWith('BLOCKED')) latest.blocked++;
      else if (status === 'CACHED') latest.cached++;
      else latest.forwarded++;
    }

    return item;
  }

  public simulateTrafficBurst(count = 3): QueryLogItem[] {
    const items: QueryLogItem[] = [];
    for (let i = 0; i < count; i++) {
      const sample = SAMPLE_TRAFFIC_DOMAINS[this.trafficCursor % SAMPLE_TRAFFIC_DOMAINS.length];
      this.trafficCursor++;
      items.push(
        this.evaluateDnsQuery({
          domain: sample.domain,
          type: sample.type,
          clientIp: sample.clientIp,
        })
      );
    }
    return items;
  }

  public async compileGravity(attemptRemoteFetch = true): Promise<GravityCompileResult> {
    const t0 = Date.now();
    const logs: string[] = [];
    const board = BOARD_PROFILES[this.boardId];

    logs.push(`[i] ESP32-Hole PHG1 Gravity Compiler targeting ${board.name}`);
    logs.push(`[i] Bloom target: ${(board.defaultBloomBytes / 1024).toFixed(0)} KB SRAM (k=5), 64-bit FNV-1a sorted array`);

    const gravityDomains: string[] = [];
    const antigravityDomains: string[] = [];
    const sourceMap = new Map<string, Array<{ adlistId: number; address: string; type: 'block' | 'allow' }>>();

    const addSource = (dom: string, adlist: AdlistRecord, type: 'block' | 'allow') => {
      const list = sourceMap.get(dom) ?? [];
      if (!list.some((x) => x.adlistId === adlist.id && x.type === type)) {
        list.push({ adlistId: adlist.id, address: adlist.address, type });
      }
      sourceMap.set(dom, list);
    };

    const enabledLists = this.adlists.filter((a) => a.enabled);
    logs.push(`[i] Pulling ${enabledLists.length} enabled adlist source(s) in parallel...`);

    const fetchedResults = await Promise.all(
      enabledLists.map(async (adlist) => {
        if (attemptRemoteFetch && adlist.address.startsWith('http')) {
          try {
            const controller = new AbortController();
            const timer = setTimeout(() => controller.abort(), 1500);
            const res = await fetch(adlist.address, {
              signal: controller.signal,
              headers: { 'User-Agent': 'ESP32-Hole-Gravity/6.0' },
            });
            clearTimeout(timer);
            if (res.ok) {
              const text = await res.text();
              const capped = text.length > 2_500_000 ? text.slice(0, 2_500_000) : text;
              return { adlist, rawText: capped, httpStatus: res.status, usedFallback: false };
            }
          } catch {
            // Fall through to cached bundle fallback
          }
        }
        return { adlist, rawText: '', httpStatus: 0, usedFallback: true };
      })
    );

    for (const entry of fetchedResults) {
      const { adlist, usedFallback, httpStatus } = entry;
      let rawText = entry.rawText;
      logs.push(`[i] Target: ${adlist.address}`);

      if (!usedFallback) {
        adlist.status = 1;
        logs.push(`[✓] Status: HTTP ${httpStatus} OK (${(rawText.length / 1024).toFixed(1)} KB streamed)`);
      } else if (adlist.builtInKey) {
        rawText = buildExpandedBundle(adlist.builtInKey);
        adlist.status = 3;
        logs.push(`[i] Using cached ESP32-Hole bundle (${adlist.builtInKey})`);
      } else {
        adlist.status = 4;
        adlist.number = 0;
        adlist.invalidDomains = 0;
        logs.push(`[✗] List download failed: no cached bundle available`);
        continue;
      }

      const parsed = parseAdlistText(rawText, adlist.type === 1 ? 'allow' : 'block');
      adlist.number = parsed.domains.length + parsed.allowDomains.length;
      adlist.invalidDomains = parsed.invalidDomains;
      adlist.abpEntries = parsed.abpEntries;
      adlist.dateUpdated = Math.floor(Date.now() / 1000);

      for (const dom of parsed.domains) {
        gravityDomains.push(dom);
        addSource(dom, adlist, 'block');
      }
      for (const dom of parsed.allowDomains) {
        antigravityDomains.push(dom);
        addSource(dom, adlist, 'allow');
      }

      logs.push(
        `[✓] Parsed ${adlist.number.toLocaleString()} domains (${parsed.abpEntries} ABP rules, ${parsed.invalidDomains} invalid skipped)`
      );
    }

    logs.push('[i] Hashing domains with FNV-1a 64-bit, deduplicating, and sorting...');
    const compiled = compilePhg1Binary(
      gravityDomains,
      antigravityDomains,
      board.defaultBloomBytes,
      5
    );

    this.gravityDomainSources = sourceMap;
    this.compiled = compiled;
    this.backupHistory.unshift({
      timestamp: compiled.buildTimestamp,
      count: compiled.gravityHashes.length,
      crc32Hex: compiled.crc32Hex,
    });
    if (this.backupHistory.length > 10) this.backupHistory.length = 10;

    logs.push(
      `[✓] Built SRAM Bloom filter (${(compiled.bloomBytes / 1024).toFixed(0)} KB, fill ${(
        compiled.bloomFillRatio * 100
      ).toFixed(2)}%, est. FP ${(compiled.estimatedFpRate * 100).toFixed(3)}%)`
    );
    logs.push(
      `[✓] Packed PHG1 binary: ${compiled.gravityHashes.length.toLocaleString()} gravity + ${compiled.antigravityHashes.length.toLocaleString()} antigravity domains`
    );
    logs.push(
      `[✓] Total image size: ${(compiled.buffer.length / 1024).toFixed(1)} KB | CRC32: ${compiled.crc32Hex}`
    );
    logs.push(`[✓] Rotated gravity backup (${this.backupHistory.length}/10) and swapped live partition`);

    return {
      ok: true,
      durationMs: Date.now() - t0,
      gravityCount: compiled.gravityHashes.length,
      antigravityCount: compiled.antigravityHashes.length,
      binarySizeBytes: compiled.buffer.length,
      crc32Hex: compiled.crc32Hex,
      logs,
    };
  }

  public getPhg1Binary(): Uint8Array {
    return this.compiled.buffer;
  }

  // ---- CRUD for Domains, Adlists, Groups, Clients, Local DNS ----

  public getDomainRules(): DomainRule[] {
    return this.domainRules;
  }

  public addDomainRule(input: {
    domain: string;
    type: RuleType;
    comment?: string;
    groups?: number[];
  }): { ok: boolean; rule?: DomainRule; error?: string } {
    const clean = normalizeDomain(input.domain);
    if (!isValidDomain(clean)) {
      return { ok: false, error: `Invalid domain syntax: "${input.domain}"` };
    }
    const exists = this.domainRules.find(
      (r) => r.domain === clean && r.type === input.type
    );
    if (exists) {
      return { ok: false, error: 'Domain already in the specified list' };
    }
    const now = Math.floor(Date.now() / 1000);
    const rule: DomainRule = {
      id: this.nextRuleId++,
      type: input.type,
      domain: clean,
      enabled: true,
      comment: (input.comment ?? '').trim(),
      groups: input.groups && input.groups.length > 0 ? [...input.groups] : [0],
      dateAdded: now,
      dateModified: now,
    };
    this.domainRules.unshift(rule);
    return { ok: true, rule };
  }

  public updateDomainRule(
    id: number,
    patch: Partial<Pick<DomainRule, 'enabled' | 'comment' | 'groups'>>
  ): DomainRule | null {
    const rule = this.domainRules.find((r) => r.id === id);
    if (!rule) return null;
    if (typeof patch.enabled === 'boolean') rule.enabled = patch.enabled;
    if (typeof patch.comment === 'string') rule.comment = patch.comment;
    if (Array.isArray(patch.groups)) rule.groups = [...patch.groups];
    rule.dateModified = Math.floor(Date.now() / 1000);
    return rule;
  }

  public deleteDomainRule(id: number): boolean {
    const idx = this.domainRules.findIndex((r) => r.id === id);
    if (idx === -1) return false;
    this.domainRules.splice(idx, 1);
    return true;
  }

  public deleteDomainByName(domain: string, type: RuleType): boolean {
    const clean = normalizeDomain(domain);
    const idx = this.domainRules.findIndex((r) => r.domain === clean && r.type === type);
    if (idx === -1) return false;
    this.domainRules.splice(idx, 1);
    return true;
  }

  public getAdlists(): AdlistRecord[] {
    return this.adlists;
  }

  public addAdlist(input: {
    address: string;
    type?: 0 | 1;
    comment?: string;
    groups?: number[];
  }): { ok: boolean; adlist?: AdlistRecord; error?: string } {
    const addr = input.address.trim();
    if (!/^https?:\/\/\S+$/i.test(addr)) {
      return { ok: false, error: 'Adlist address must be a valid http(s):// URL' };
    }
    const listType: 0 | 1 = input.type === 1 ? 1 : 0;
    if (this.adlists.some((a) => a.address === addr && a.type === listType)) {
      return { ok: false, error: 'Adlist URL already configured for this list type' };
    }
    const adlist: AdlistRecord = {
      id: this.nextAdlistId++,
      address: addr,
      type: listType,
      enabled: true,
      comment: (input.comment ?? '').trim(),
      groups: input.groups && input.groups.length > 0 ? [...input.groups] : [0],
      dateAdded: Math.floor(Date.now() / 1000),
      dateUpdated: null,
      number: 0,
      invalidDomains: 0,
      abpEntries: 0,
      status: 0,
    };
    this.adlists.push(adlist);
    return { ok: true, adlist };
  }

  public toggleAdlist(id: number, enabled: boolean): AdlistRecord | null {
    const adlist = this.adlists.find((a) => a.id === id);
    if (!adlist) return null;
    adlist.enabled = enabled;
    return adlist;
  }

  public deleteAdlist(id: number): boolean {
    const idx = this.adlists.findIndex((a) => a.id === id);
    if (idx === -1) return false;
    this.adlists.splice(idx, 1);
    return true;
  }

  public getGroups(): GroupRecord[] {
    return this.groups;
  }

  public addGroup(name: string, description = ''): { ok: boolean; group?: GroupRecord; error?: string } {
    const cleanName = name.trim();
    if (!cleanName) return { ok: false, error: 'Group name is required' };
    if (this.groups.some((g) => g.name.toLowerCase() === cleanName.toLowerCase())) {
      return { ok: false, error: 'Group name already exists' };
    }
    // Find first free bit slot 1..15 (ESP32 16-bit group bitmask)
    const usedIds = new Set(this.groups.map((g) => g.id));
    let nextId = -1;
    for (let i = 1; i < 16; i++) {
      if (!usedIds.has(i)) {
        nextId = i;
        break;
      }
    }
    if (nextId === -1) {
      return { ok: false, error: 'ESP32 hardware group bitmask limit reached (max 16 groups)' };
    }
    const now = Math.floor(Date.now() / 1000);
    const group: GroupRecord = {
      id: nextId,
      name: cleanName,
      enabled: true,
      description: description.trim(),
      dateAdded: now,
      dateModified: now,
    };
    this.groups.push(group);
    return { ok: true, group };
  }

  public toggleGroup(id: number, enabled: boolean): GroupRecord | null {
    const group = this.groups.find((g) => g.id === id);
    if (!group) return null;
    group.enabled = enabled;
    group.dateModified = Math.floor(Date.now() / 1000);
    return group;
  }

  public deleteGroup(id: number): { ok: boolean; error?: string } {
    if (id === 0) {
      return { ok: false, error: 'Default group (id 0) cannot be deleted (tr_group_zero)' };
    }
    const idx = this.groups.findIndex((g) => g.id === id);
    if (idx === -1) return { ok: false, error: 'Group not found' };
    this.groups.splice(idx, 1);
    // Clean junction references mirroring ON DELETE CASCADE
    for (const r of this.domainRules) r.groups = r.groups.filter((g) => g !== id);
    for (const c of this.clients) c.groups = c.groups.filter((g) => g !== id);
    for (const a of this.adlists) a.groups = a.groups.filter((g) => g !== id);
    return { ok: true };
  }

  public getClients(): ClientRecord[] {
    return this.clients;
  }

  public addClient(input: {
    ip: string;
    hostname?: string;
    mac?: string;
    comment?: string;
    groups?: number[];
  }): { ok: boolean; client?: ClientRecord; error?: string } {
    const ip = input.ip.trim();
    if (!/^(\d{1,3}\.){3}\d{1,3}$/.test(ip)) {
      return { ok: false, error: 'Enter a valid IPv4 address (e.g. 192.168.1.75)' };
    }
    if (this.clients.some((c) => c.ip === ip)) {
      return { ok: false, error: 'Client IP already exists' };
    }
    const client: ClientRecord = {
      id: this.nextClientId++,
      ip,
      hostname: input.hostname?.trim() || ip,
      mac: input.mac?.trim() || '00:00:00:00:00:00',
      comment: input.comment?.trim() || '',
      groups: input.groups && input.groups.length > 0 ? [...input.groups] : [0],
      queries: 0,
      dateAdded: Math.floor(Date.now() / 1000),
    };
    this.clients.push(client);
    return { ok: true, client };
  }

  public updateClientGroups(id: number, groups: number[]): ClientRecord | null {
    const client = this.clients.find((c) => c.id === id);
    if (!client) return null;
    client.groups = groups.length > 0 ? [...groups] : [0];
    return client;
  }

  public deleteClient(id: number): boolean {
    const idx = this.clients.findIndex((c) => c.id === id);
    if (idx === -1) return false;
    this.clients.splice(idx, 1);
    return true;
  }

  public getLocalDns(): LocalDnsRecord[] {
    return this.localDns;
  }

  public addLocalDns(domain: string, ip: string): { ok: boolean; record?: LocalDnsRecord; error?: string } {
    const clean = normalizeDomain(domain);
    const cleanIp = ip.trim();
    if (!isValidDomain(clean)) return { ok: false, error: 'Invalid domain name' };
    if (!/^(\d{1,3}\.){3}\d{1,3}$/.test(cleanIp) && !cleanIp.includes(':')) {
      return { ok: false, error: 'Invalid IPv4 or IPv6 address' };
    }
    const record: LocalDnsRecord = { id: this.nextLocalDnsId++, domain: clean, ip: cleanIp };
    this.localDns.push(record);
    return { ok: true, record };
  }

  public deleteLocalDns(id: number): boolean {
    const idx = this.localDns.findIndex((r) => r.id === id);
    if (idx === -1) return false;
    this.localDns.splice(idx, 1);
    return true;
  }

  public getCnames(): CnameRecord[] {
    return this.cnames;
  }

  public addCname(domain: string, target: string): { ok: boolean; record?: CnameRecord; error?: string } {
    const cleanDom = normalizeDomain(domain);
    const cleanTarget = normalizeDomain(target);
    if (!isValidDomain(cleanDom) || !isValidDomain(cleanTarget)) {
      return { ok: false, error: 'Both CNAME alias and target must be valid domains' };
    }
    const record: CnameRecord = { id: this.nextCnameId++, domain: cleanDom, target: cleanTarget };
    this.cnames.push(record);
    return { ok: true, record };
  }

  public deleteCname(id: number): boolean {
    const idx = this.cnames.findIndex((r) => r.id === id);
    if (idx === -1) return false;
    this.cnames.splice(idx, 1);
    return true;
  }

  public getQueryLog(filters?: {
    search?: string;
    status?: string;
    type?: string;
    client?: string;
    limit?: number;
  }): QueryLogItem[] {
    let list = this.queryLog;
    if (filters?.search) {
      const q = filters.search.toLowerCase();
      list = list.filter(
        (item) =>
          item.domain.includes(q) ||
          item.clientIp.includes(q) ||
          item.clientName.toLowerCase().includes(q)
      );
    }
    if (filters?.status && filters.status !== 'ALL') {
      if (filters.status === 'BLOCKED') {
        list = list.filter((i) => i.status.startsWith('BLOCKED'));
      } else if (filters.status === 'PERMITTED') {
        list = list.filter((i) => !i.status.startsWith('BLOCKED'));
      } else {
        list = list.filter((i) => i.status === filters.status);
      }
    }
    if (filters?.type && filters.type !== 'ALL') {
      list = list.filter((i) => i.type === filters.type);
    }
    if (filters?.client && filters.client !== 'ALL') {
      list = list.filter((i) => i.clientIp === filters.client);
    }
    return list.slice(0, filters?.limit ?? 150);
  }

  public searchLists(domain: string, partial = false, maxResults = 30): SearchResult {
    const needle = normalizeDomain(domain);
    const ruleTypeLabel = (t: RuleType) =>
      t === 0
        ? { type: 'allow', kind: 'exact' }
        : t === 1
          ? { type: 'deny', kind: 'exact' }
          : t === 2
            ? { type: 'allow', kind: 'wildcard' }
            : { type: 'deny', kind: 'wildcard' };

    const matchedDomains = this.domainRules
      .filter((r) => (partial ? r.domain.includes(needle) : r.domain === needle))
      .slice(0, maxResults)
      .map((r) => ({
        domain: r.domain,
        ...ruleTypeLabel(r.type),
        enabled: r.enabled,
      }));

    const matchedGravity: Array<{ address: string; type: 'block' | 'allow'; domain: string }> = [];
    if (needle) {
      for (const [dom, sources] of this.gravityDomainSources.entries()) {
        if (matchedGravity.length >= maxResults) break;
        const hit = partial ? dom.includes(needle) : dom === needle;
        if (hit) {
          for (const src of sources) {
            matchedGravity.push({ address: src.address, type: src.type, domain: dom });
          }
        }
      }
    }

    return {
      domain: needle,
      partial,
      domains: matchedDomains,
      gravity: matchedGravity,
    };
  }

  public flushLogs(): void {
    this.queryLog = [];
    for (const b of this.historyBuckets) {
      b.total = 0;
      b.blocked = 0;
      b.cached = 0;
      b.forwarded = 0;
    }
  }

  public flushCache(): number {
    const count = this.dnsCache.size;
    this.dnsCache.clear();
    return count;
  }

  public flushNetworkTable(): void {
    for (const c of this.clients) c.queries = 0;
  }

  public getSummaryStats(): SummaryStats {
    this.checkBlockingTimer();
    const board = BOARD_PROFILES[this.boardId];
    const budget = computeHardwareBudget(
      this.boardId,
      this.compiled.gravityHashes.length,
      this.compiled.antigravityHashes.length,
      this.domainRules.length
    );

    const histTotal = this.historyBuckets.reduce((acc, b) => acc + b.total, 0);
    const histBlocked = this.historyBuckets.reduce((acc, b) => acc + b.blocked, 0);
    const histCached = this.historyBuckets.reduce((acc, b) => acc + b.cached, 0);
    const histForwarded = this.historyBuckets.reduce((acc, b) => acc + b.forwarded, 0);
    const percentBlocked = histTotal > 0 ? Number(((histBlocked / histTotal) * 100).toFixed(1)) : 0;

    const permittedMap = new Map<string, number>();
    const blockedMap = new Map<string, number>();
    const clientMap = new Map<string, number>();
    const typeMap: Record<string, number> = {};
    const uniqueDomainsSet = new Set<string>();

    for (const q of this.queryLog) {
      uniqueDomainsSet.add(q.domain);
      typeMap[q.type] = (typeMap[q.type] ?? 0) + 1;
      clientMap.set(q.clientIp, (clientMap.get(q.clientIp) ?? 0) + 1);
      if (q.status.startsWith('BLOCKED')) {
        blockedMap.set(q.domain, (blockedMap.get(q.domain) ?? 0) + 1);
      } else {
        permittedMap.set(q.domain, (permittedMap.get(q.domain) ?? 0) + 1);
      }
    }

    const toTop = (map: Map<string, number>, labelFn?: (k: string) => string): TopEntry[] =>
      Array.from(map.entries())
        .sort((a, b) => b[1] - a[1])
        .slice(0, 8)
        .map(([key, count]) => ({ key, label: labelFn ? labelFn(key) : undefined, count }));

    return {
      blocking: this.blockingEnabled ? 'enabled' : 'disabled',
      blockingTimerRemainingSec: this.getBlockingRemainingSec(),
      blockingMode: this.blockingMode,
      queryLogging: this.queryLogging,
      upstreamServers: [...this.upstreamServers],
      queries: {
        total: histTotal,
        blocked: histBlocked,
        percentBlocked,
        cached: histCached,
        forwarded: histForwarded,
        uniqueDomains: uniqueDomainsSet.size,
        uniqueClients: this.clients.length,
      },
      gravity: {
        domainsBeingBlocked: this.compiled.gravityHashes.length,
        antigravityDomains: this.compiled.antigravityHashes.length,
        lastUpdated: this.compiled.buildTimestamp,
        binarySizeBytes: this.compiled.buffer.length,
        crc32Hex: this.compiled.crc32Hex,
        bloomBytes: this.compiled.bloomBytes,
        bloomK: this.compiled.bloomK,
        backupCount: this.backupHistory.length,
      },
      hardware: {
        boardId: this.boardId,
        uptimeSec: Math.floor((Date.now() - this.bootedAtMs) / 1000),
        cpuTempC: board.id === 'wt32-eth01' ? 49.4 : board.id === 'esp32-s3-n16r8' ? 44.2 : 46.8,
        wifiRssiDbm: board.id === 'wt32-eth01' ? null : -52,
        linkLabel: board.id === 'wt32-eth01' ? '100Mbps Full-Duplex ETH' : 'Wi-Fi STA (-52 dBm)',
        cacheEntries: this.dnsCache.size,
        cacheMaxSlots: board.defaultCacheSlots,
        ringEntries: this.queryLog.length,
        ringMaxSlots: board.defaultRingSlots,
        budget,
      },
      topPermitted: toTop(permittedMap),
      topBlocked: toTop(blockedMap),
      topClients: toTop(
        clientMap,
        (ip) => this.clients.find((c) => c.ip === ip)?.hostname ?? ip
      ),
      queryTypes: typeMap,
      history: this.historyBuckets,
    };
  }

  public generateConfigHeader(): string {
    const board = BOARD_PROFILES[this.boardId];
    const modeEnum =
      this.blockingMode === 'NXDOMAIN'
        ? 'BlockingMode::NXDOMAIN'
        : this.blockingMode === 'NODATA'
          ? 'BlockingMode::NODATA'
          : 'BlockingMode::NULL_IP';

    const localLines = this.localDns
      .map((r) => `  { "${r.domain}", "${r.ip}" },`)
      .join('\n');
    const ruleLines = this.domainRules
      .filter((r) => r.enabled)
      .slice(0, 32)
      .map((r) => {
        const maskHex = '0x' + this.getRuleGroupMask(r.groups).toString(16).padStart(4, '0');
        const rt =
          r.type === 0
            ? 'RuleType::EXACT_ALLOW'
            : r.type === 1
              ? 'RuleType::EXACT_DENY'
              : r.type === 2
                ? 'RuleType::WILDCARD_ALLOW'
                : 'RuleType::WILDCARD_DENY';
        return `  { ${formatHash64(fnv1a64(r.domain))}ULL, ${maskHex}, ${rt}, true }, // ${r.domain}`;
      })
      .join('\n');

    return `// Auto-generated by ESP32-Hole Workbench for ${board.name}
// PHG1 CRC32: ${this.compiled.crc32Hex} | Gravity Domains: ${this.compiled.gravityHashes.length}
#pragma once
#include "gravity_phg1.h"

#define ESP32_TARGET_PROFILE   "${board.id}"
#define ESP32_HOLE_UPSTREAM_1  "${this.upstreamServers[0] ?? '1.1.1.1'}"
#define ESP32_HOLE_UPSTREAM_2  "${this.upstreamServers[1] ?? '9.9.9.9'}"
#define PHG1_BLOOM_BYTES       ${board.defaultBloomBytes}
#define DNS_CACHE_SLOTS        ${board.defaultCacheSlots}
#define QUERY_RING_SLOTS       ${board.defaultRingSlots}

static constexpr BlockingMode DEFAULT_BLOCKING_MODE = ${modeEnum};

struct LocalDnsStatic { const char* domain; const char* ip; };
static constexpr LocalDnsStatic STATIC_LOCAL_DNS[] = {
${localLines || '  { "pi.hole", "192.168.1.2" },'}
};

static constexpr CustomRule STATIC_CUSTOM_RULES[] = {
${ruleLines || '  // No custom rules defined'}
};
`;
  }

  public exportTeleporter(): Record<string, unknown> {
    return {
      format: 'esp32-hole-teleporter-v1',
      exportedAt: new Date().toISOString(),
      boardId: this.boardId,
      blockingMode: this.blockingMode,
      queryLogging: this.queryLogging,
      upstreamServers: this.upstreamServers,
      groups: this.groups,
      domainRules: this.domainRules,
      adlists: this.adlists,
      clients: this.clients,
      localDns: this.localDns,
      cnames: this.cnames,
    };
  }

  public importTeleporter(payload: Record<string, unknown>): { ok: boolean; error?: string } {
    if (payload.format !== 'esp32-hole-teleporter-v1') {
      return { ok: false, error: 'Unsupported Teleporter backup format' };
    }
    if (Array.isArray(payload.groups)) this.groups = payload.groups as GroupRecord[];
    if (Array.isArray(payload.domainRules)) this.domainRules = payload.domainRules as DomainRule[];
    if (Array.isArray(payload.adlists)) this.adlists = payload.adlists as AdlistRecord[];
    if (Array.isArray(payload.clients)) this.clients = payload.clients as ClientRecord[];
    if (Array.isArray(payload.localDns)) this.localDns = payload.localDns as LocalDnsRecord[];
    if (Array.isArray(payload.cnames)) this.cnames = payload.cnames as CnameRecord[];
    if (Array.isArray(payload.upstreamServers)) {
      this.setUpstreamServers(payload.upstreamServers as string[]);
    }
    if (payload.blockingMode === 'NULL' || payload.blockingMode === 'NXDOMAIN' || payload.blockingMode === 'NODATA') {
      this.blockingMode = payload.blockingMode;
    }
    this.compileFromBundlesSync();
    return { ok: true };
  }

  /**
   * Executes authentic Pi-hole CLI commands mirroring `/pihole`, `list.sh`, `query.sh`,
   * `piholeLogFlush.sh`, `piholeNetworkFlush.sh`, `version.sh`, and `/firmware/src/cli_repl.cpp`
   */
  public async runCliCommand(rawCommand: string): Promise<CliResult> {
    const trimmed = rawCommand.trim();
    const lines: CliResult['lines'] = [];
    if (!trimmed) {
      return { command: trimmed, exitCode: 0, lines };
    }

    const tokens = trimmed.split(/\s+/);
    const args = tokens[0] === 'pihole' ? tokens.slice(1) : tokens;
    const cmd = args[0] ?? 'help';

    if (cmd === 'help' || cmd === '-h' || cmd === '--help') {
      lines.push(
        { level: 'accent', text: 'Usage: pihole [options]  (ESP32-Hole UART 115200 / Web CLI)' },
        { level: 'plain', text: '  status                    Display ESP32-Hole DNS, blocking & heap status' },
        { level: 'plain', text: '  enable                    Enable Pi-hole blocking' },
        { level: 'plain', text: '  disable [Ns|Nm]           Disable blocking forever or for a timer (e.g. 5m)' },
        { level: 'plain', text: '  allow / deny <domain>     Add exact domain (-d to remove, -l to list)' },
        { level: 'plain', text: '  --wild / --allow-wild <d> Add suffix-walk wildcard deny/allow rule' },
        { level: 'plain', text: '  -q [--partial] <domain>   Query PHG1 Gravity & custom lists for a domain' },
        { level: 'plain', text: '  -g, updateGravity         Compile PHG1 binary gravity index from adlists' },
        { level: 'plain', text: '  -f, flush                 Flush query log ring buffer' },
        { level: 'plain', text: '  reloaddns                 Flush fixed-slot LRU DNS cache' },
        { level: 'plain', text: '  networkflush              Reset client query counters' },
        { level: 'plain', text: '  logging [on|off]          Toggle query ring-buffer logging' },
        { level: 'plain', text: '  api <endpoint>            Inspect local FTL v6 JSON endpoint (e.g. stats/summary)' },
        { level: 'plain', text: '  -d, debug                 Run ESP32 hardware & Gravity diagnostics' },
        { level: 'plain', text: '  -v, version               Show ESP32-Hole firmware & PHG1 format versions' }
      );
      return { command: trimmed, exitCode: 0, lines };
    }

    if (cmd === 'status') {
      const s = this.getSummaryStats();
      lines.push(
        { level: 'ok', text: `  [✓] ESP32-Hole lwIP DNS listening on port 53 (${s.hardware.boardId})` },
        { level: 'plain', text: '       [✓] UDP (IPv4)   [✓] TCP (IPv4)   [✓] UDP (IPv6)' },
        {
          level: s.blocking === 'enabled' ? 'ok' : 'err',
          text: `  [${s.blocking === 'enabled' ? '✓' : '✗'}] Pi-hole blocking is ${s.blocking}${
            s.blockingTimerRemainingSec ? ` (re-enables in ${s.blockingTimerRemainingSec}s)` : ''
          }`,
        },
        {
          level: 'info',
          text: `  [i] PHG1 Gravity: ${s.gravity.domainsBeingBlocked.toLocaleString()} domains (${(
            s.gravity.binarySizeBytes / 1024
          ).toFixed(1)} KB, CRC32 ${s.gravity.crc32Hex})`,
        },
        {
          level: 'info',
          text: `  [i] Free SRAM Heap: ${Math.round(s.hardware.budget.sramFreeBytes / 1024)} KB | Flash Gravity: ${s.hardware.budget.flashGravityPercent}%`,
        }
      );
      return { command: trimmed, exitCode: 0, lines };
    }

    if (cmd === 'enable') {
      this.setBlocking(true, null);
      lines.push({ level: 'ok', text: '  [✓] Pi-hole enabled forever' });
      return { command: trimmed, exitCode: 0, lines };
    }

    if (cmd === 'disable') {
      const dur = args[1];
      let secs: number | null = null;
      if (dur) {
        const m = dur.match(/^(\d+)([sm])?$/i);
        if (!m) {
          lines.push({ level: 'err', text: `  [✗] Unknown format for blocking timer: ${dur}` });
          return { command: trimmed, exitCode: 1, lines };
        }
        secs = Number(m[1]) * (m[2]?.toLowerCase() === 'm' ? 60 : 1);
      }
      this.setBlocking(false, secs);
      lines.push({
        level: 'ok',
        text: secs ? `  [✓] Pi-hole disabled for ${secs}s` : '  [✓] Pi-hole disabled forever',
      });
      return { command: trimmed, exitCode: 0, lines };
    }

    if (
      cmd === 'allow' ||
      cmd === 'allowlist' ||
      cmd === 'deny' ||
      cmd === 'denylist' ||
      cmd === '--wild' ||
      cmd === 'wildcard' ||
      cmd === '--allow-wild' ||
      cmd === 'allow-wild'
    ) {
      const ruleType: RuleType =
        cmd === 'allow' || cmd === 'allowlist'
          ? 0
          : cmd === 'deny' || cmd === 'denylist'
            ? 1
            : cmd === '--allow-wild' || cmd === 'allow-wild'
              ? 2
              : 3;

      if (args.includes('-l') || args.includes('--list')) {
        const matching = this.domainRules.filter((r) => r.type === ruleType);
        if (matching.length === 0) {
          lines.push({ level: 'info', text: '  [i] No domains found in the specified list' });
        } else {
          lines.push({ level: 'ok', text: `  [✓] Found ${matching.length} domain(s):` });
          for (const r of matching) {
            lines.push({
              level: 'plain',
              text: `    - ${r.domain} (FNV1a64=${formatHash64(fnv1a64(r.domain))}, mask=0x${this.getRuleGroupMask(r.groups).toString(16).padStart(4, '0')})`,
            });
          }
        }
        return { command: trimmed, exitCode: 0, lines };
      }

      const remove = args.includes('-d') || args.includes('remove') || args.includes('delete');
      const targetDomains = args
        .slice(1)
        .filter((a) => !['-d', 'remove', 'delete', '-q', '--quiet'].includes(a));
      if (targetDomains.length === 0) {
        lines.push({ level: 'err', text: `  [✗] Specify one or more domains, e.g. pihole ${cmd} example.com` });
        return { command: trimmed, exitCode: 1, lines };
      }
      for (const dom of targetDomains) {
        if (remove) {
          const ok = this.deleteDomainByName(dom, ruleType);
          lines.push(
            ok
              ? { level: 'ok', text: `  [✓] Removed ${dom}` }
              : { level: 'info', text: `  [i] Domain not found: ${dom}` }
          );
        } else {
          const res = this.addDomainRule({ domain: dom, type: ruleType, comment: 'Added via CLI' });
          lines.push(
            res.ok
              ? {
                  level: 'ok',
                  text: `  [✓] Added ${dom} (FNV1a64=${formatHash64(fnv1a64(dom))})`,
                }
              : { level: 'err', text: `  [✗] Failed to add ${dom}: ${res.error}` }
          );
        }
      }
      return { command: trimmed, exitCode: 0, lines };
    }

    if (cmd === '-q' || cmd === 'query') {
      const partial = args.includes('--partial');
      const dom = args.slice(1).find((a) => !a.startsWith('-'));
      if (!dom) {
        lines.push({ level: 'err', text: '  [✗] No domain specified. Usage: pihole -q [--partial] <domain>' });
        return { command: trimmed, exitCode: 1, lines };
      }
      const result = this.searchLists(dom, partial);
      const hashHex = formatHash64(fnv1a64(dom));
      const modeStr = partial ? 'partially' : 'exactly';
      lines.push({ level: 'info', text: `  [i] FNV-1a 64-bit hash for '${result.domain}': ${hashHex}` });
      lines.push({
        level: 'plain',
        text: `  Found ${result.domains.length} custom rule(s) ${modeStr} matching '${result.domain}'.`,
      });
      for (const d of result.domains) {
        lines.push({ level: 'ok', text: `    - ${d.domain} (${d.kind} ${d.type})` });
      }
      lines.push({
        level: 'plain',
        text: `  Found ${result.gravity.length} PHG1 Gravity entry(s) ${modeStr} matching '${result.domain}'.`,
      });
      for (const g of result.gravity.slice(0, 12)) {
        lines.push({
          level: g.type === 'block' ? 'err' : 'ok',
          text: `    - ${g.domain} [${g.type}] <- ${g.address}`,
        });
      }
      if (!partial && result.domains.length === 0 && result.gravity.length === 0) {
        lines.push({ level: 'info', text: `  Hint: Try partial matching with: pihole -q --partial ${result.domain}` });
      }
      return { command: trimmed, exitCode: 0, lines };
    }

    if (cmd === '-g' || cmd === 'updateGravity') {
      const res = await this.compileGravity(true);
      for (const log of res.logs) {
        const level = log.startsWith('[✓]') ? 'ok' : log.startsWith('[✗]') ? 'err' : 'info';
        lines.push({ level, text: `  ${log}` });
      }
      return { command: trimmed, exitCode: 0, lines };
    }

    if (cmd === '-f' || cmd === 'flush') {
      this.flushLogs();
      lines.push({ level: 'ok', text: '  [✓] Flushed ESP32 query log ring buffer and 24h counters' });
      return { command: trimmed, exitCode: 0, lines };
    }

    if (cmd === 'reloaddns' || cmd === 'reloadlists') {
      const cleared = this.flushCache();
      lines.push({ level: 'ok', text: `  [✓] Flushed ${cleared} entries from ESP32 DNS LRU cache` });
      return { command: trimmed, exitCode: 0, lines };
    }

    if (cmd === 'networkflush') {
      this.flushNetworkTable();
      lines.push({ level: 'ok', text: '  [✓] Flushed ESP32 client network table counters' });
      return { command: trimmed, exitCode: 0, lines };
    }

    if (cmd === 'logging') {
      const opt = args[1];
      if (opt === 'on') {
        this.setQueryLogging(true);
        lines.push({ level: 'ok', text: '  [✓] Query ring-buffer logging enabled' });
        return { command: trimmed, exitCode: 0, lines };
      }
      if (opt === 'off') {
        this.setQueryLogging(false);
        if (args[2] !== 'noflush') this.flushLogs();
        lines.push({ level: 'ok', text: '  [✓] Query ring-buffer logging disabled' });
        return { command: trimmed, exitCode: 0, lines };
      }
      lines.push({ level: 'err', text: '  [✗] Usage: pihole logging [on|off|off noflush]' });
      return { command: trimmed, exitCode: 1, lines };
    }

    if (cmd === '-v' || cmd === 'version') {
      const board = BOARD_PROFILES[this.boardId];
      lines.push(
        { level: 'accent', text: '  ESP32-Hole Firmware Core v6.0.0-esp32 (Port of Pi-hole Core)' },
        { level: 'plain', text: `    Target Board: ${board.name} (${board.chip} @ ${board.clockMhz}MHz)` },
        { level: 'plain', text: `    Gravity Binary Spec: PHG1 v1 (replaces SQLite gravity.db v21)` },
        { level: 'plain', text: `    FTL API Compatibility: Pi-hole FTL v6 REST subset` }
      );
      return { command: trimmed, exitCode: 0, lines };
    }

    if (cmd === '-d' || cmd === 'debug') {
      const s = this.getSummaryStats();
      const b = s.hardware.budget;
      lines.push(
        { level: 'accent', text: '  *** [ DIAGNOSING ]: ESP32-Hole Hardware & Sinkhole Health ***' },
        { level: 'ok', text: `  [✓] Target MCU: ${b.board.name} (${b.board.network})` },
        {
          level: b.status === 'overflow' ? 'err' : 'ok',
          text: `  [${b.status === 'overflow' ? '✗' : '✓'}] SRAM Usage: ${Math.round(b.sramTotalUsedBytes / 1024)} KB / ${Math.round(b.board.sramBytes / 1024)} KB (${b.sramPercent}%)`,
        },
        {
          level: 'ok',
          text: `  [✓] PHG1 Partition CRC32: ${s.gravity.crc32Hex} (${s.gravity.domainsBeingBlocked.toLocaleString()} domains, ${(s.gravity.binarySizeBytes / 1024).toFixed(1)} KB)`,
        },
        {
          level: 'ok',
          text: `  [✓] Upstream DNS Resolvers: ${s.upstreamServers.join(', ')} | Blocking Mode: ${s.blockingMode}`,
        },
        {
          level: 'info',
          text: `  [i] Active Groups: ${this.groups.filter((g) => g.enabled).length}/16 bitmask slots | Custom Rules: ${this.domainRules.length}/256`,
        }
      );
      for (const w of b.warnings) {
        lines.push({ level: 'err', text: `  [!] Warning: ${w}` });
      }
      return { command: trimmed, exitCode: 0, lines };
    }

    if (cmd === 'api') {
      const endpoint = (args[1] ?? 'stats/summary').replace(/^\/+/, '');
      let data: unknown = { error: `Unknown endpoint: /api/${endpoint}` };
      if (endpoint === 'stats/summary') {
        const s = this.getSummaryStats();
        data = {
          queries: s.queries,
          gravity: s.gravity,
          blocking: s.blocking,
          hardware: { target: s.hardware.boardId, sramFreeBytes: s.hardware.budget.sramFreeBytes },
        };
      } else if (endpoint === 'dns/blocking') {
        data = { blocking: this.blockingEnabled ? 'enabled' : 'disabled', timer: this.getBlockingRemainingSec() };
      } else if (endpoint === 'groups') {
        data = { groups: this.groups };
      } else if (endpoint === 'lists') {
        data = { lists: this.adlists };
      } else if (endpoint === 'clients') {
        data = { clients: this.clients };
      }
      lines.push({ level: 'info', text: `  GET /api/${endpoint} -> 200 OK` });
      for (const l of JSON.stringify(data, null, 2).split('\n')) {
        lines.push({ level: 'plain', text: `  ${l}` });
      }
      return { command: trimmed, exitCode: 0, lines };
    }

    lines.push({
      level: 'err',
      text: `  [✗] Unknown pihole command '${cmd}'. Run 'pihole help' for supported commands.`,
    });
    return { command: trimmed, exitCode: 1, lines };
  }
}
