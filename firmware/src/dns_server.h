#pragma once
#include <stdint.h>
#include <stddef.h>
#include "esp32_hole_config.h"
#include "gravity_phg1.h"

struct DnsHeader {
  uint16_t id;
  uint16_t flags;
  uint16_t qdcount;
  uint16_t ancount;
  uint16_t nscount;
  uint16_t arcount;
};

struct DnsCacheEntry {
  uint64_t domain_hash;
  uint16_t qtype;
  uint32_t ipv4_answer;
  uint32_t expires_at_ms;
  bool     valid;
};

struct QueryLogEntry {
  uint32_t    timestamp_sec;
  uint32_t    client_ipv4;
  uint16_t    qtype;
  QueryStatus status;
  uint16_t    latency_us;
  char        domain[64];
};

class Esp32DnsServer {
 public:
  explicit Esp32DnsServer(GravityPhg1Engine& gravity);

  bool begin(uint16_t port = DNS_LISTEN_PORT);
  void pollOnce();

  void setBlocking(bool enabled, uint32_t timer_seconds = 0);
  bool isBlocking() const;
  void setBlockingMode(BlockingMode mode);
  void flushCache();
  void flushLogs();

  // RFC 1035 wire parser & in-place sinkhole packet builder
  static bool parseQname(const uint8_t* pkt, size_t len, char* out_domain, size_t out_cap, uint16_t& out_qtype, size_t& out_end_offset);
  static size_t buildSinkholeReply(uint8_t* pkt, size_t query_end_offset, uint16_t qtype, BlockingMode mode);

 private:
  void handlePacket(uint8_t* buf, size_t len, uint32_t client_ip, uint16_t client_port);
  void recordQuery(const char* domain, uint32_t client_ip, uint16_t qtype, QueryStatus status, uint16_t latency_us);

  GravityPhg1Engine& gravity_;
  int                sock_fd_ = -1;
  bool               blocking_enabled_ = true;
  uint32_t           reenable_at_ms_ = 0;
  BlockingMode       blocking_mode_ = BlockingMode::NULL_IP;

  DnsCacheEntry cache_[DNS_CACHE_SLOTS]{};
  QueryLogEntry ring_log_[QUERY_RING_SLOTS]{};
  uint32_t      ring_head_ = 0;
};
