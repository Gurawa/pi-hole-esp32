import type { BoardId, BoardProfile, MemoryBudgetReport } from './types';

export const FNV1A_64_OFFSET = 14695981039346656037n;
export const FNV1A_64_PRIME = 1099511628211n;
export const MASK_64 = 0xffffffffffffffffn;

export const PHG1_HEADER_BYTES = 64;
export const PHG1_MAGIC = 'PHG1';
export const PHG1_VERSION = 1;

export const BOARD_PROFILES: Record<BoardId, BoardProfile> = {
  'esp32-s3-n16r8': {
    id: 'esp32-s3-n16r8',
    name: 'ESP32-S3-DevKitC-1 (N16R8)',
    chip: 'Xtensa LX7 Dual-Core',
    clockMhz: 240,
    cores: 2,
    network: 'Wi-Fi 802.11 b/g/n',
    sramBytes: 512 * 1024,
    psramBytes: 8 * 1024 * 1024,
    flashBytes: 16 * 1024 * 1024,
    gravityPartitionBytes: 8 * 1024 * 1024,
    defaultBloomBytes: 128 * 1024,
    defaultCacheSlots: 1024,
    defaultRingSlots: 2048,
    usesFlashMmap: false,
    typicalPowerMw: 420,
  },
  'esp32-wroom-32': {
    id: 'esp32-wroom-32',
    name: 'ESP32-WROOM-32 (4MB)',
    chip: 'Xtensa LX6 Dual-Core',
    clockMhz: 240,
    cores: 2,
    network: 'Wi-Fi 802.11 b/g/n',
    sramBytes: 520 * 1024,
    psramBytes: 0,
    flashBytes: 4 * 1024 * 1024,
    gravityPartitionBytes: 1536 * 1024,
    defaultBloomBytes: 32 * 1024,
    defaultCacheSlots: 256,
    defaultRingSlots: 256,
    usesFlashMmap: true,
    typicalPowerMw: 360,
  },
  'wt32-eth01': {
    id: 'wt32-eth01',
    name: 'WT32-ETH01 (Wired LAN8720)',
    chip: 'Xtensa LX6 Dual-Core',
    clockMhz: 240,
    cores: 2,
    network: '100Mbps RJ45 Ethernet + Wi-Fi',
    sramBytes: 520 * 1024,
    psramBytes: 0,
    flashBytes: 4 * 1024 * 1024,
    gravityPartitionBytes: 1536 * 1024,
    defaultBloomBytes: 32 * 1024,
    defaultCacheSlots: 256,
    defaultRingSlots: 256,
    usesFlashMmap: true,
    typicalPowerMw: 490,
  },
};

export function normalizeDomain(raw: string): string {
  return raw.trim().toLowerCase().replace(/\.+$/, '');
}

export function isValidDomain(domain: string): boolean {
  if (!domain || domain.length > 253 || !domain.includes('.')) return false;
  if (domain.startsWith('.') || domain.endsWith('.')) return false;
  const labels = domain.split('.');
  if (labels.length < 2) return false;
  return labels.every(
    (label) =>
      label.length >= 1 &&
      label.length <= 63 &&
      /^[a-z0-9]([a-z0-9_-]*[a-z0-9])?$/.test(label)
  );
}

/**
 * Bit-identical FNV-1a 64-bit hash to /firmware/src/gravity_phg1.h
 */
export function fnv1a64(domain: string): bigint {
  const normalized = normalizeDomain(domain);
  let h = FNV1A_64_OFFSET;
  for (let i = 0; i < normalized.length; i++) {
    h ^= BigInt(normalized.charCodeAt(i) & 0xff);
    h = (h * FNV1A_64_PRIME) & MASK_64;
  }
  return h;
}

export function formatHash64(hash: bigint): string {
  return '0x' + (hash & MASK_64).toString(16).padStart(16, '0');
}

/**
 * Murmur3 fmix64 avalanche matching /firmware/src/gravity_phg1.h
 */
export function fmix64(input: bigint): bigint {
  let k = input & MASK_64;
  k ^= k >> 33n;
  k = (k * 0xff51afd7ed558ccdn) & MASK_64;
  k ^= k >> 33n;
  k = (k * 0xc4ceb9fe1a85ec53n) & MASK_64;
  k ^= k >> 33n;
  return k & MASK_64;
}

/**
 * Walk domain suffixes from full QNAME down to registrable 2-label root
 * (never bare TLD), matching C++ nextParentLabel().
 */
export function domainSuffixes(rawDomain: string): string[] {
  const norm = normalizeDomain(rawDomain);
  if (!norm) return [];
  const parts = norm.split('.').filter(Boolean);
  if (parts.length < 2) return [norm];
  const suffixes: string[] = [];
  for (let i = 0; i <= parts.length - 2; i++) {
    suffixes.push(parts.slice(i).join('.'));
  }
  return suffixes;
}

// Standard IEEE 802.3 CRC32 table
const CRC32_TABLE = new Uint32Array(256);
for (let i = 0; i < 256; i++) {
  let c = i;
  for (let k = 0; k < 8; k++) {
    c = (c & 1) !== 0 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  }
  CRC32_TABLE[i] = c >>> 0;
}

export function crc32(bytes: Uint8Array): number {
  let crc = 0xffffffff;
  for (let i = 0; i < bytes.length; i++) {
    crc = CRC32_TABLE[(crc ^ bytes[i]) & 0xff] ^ (crc >>> 8);
  }
  return (crc ^ 0xffffffff) >>> 0;
}

export function probeBloom(
  bloom: Uint8Array,
  hash: bigint,
  k: number
): { maybeContains: boolean; probedBits: number[]; missedBit: number | null } {
  if (bloom.length === 0) {
    return { maybeContains: true, probedBits: [], missedBit: null };
  }
  const totalBits = BigInt(bloom.length) * 8n;
  const h1 = hash & MASK_64;
  const h2 = fmix64(hash);
  const probedBits: number[] = [];
  for (let i = 0; i < k; i++) {
    const bitIdx = Number((h1 + BigInt(i) * h2) % totalBits);
    probedBits.push(bitIdx);
    const isSet = (bloom[bitIdx >>> 3] & (1 << (bitIdx & 7))) !== 0;
    if (!isSet) {
      return { maybeContains: false, probedBits, missedBit: bitIdx };
    }
  }
  return { maybeContains: true, probedBits, missedBit: null };
}

export function insertBloom(bloom: Uint8Array, hash: bigint, k: number): void {
  if (bloom.length === 0) return;
  const totalBits = BigInt(bloom.length) * 8n;
  const h1 = hash & MASK_64;
  const h2 = fmix64(hash);
  for (let i = 0; i < k; i++) {
    const bitIdx = Number((h1 + BigInt(i) * h2) % totalBits);
    bloom[bitIdx >>> 3] |= 1 << (bitIdx & 7);
  }
}

export function binarySearch64(
  arr: BigUint64Array,
  target: bigint
): { found: boolean; steps: number; index: number } {
  let lo = 0;
  let hi = arr.length;
  let steps = 0;
  while (lo < hi) {
    steps++;
    const mid = lo + ((hi - lo) >>> 1);
    const v = arr[mid];
    if (v === target) {
      return { found: true, steps, index: mid };
    }
    if (v < target) {
      lo = mid + 1;
    } else {
      hi = mid;
    }
  }
  return { found: false, steps, index: -1 };
}

export interface ParsedAdlist {
  domains: string[];
  allowDomains: string[];
  invalidDomains: number;
  abpEntries: number;
}

/**
 * Parses Pi-hole compatible adlists:
 * - Hosts file lines (`0.0.0.0 ads.example.com`, `127.0.0.1 tracker.net`)
 * - Plain domain lists (`ads.example.com`)
 * - Adblock Plus syntax (`||ads.example.com^`, `@@||safe.example.com^`)
 */
export function parseAdlistText(raw: string, listType: 'block' | 'allow'): ParsedAdlist {
  const domains: string[] = [];
  const allowDomains: string[] = [];
  let invalidDomains = 0;
  let abpEntries = 0;

  const lines = raw.split(/\r?\n/);
  for (const rawLine of lines) {
    const trimmed = rawLine.trim();
    if (!trimmed || trimmed.startsWith('#') || trimmed.startsWith('!') || trimmed.startsWith('[')) {
      continue;
    }

    // Strip inline comments
    const clean = trimmed.split('#')[0].trim();
    if (!clean) continue;

    // ABP exception rule: @@||domain.com^
    const abpAllow = clean.match(/^@@\|\|([a-zA-Z0-9._-]+)\^?$/);
    if (abpAllow) {
      const dom = normalizeDomain(abpAllow[1]);
      if (isValidDomain(dom)) {
        allowDomains.push(dom);
        abpEntries++;
      } else {
        invalidDomains++;
      }
      continue;
    }

    // ABP block rule: ||domain.com^
    const abpBlock = clean.match(/^\|\|([a-zA-Z0-9._-]+)\^?$/);
    if (abpBlock) {
      const dom = normalizeDomain(abpBlock[1]);
      if (isValidDomain(dom)) {
        if (listType === 'allow') allowDomains.push(dom);
        else domains.push(dom);
        abpEntries++;
      } else {
        invalidDomains++;
      }
      continue;
    }

    // Skip complex cosmetic / path ABP rules
    if (clean.includes('##') || clean.includes('/') || clean.includes('$')) {
      continue;
    }

    // Hosts format or bare domain
    const parts = clean.split(/\s+/);
    let candidate = parts[0];
    if (
      parts.length >= 2 &&
      (parts[0] === '0.0.0.0' || parts[0] === '127.0.0.1' || parts[0] === '::' || parts[0] === '::1')
    ) {
      candidate = parts[1];
    }

    const dom = normalizeDomain(candidate);
    if (dom === 'localhost' || dom === 'localhost.localdomain' || dom === 'broadcasthost') {
      continue;
    }
    if (isValidDomain(dom)) {
      if (listType === 'allow') allowDomains.push(dom);
      else domains.push(dom);
    } else {
      invalidDomains++;
    }
  }

  return { domains, allowDomains, invalidDomains, abpEntries };
}

export interface CompiledPhg1 {
  buffer: Uint8Array;
  buildTimestamp: number;
  bloomBytes: number;
  bloomK: number;
  bloom: Uint8Array;
  antigravityHashes: BigUint64Array;
  gravityHashes: BigUint64Array;
  crc32Value: number;
  crc32Hex: string;
  bloomFillRatio: number;
  estimatedFpRate: number;
}

function dedupeAndSortHashes(domains: string[]): BigUint64Array {
  const unique = new Set<bigint>();
  for (const dom of domains) {
    const norm = normalizeDomain(dom);
    if (norm) unique.add(fnv1a64(norm));
  }
  const arr = Array.from(unique);
  arr.sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));
  return BigUint64Array.from(arr);
}

/**
 * Compiles domains into the exact binary `PHG1` layout consumed by /firmware/src/gravity_phg1.h
 */
export function compilePhg1Binary(
  gravityDomains: string[],
  antigravityDomains: string[],
  bloomBytes = 32 * 1024,
  bloomK = 5,
  buildTimestamp = Math.floor(Date.now() / 1000)
): CompiledPhg1 {
  const gravityHashes = dedupeAndSortHashes(gravityDomains);
  const antigravityHashes = dedupeAndSortHashes(antigravityDomains);

  const bloom = new Uint8Array(bloomBytes);
  for (let i = 0; i < gravityHashes.length; i++) {
    insertBloom(bloom, gravityHashes[i], bloomK);
  }

  let setBits = 0;
  for (let i = 0; i < bloom.length; i++) {
    let b = bloom[i];
    while (b !== 0) {
      setBits += b & 1;
      b >>>= 1;
    }
  }
  const totalBits = Math.max(1, bloom.length * 8);
  const bloomFillRatio = setBits / totalBits;
  const estimatedFpRate = Math.pow(bloomFillRatio, bloomK);

  const payloadLength =
    bloomBytes + antigravityHashes.length * 8 + gravityHashes.length * 8;
  const buffer = new Uint8Array(PHG1_HEADER_BYTES + payloadLength);
  const view = new DataView(buffer.buffer);

  // Copy payload first to compute CRC32
  let offset = PHG1_HEADER_BYTES;
  buffer.set(bloom, offset);
  offset += bloomBytes;

  for (let i = 0; i < antigravityHashes.length; i++) {
    view.setBigUint64(offset, antigravityHashes[i], true);
    offset += 8;
  }
  for (let i = 0; i < gravityHashes.length; i++) {
    view.setBigUint64(offset, gravityHashes[i], true);
    offset += 8;
  }

  const payloadSlice = buffer.subarray(PHG1_HEADER_BYTES);
  const crc = crc32(payloadSlice);
  const crc32Hex = '0x' + crc.toString(16).padStart(8, '0');

  // Write 64-byte Little-Endian PHG1 Header
  buffer[0] = PHG1_MAGIC.charCodeAt(0);
  buffer[1] = PHG1_MAGIC.charCodeAt(1);
  buffer[2] = PHG1_MAGIC.charCodeAt(2);
  buffer[3] = PHG1_MAGIC.charCodeAt(3);
  view.setUint16(4, PHG1_VERSION, true);
  const flags = (bloomBytes > 0 ? 1 : 0) | (antigravityHashes.length > 0 ? 2 : 0);
  view.setUint16(6, flags, true);
  view.setUint32(8, buildTimestamp >>> 0, true);
  view.setUint32(12, bloomBytes >>> 0, true);
  view.setUint32(16, bloomK >>> 0, true);
  view.setUint32(20, gravityHashes.length >>> 0, true);
  view.setUint32(24, antigravityHashes.length >>> 0, true);
  view.setUint32(28, crc >>> 0, true);

  return {
    buffer,
    buildTimestamp,
    bloomBytes,
    bloomK,
    bloom,
    antigravityHashes,
    gravityHashes,
    crc32Value: crc,
    crc32Hex,
    bloomFillRatio,
    estimatedFpRate,
  };
}

export interface ParsedPhg1Binary {
  valid: boolean;
  error?: string;
  version: number;
  flags: number;
  buildTimestamp: number;
  bloomBytes: number;
  bloomK: number;
  gravityCount: number;
  antigravityCount: number;
  crc32Hex: string;
  bloom: Uint8Array;
  antigravityHashes: BigUint64Array;
  gravityHashes: BigUint64Array;
}

export function parsePhg1Binary(buf: Uint8Array): ParsedPhg1Binary {
  const empty: ParsedPhg1Binary = {
    valid: false,
    version: 0,
    flags: 0,
    buildTimestamp: 0,
    bloomBytes: 0,
    bloomK: 0,
    gravityCount: 0,
    antigravityCount: 0,
    crc32Hex: '0x00000000',
    bloom: new Uint8Array(0),
    antigravityHashes: new BigUint64Array(0),
    gravityHashes: new BigUint64Array(0),
  };

  if (buf.length < PHG1_HEADER_BYTES) {
    return { ...empty, error: 'Buffer shorter than 64-byte PHG1 header' };
  }

  const magic = String.fromCharCode(buf[0], buf[1], buf[2], buf[3]);
  if (magic !== PHG1_MAGIC) {
    return { ...empty, error: `Invalid PHG1 magic: ${magic}` };
  }

  const view = new DataView(buf.buffer, buf.byteOffset, buf.byteLength);
  const version = view.getUint16(4, true);
  const flags = view.getUint16(6, true);
  const buildTimestamp = view.getUint32(8, true);
  const bloomBytes = view.getUint32(12, true);
  const bloomK = view.getUint32(16, true);
  const gravityCount = view.getUint32(20, true);
  const antigravityCount = view.getUint32(24, true);
  const storedCrc = view.getUint32(28, true);

  const expectedSize =
    PHG1_HEADER_BYTES + bloomBytes + (antigravityCount + gravityCount) * 8;
  if (buf.length < expectedSize) {
    return { ...empty, error: `Truncated PHG1 payload (expected ${expectedSize} bytes)` };
  }

  const actualCrc = crc32(buf.subarray(PHG1_HEADER_BYTES, expectedSize));
  if (actualCrc !== storedCrc) {
    return {
      ...empty,
      error: `CRC32 mismatch (expected 0x${storedCrc.toString(16)}, got 0x${actualCrc.toString(16)})`,
    };
  }

  let offset = PHG1_HEADER_BYTES;
  const bloom = buf.slice(offset, offset + bloomBytes);
  offset += bloomBytes;

  const antigravityHashes = new BigUint64Array(antigravityCount);
  for (let i = 0; i < antigravityCount; i++) {
    antigravityHashes[i] = view.getBigUint64(offset, true);
    offset += 8;
  }

  const gravityHashes = new BigUint64Array(gravityCount);
  for (let i = 0; i < gravityCount; i++) {
    gravityHashes[i] = view.getBigUint64(offset, true);
    offset += 8;
  }

  return {
    valid: true,
    version,
    flags,
    buildTimestamp,
    bloomBytes,
    bloomK,
    gravityCount,
    antigravityCount,
    crc32Hex: '0x' + storedCrc.toString(16).padStart(8, '0'),
    bloom,
    antigravityHashes,
    gravityHashes,
  };
}

/**
 * Computes exact ESP32 SRAM, PSRAM, and Flash Gravity partition utilization
 */
export function computeHardwareBudget(
  boardId: BoardId,
  domainCount: number,
  antigravityCount: number,
  customRulesCount: number,
  bloomBytesOverride?: number,
  cacheSlotsOverride?: number,
  ringSlotsOverride?: number
): MemoryBudgetReport {
  const board = BOARD_PROFILES[boardId];
  const bloomBytes = bloomBytesOverride ?? board.defaultBloomBytes;
  const cacheSlots = cacheSlotsOverride ?? board.defaultCacheSlots;
  const ringSlots = ringSlotsOverride ?? board.defaultRingSlots;

  const gravityIndexBytes = (domainCount + antigravityCount) * 8;
  const binaryTotalBytes = PHG1_HEADER_BYTES + bloomBytes + gravityIndexBytes;

  // FreeRTOS + lwIP + Wi-Fi/ETH driver + HTTP server baseline SRAM footprint
  const sramBaseUsedBytes = board.id === 'wt32-eth01' ? 196 * 1024 : 214 * 1024;
  const customRulesBytes = customRulesCount * 16;
  const sramBloomBytes = bloomBytes;
  const sramCacheBytes = board.psramBytes > 0 ? 4 * 1024 : cacheSlots * 24;
  const sramRingBytes = board.psramBytes > 0 ? 4 * 1024 : ringSlots * 80;

  const sramTotalUsedBytes =
    sramBaseUsedBytes + customRulesBytes + sramBloomBytes + sramCacheBytes + sramRingBytes;
  const sramFreeBytes = Math.max(0, board.sramBytes - sramTotalUsedBytes);
  const sramPercent = Math.min(100, (sramTotalUsedBytes / board.sramBytes) * 100);

  // On PSRAM boards, sorted index + full LRU cache + 2048-slot ring buffer reside in PSRAM
  const psramUsedBytes =
    board.psramBytes > 0
      ? gravityIndexBytes + cacheSlots * 24 + ringSlots * 80
      : 0;
  const psramFreeBytes = Math.max(0, board.psramBytes - psramUsedBytes);
  const psramPercent =
    board.psramBytes > 0 ? Math.min(100, (psramUsedBytes / board.psramBytes) * 100) : 0;

  const flashGravityUsedBytes = binaryTotalBytes;
  const flashGravityPercent = Math.min(
    100,
    (flashGravityUsedBytes / board.gravityPartitionBytes) * 100
  );

  const usableGravityBudget =
    board.psramBytes > 0
      ? Math.min(board.gravityPartitionBytes, board.psramBytes - 512 * 1024)
      : board.gravityPartitionBytes;
  const maxDomainsCapacity = Math.max(
    0,
    Math.floor((usableGravityBudget - PHG1_HEADER_BYTES - bloomBytes) / 8)
  );

  // Standard Bloom filter false-positive probability: (1 - e^(-k*n/m))^k
  const mBits = Math.max(1, bloomBytes * 8);
  const k = 5;
  const fpRate =
    domainCount > 0 ? Math.pow(1 - Math.exp((-k * domainCount) / mBits), k) : 0;
  const estimatedBloomFpPercent = Number((fpRate * 100).toFixed(3));

  const warnings: string[] = [];
  let status: 'nominal' | 'warning' | 'overflow' = 'nominal';

  if (sramTotalUsedBytes > board.sramBytes - 48 * 1024) {
    status = 'overflow';
    warnings.push(
      `Internal SRAM critically low (${Math.round(sramFreeBytes / 1024)} KB free). Reduce Bloom size or ring buffer slots.`
    );
  } else if (sramPercent > 78) {
    status = 'warning';
    warnings.push(
      `Internal SRAM above 78% (${Math.round(sramFreeBytes / 1024)} KB free). Keep ≥96 KB free for TLS handshakes during HTTPS Gravity updates.`
    );
  }

  if (flashGravityUsedBytes > board.gravityPartitionBytes) {
    status = 'overflow';
    warnings.push(
      `PHG1 binary (${(flashGravityUsedBytes / 1024).toFixed(1)} KB) exceeds the ${(
        board.gravityPartitionBytes / 1024
      ).toFixed(0)} KB Flash gravity partition.`
    );
  } else if (flashGravityPercent > 85 && status !== 'overflow') {
    status = 'warning';
    warnings.push(
      `Flash gravity partition at ${flashGravityPercent.toFixed(1)}% capacity.`
    );
  }

  if (estimatedBloomFpPercent > 5 && status === 'nominal') {
    status = 'warning';
    warnings.push(
      `Bloom false-positive rate is ${estimatedBloomFpPercent}%; Flash binary search will run more frequently.`
    );
  }

  return {
    board,
    domainCount,
    antigravityCount,
    bloomBytes,
    gravityIndexBytes,
    binaryTotalBytes,
    sramBaseUsedBytes,
    sramBloomBytes,
    sramCacheBytes,
    sramRingBytes,
    sramTotalUsedBytes,
    sramFreeBytes,
    sramPercent: Number(sramPercent.toFixed(1)),
    psramUsedBytes,
    psramFreeBytes,
    psramPercent: Number(psramPercent.toFixed(1)),
    flashGravityUsedBytes,
    flashGravityPercent: Number(flashGravityPercent.toFixed(1)),
    maxDomainsCapacity,
    estimatedBloomFpPercent,
    status,
    warnings,
  };
}
