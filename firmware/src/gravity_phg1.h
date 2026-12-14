#pragma once
#include <stdint.h>
#include <stddef.h>
#include <string.h>
#include <ctype.h>
#include "esp32_hole_config.h"

#ifdef ESP_PLATFORM
#include <esp_partition.h>
#include <esp_heap_caps.h>
#endif

// ============================================================================
// PHG1 Binary Gravity Format Specification (Little-Endian)
// Replaces SQLite gravity.db (schema v21) for zero-fragmentation MCU lookup
//
// Offset  Size   Field
// 0x00    4      Magic bytes: "PHG1"
// 0x04    2      Format version (1)
// 0x06    2      Flags (bit0=has_bloom, bit1=has_antigravity)
// 0x08    4      Build UNIX timestamp (uint32)
// 0x0C    4      Bloom filter length in bytes
// 0x10    4      Bloom k hash functions (default 5)
// 0x14    4      Gravity sorted uint64 hash count (N)
// 0x18    4      Antigravity sorted uint64 hash count (M)
// 0x1C    4      CRC32 of payload (bloom + antigravity + gravity)
// 0x20    32     Reserved / metadata (zero-filled)
// 0x40    B      Bloom bitset bytes (loaded into internal SRAM)
// 0x40+B  M*8    Sorted uint64_t antigravity hashes (allowlists)
// ...     N*8    Sorted uint64_t gravity hashes (blocklists)
// ============================================================================

struct __attribute__((packed)) Phg1Header {
  char     magic[4];
  uint16_t version;
  uint16_t flags;
  uint32_t build_timestamp;
  uint32_t bloom_bytes;
  uint32_t bloom_k;
  uint32_t gravity_count;
  uint32_t antigravity_count;
  uint32_t payload_crc32;
  uint8_t  reserved[32];
};

static_assert(sizeof(Phg1Header) == 64, "PHG1 header must be exactly 64 bytes");

struct CustomRule {
  uint64_t hash;
  uint16_t group_mask; // Bitmask: bit 0 = Default group, 0xFFFF = all groups
  RuleType type;
  bool     enabled;
};

struct ClientBinding {
  uint32_t ipv4;       // Network-order IPv4
  uint16_t group_mask; // Active groups for this client (default bit 0 = 0x0001)
};

// FNV-1a 64-bit hash (identical bit-for-bit to Node.js PHG1 Binary Compiler)
inline uint64_t fnv1a64(const char* str, size_t len) {
  uint64_t h = 14695981039346656037ULL;
  for (size_t i = 0; i < len; ++i) {
    uint8_t c = static_cast<uint8_t>(tolower(static_cast<unsigned char>(str[i])));
    h ^= c;
    h *= 1099511628211ULL;
  }
  return h;
}

// Secondary avalanche mix (Murmur3 fmix64) for Kirsch-Mitzenmacher Bloom probes
inline uint64_t fmix64(uint64_t k) {
  k ^= k >> 33;
  k *= 0xff51afd7ed558ccdULL;
  k ^= k >> 33;
  k *= 0xc4ceb9fe1a85ec53ULL;
  k ^= k >> 33;
  return k;
}

class GravityPhg1Engine {
 public:
  bool mountFromBuffer(const uint8_t* blob, size_t total_len) {
    if (!blob || total_len < sizeof(Phg1Header)) return false;
    memcpy(&header_, blob, sizeof(Phg1Header));
    if (memcmp(header_.magic, "PHG1", 4) != 0 || header_.version != 1) return false;

    const size_t expected = sizeof(Phg1Header)
      + static_cast<size_t>(header_.bloom_bytes)
      + static_cast<size_t>(header_.antigravity_count) * sizeof(uint64_t)
      + static_cast<size_t>(header_.gravity_count) * sizeof(uint64_t);
    if (total_len < expected) return false;

    const uint8_t* payload = blob + sizeof(Phg1Header);
    bloom_sram_ = payload;
    antigravity_ = reinterpret_cast<const uint64_t*>(payload + header_.bloom_bytes);
    gravity_ = antigravity_ + header_.antigravity_count;
    mounted_ = true;
    return true;
  }

  // O(1) SRAM Bloom membership test (zero false negatives)
  bool bloomMaybeContains(uint64_t hash) const {
    if (!mounted_ || header_.bloom_bytes == 0) return true;
    const uint64_t total_bits = static_cast<uint64_t>(header_.bloom_bytes) * 8ULL;
    const uint64_t h1 = hash;
    const uint64_t h2 = fmix64(hash);
    for (uint32_t i = 0; i < header_.bloom_k; ++i) {
      const uint64_t bit_idx = (h1 + static_cast<uint64_t>(i) * h2) % total_bits;
      if ((bloom_sram_[bit_idx >> 3] & (1U << (bit_idx & 7))) == 0) {
        return false;
      }
    }
    return true;
  }

  // O(log N) binary search over sorted 64-bit hash table
  static bool binarySearch64(const uint64_t* arr, uint32_t count, uint64_t target) {
    if (!arr || count == 0) return false;
    uint32_t lo = 0;
    uint32_t hi = count;
    while (lo < hi) {
      uint32_t mid = lo + ((hi - lo) >> 1);
      uint64_t v = arr[mid];
      if (v == target) return true;
      if (v < target) lo = mid + 1;
      else hi = mid;
    }
    return false;
  }

  // Full Pi-hole priority evaluation with suffix walking & 16-bit group bitmasks:
  // 1. Exact Allow -> 2. Wildcard/Suffix Allow -> 3. Exact Deny ->
  // 4. Wildcard/Suffix Deny -> 5. Antigravity -> 6. Bloom + Gravity Suffix Walk
  QueryStatus evaluateDomain(const char* domain, uint16_t client_group_mask) const {
    if (!domain || !domain[0]) return QueryStatus::FORWARDED;
    const size_t full_len = strlen(domain);
    const uint64_t full_hash = fnv1a64(domain, full_len);

    // 1. Custom Exact Allow
    if (matchCustomRule(full_hash, RuleType::EXACT_ALLOW, client_group_mask)) {
      return QueryStatus::ALLOWED_EXACT;
    }

    // 2. Custom Wildcard/Suffix Allow (walk parent labels without heap allocation)
    for (const char* p = domain; p != nullptr; p = nextParentLabel(p)) {
      const uint64_t h = fnv1a64(p, strlen(p));
      if (matchCustomRule(h, RuleType::WILDCARD_ALLOW, client_group_mask)) {
        return QueryStatus::ALLOWED_WILDCARD;
      }
    }

    // 3. Custom Exact Deny
    if (matchCustomRule(full_hash, RuleType::EXACT_DENY, client_group_mask)) {
      return QueryStatus::BLOCKED_EXACT;
    }

    // 4. Custom Wildcard/Suffix Deny
    for (const char* p = domain; p != nullptr; p = nextParentLabel(p)) {
      const uint64_t h = fnv1a64(p, strlen(p));
      if (matchCustomRule(h, RuleType::WILDCARD_DENY, client_group_mask)) {
        return QueryStatus::BLOCKED_WILDCARD;
      }
    }

    // 5. Antigravity (allowlist adlists) & 6. Bloom + Gravity Binary Search
    if (mounted_) {
      for (const char* p = domain; p != nullptr; p = nextParentLabel(p)) {
        const uint64_t h = fnv1a64(p, strlen(p));
        if (binarySearch64(antigravity_, header_.antigravity_count, h)) {
          return QueryStatus::ALLOWED_ANTIGRAV;
        }
      }
      for (const char* p = domain; p != nullptr; p = nextParentLabel(p)) {
        const uint64_t h = fnv1a64(p, strlen(p));
        if (bloomMaybeContains(h) && binarySearch64(gravity_, header_.gravity_count, h)) {
          return QueryStatus::BLOCKED_GRAVITY;
        }
      }
    }

    return QueryStatus::FORWARDED;
  }

  bool addCustomRule(const char* domain, RuleType type, uint16_t group_mask = 0x0001) {
    if (rule_count_ >= MAX_CUSTOM_RULES) return false;
    rules_[rule_count_++] = { fnv1a64(domain, strlen(domain)), group_mask, type, true };
    return true;
  }

  uint32_t gravityCount() const { return mounted_ ? header_.gravity_count : 0; }
  uint32_t antigravityCount() const { return mounted_ ? header_.antigravity_count : 0; }
  uint32_t bloomBytes() const { return mounted_ ? header_.bloom_bytes : 0; }

 private:
  static const char* nextParentLabel(const char* current) {
    const char* dot = strchr(current, '.');
    if (!dot || *(dot + 1) == '\0') return nullptr;
    // Do not walk down to bare TLD (must contain at least one remaining dot)
    if (!strchr(dot + 1, '.')) return nullptr;
    return dot + 1;
  }

  bool matchCustomRule(uint64_t hash, RuleType type, uint16_t client_mask) const {
    for (size_t i = 0; i < rule_count_; ++i) {
      if (rules_[i].enabled &&
          rules_[i].type == type &&
          rules_[i].hash == hash &&
          (rules_[i].group_mask & client_mask) != 0) {
        return true;
      }
    }
    return false;
  }

  Phg1Header      header_{};
  const uint8_t*  bloom_sram_  = nullptr;
  const uint64_t* antigravity_ = nullptr;
  const uint64_t* gravity_     = nullptr;
  bool            mounted_     = false;

  CustomRule rules_[MAX_CUSTOM_RULES]{};
  size_t     rule_count_ = 0;
};
