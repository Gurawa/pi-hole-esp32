# PHG1 Binary Gravity Specification

**PHG1** (*Pi-Hole Gravity v1*) is a compact, read-only, little-endian binary format designed to replace Pi-hole's Linux SQLite `gravity.db` (schema v21) on memory-constrained ESP32 microcontrollers.

Both the Node.js Gravity Compiler ([`src/engine/phg1.ts`](../src/engine/phg1.ts)) and the ESP32 C++17 firmware ([`firmware/src/gravity_phg1.h`](../firmware/src/gravity_phg1.h)) share **bit-identical** FNV-1a 64-bit hashing, Murmur3 `fmix64` Bloom probes, suffix-walk normalization, and IEEE CRC32 validation.

![PHG1 Binary Memory Layout and 6-Stage DNS Lookup Pipeline](images/phg1-memory-layout.svg)

---

## Design Goals

1. **Zero Heap Fragmentation**: No `malloc()` or SQLite B-tree page allocations during DNS lookup. On ESP32-S3 the sorted hash table is copied once into OPI PSRAM; on 4 MB ESP32-WROOM / WT32-ETH01 boards it is memory-mapped directly from SPI Flash via `esp_partition_mmap()`.
2. **8 Bytes per Blocked Domain**: Every normalized domain is hashed to a 64-bit FNV-1a digest (`uint64_t`) and sorted ascending. A 100,000-domain blocklist occupies just **800 KB** (vs. 12–18 MB in SQLite).
3. **Sub-100 µs Lookup with Zero False Negatives**: An internal SRAM Bloom filter (`k=5`) rejects ~95–99% of clean domains in **~18 µs** without touching Flash or PSRAM. Candidate hits are verified deterministically via `O(log N)` binary search against the sorted hash table.
4. **Full Adblock-Plus (`||domain^` & `@@||allow^`) Semantics**: Parsed blocklists populate the `gravity` table while ABP exception rules and allowlists populate the `antigravity` table, evaluated via domain suffix walking.

---

## Binary File Layout (Little-Endian)

### 1. Header (`Phg1Header` — 64 Bytes)

| Offset | Size (Bytes) | Type | Field | Description |
| :---: | :---: | :--- | :--- | :--- |
| `0x00` | 4 | `char[4]` | `magic` | ASCII `"PHG1"` (`0x50 0x48 0x47 0x31`) |
| `0x04` | 2 | `uint16_t` | `version` | Format version (`1`) |
| `0x06` | 2 | `uint16_t` | `flags` | Bit `0`: Bloom present (`0x01`), Bit `1`: Antigravity present (`0x02`) |
| `0x08` | 4 | `uint32_t` | `build_timestamp` | UNIX epoch seconds of compilation |
| `0x0C` | 4 | `uint32_t` | `bloom_bytes` | Byte length of Bloom bitset (e.g., `32768` or `131072`) |
| `0x10` | 4 | `uint32_t` | `bloom_k` | Number of Bloom probe hashes (default `5`) |
| `0x14` | 4 | `uint32_t` | `gravity_count` | Number of sorted `uint64_t` hashes in the Gravity table (`N`) |
| `0x18` | 4 | `uint32_t` | `antigravity_count` | Number of sorted `uint64_t` hashes in the Antigravity table (`M`) |
| `0x1C` | 4 | `uint32_t` | `payload_crc32` | Standard IEEE 802.3 CRC32 over bytes `0x40..EOF` |
| `0x20` | 32 | `uint8_t[32]` | `reserved` | Zero-filled reserved metadata |

### 2. Payload Sections (Starting at Offset `0x40`)

1. **Bloom Filter Bitset** (`bloom_bytes` bytes): Copied into Internal SRAM on boot for single-cycle bit testing.
2. **Antigravity Table** (`8 * antigravity_count` bytes): Ascending sorted `uint64_t` FNV-1a hashes of allowlisted domains (`@@||domain^` and allowlist URLs).
3. **Gravity Table** (`8 * gravity_count` bytes): Ascending sorted `uint64_t` FNV-1a hashes of blocked domains.

---

## Hashing & Bloom Filter Mathematics

### Domain Normalization & FNV-1a 64-Bit

Before hashing, domains are lowercased and any trailing DNS root dot (`.`) is stripped:

```cpp
constexpr uint64_t FNV1A_64_OFFSET = 14695981039346656037ULL;
constexpr uint64_t FNV1A_64_PRIME  = 1099511628211ULL;

inline uint64_t fnv1a64(const char* domain, size_t len) {
  while (len > 0 && domain[len - 1] == '.') len--;
  uint64_t h = FNV1A_64_OFFSET;
  for (size_t i = 0; i < len; ++i) {
    uint8_t c = static_cast<uint8_t>(domain[i]);
    if (c >= 'A' && c <= 'Z') c += 32;
    h ^= c;
    h *= FNV1A_64_PRIME;
  }
  return h;
}
```

### Bloom Probe Derivation (`k = 5`)

For each probe index `i` in `0..k-1`, the bit offset inside `bloom_bits = bloom_bytes * 8` is derived using MurmurHash3's `fmix64` avalanche mixer:

```cpp
uint64_t mixed = fmix64(hash ^ (static_cast<uint64_t>(i + 1) * 0x9e3779b97f4a7c15ULL));
uint32_t bit = static_cast<uint32_t>(mixed % bloom_bits);
```

### Theoretical False-Positive Rate

With `m = bloom_bytes * 8` bits, `k = 5` probes, and `n = gravity_count` domains:

$$p_{\text{fp}} \approx \left(1 - e^{-k n / m}\right)^k$$

Because every Bloom hit is verified via exact binary search in the sorted `uint64_t` table, Bloom false positives **never** cause false DNS blocks—they only trigger an extra ~18 µs binary search before permitting the query.

---

## 6-Stage DNS Evaluation Pipeline

Every incoming RFC 1035 UDP packet is evaluated in strict Pi-hole FTL v6 precedence order:

1. **RFC 1035 Parse & Client Group Mask**: Extract QNAME, QTYPE, and look up the client's 16-bit group mask (default `0x0001`).
2. **Local DNS & CNAME Records**: Resolve static LAN hosts (e.g., `pi.hole`, `homeassistant.lan`) and local CNAME chains immediately (~19 µs).
3. **Custom Group Rules**: Evaluate in order: Exact Allow -> Suffix Wildcard Allow -> Exact Deny -> Suffix Wildcard Deny, filtering by `(client_mask & rule_mask) != 0`.
4. **Internal SRAM Bloom Filter**: Walk domain suffixes from full QNAME down to registrable root (e.g., `googleads.g.doubleclick.net` -> `g.doubleclick.net` -> `doubleclick.net`). If no suffix hits the Bloom filter, immediately jump to Stage 6.
5. **PHG1 Antigravity & Gravity Binary Search**: Verify suffix hashes against Antigravity first (permit if matched), then Gravity (sinkhole with `0.0.0.0` / `::` / `NXDOMAIN` / `NODATA` if matched).
6. **1024-Slot LRU Cache & Upstream Forward**: Serve cached TTL replies or forward to configured upstream resolvers (`1.1.1.1`, `9.9.9.9`).

### Live Execution Trace Example

Here is a real trace captured in the ESP32-Hole Simulator showing `googleads.g.doubleclick.net` hashed to `0x9cf9c3234a0dbe33`, hitting all 5 SRAM Bloom offsets, and confirmed in 9 binary-search hops in **56 µs**:

![Live ESP32 RFC 1035 DNS Lookup Pipeline Trace](images/query-log-simulator.png)

### Compiling & Auditing PHG1 Binaries

The Workbench streams remote hosts and ABP lists in parallel, deduplicates hashes, computes CRC32, and exposes a `pihole -q` audit tool:

![Adlists and PHG1 Gravity Compilation Output](images/adlists-gravity-phg1.png)
