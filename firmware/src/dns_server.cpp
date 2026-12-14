#include "dns_server.h"
#include <string.h>

#ifdef ESP_PLATFORM
#include <Arduino.h>
#include <lwip/sockets.h>
#include <lwip/inet.h>
#endif

Esp32DnsServer::Esp32DnsServer(GravityPhg1Engine& gravity) : gravity_(gravity) {}

bool Esp32DnsServer::begin(uint16_t port) {
#ifdef ESP_PLATFORM
  sock_fd_ = lwip_socket(AF_INET, SOCK_DGRAM, IPPROTO_UDP);
  if (sock_fd_ < 0) return false;

  int opt = 1;
  lwip_setsockopt(sock_fd_, SOL_SOCKET, SO_REUSEADDR, &opt, sizeof(opt));

  struct sockaddr_in addr{};
  addr.sin_family = AF_INET;
  addr.sin_port = htons(port);
  addr.sin_addr.s_addr = htonl(INADDR_ANY);

  if (lwip_bind(sock_fd_, reinterpret_cast<struct sockaddr*>(&addr), sizeof(addr)) < 0) {
    lwip_close(sock_fd_);
    sock_fd_ = -1;
    return false;
  }

  int flags = lwip_fcntl(sock_fd_, F_GETFL, 0);
  lwip_fcntl(sock_fd_, F_SETFL, flags | O_NONBLOCK);
  return true;
#else
  (void)port;
  return true;
#endif
}

bool Esp32DnsServer::parseQname(
  const uint8_t* pkt,
  size_t len,
  char* out_domain,
  size_t out_cap,
  uint16_t& out_qtype,
  size_t& out_end_offset
) {
  if (!pkt || len < 17 || out_cap < 4) return false;
  size_t pos = 12; // Skip 12-byte RFC 1035 DNS header
  size_t out_pos = 0;

  while (pos < len) {
    uint8_t label_len = pkt[pos++];
    if (label_len == 0) break;
    if ((label_len & 0xC0) != 0) return false; // Compression disallowed in QNAME
    if (pos + label_len > len) return false;
    if (out_pos > 0) {
      if (out_pos + 1 >= out_cap) return false;
      out_domain[out_pos++] = '.';
    }
    if (out_pos + label_len >= out_cap) return false;
    for (uint8_t i = 0; i < label_len; ++i) {
      out_domain[out_pos++] = static_cast<char>(tolower(pkt[pos++]));
    }
  }
  out_domain[out_pos] = '\0';
  if (pos + 4 > len) return false;
  out_qtype = static_cast<uint16_t>((pkt[pos] << 8) | pkt[pos + 1]);
  out_end_offset = pos + 4; // QTYPE (2) + QCLASS (2)
  return out_pos > 0;
}

size_t Esp32DnsServer::buildSinkholeReply(
  uint8_t* pkt,
  size_t query_end_offset,
  uint16_t qtype,
  BlockingMode mode
) {
  // Set QR=1 (response), RD preserved, RA=1
  pkt[2] = static_cast<uint8_t>((pkt[2] & 0x01) | 0x81);
  if (mode == BlockingMode::NXDOMAIN) {
    pkt[3] = 0x83; // RA=1, RCODE=3 (NXDOMAIN)
    pkt[6] = 0; pkt[7] = 0; // ANCOUNT=0
    return query_end_offset;
  }
  if (mode == BlockingMode::NODATA || (qtype != 1 && qtype != 28)) {
    pkt[3] = 0x80; // RA=1, RCODE=0 (NOERROR, empty answer)
    pkt[6] = 0; pkt[7] = 0;
    return query_end_offset;
  }

  // NULL_IP: reply 0.0.0.0 for A (1) or :: for AAAA (28) with TTL=2s
  pkt[3] = 0x80;
  pkt[6] = 0; pkt[7] = 1; // ANCOUNT=1
  size_t pos = query_end_offset;
  pkt[pos++] = 0xC0; pkt[pos++] = 0x0C; // Pointer to QNAME at offset 12
  pkt[pos++] = static_cast<uint8_t>(qtype >> 8);
  pkt[pos++] = static_cast<uint8_t>(qtype & 0xFF);
  pkt[pos++] = 0x00; pkt[pos++] = 0x01; // CLASS IN
  pkt[pos++] = 0x00; pkt[pos++] = 0x00; pkt[pos++] = 0x00; pkt[pos++] = 0x02; // TTL = 2s

  if (qtype == 1) {
    pkt[pos++] = 0x00; pkt[pos++] = 0x04; // RDLENGTH = 4
    pkt[pos++] = 0; pkt[pos++] = 0; pkt[pos++] = 0; pkt[pos++] = 0;
  } else {
    pkt[pos++] = 0x00; pkt[pos++] = 0x10; // RDLENGTH = 16
    memset(pkt + pos, 0, 16);
    pos += 16;
  }
  return pos;
}

void Esp32DnsServer::setBlocking(bool enabled, uint32_t timer_seconds) {
  blocking_enabled_ = enabled;
#ifdef ESP_PLATFORM
  reenable_at_ms_ = (!enabled && timer_seconds > 0) ? (millis() + timer_seconds * 1000UL) : 0;
#else
  (void)timer_seconds;
  reenable_at_ms_ = 0;
#endif
}

bool Esp32DnsServer::isBlocking() const { return blocking_enabled_; }
void Esp32DnsServer::setBlockingMode(BlockingMode mode) { blocking_mode_ = mode; }
void Esp32DnsServer::flushCache() { memset(cache_, 0, sizeof(cache_)); }
void Esp32DnsServer::flushLogs() { memset(ring_log_, 0, sizeof(ring_log_)); ring_head_ = 0; }

void Esp32DnsServer::pollOnce() {
#ifdef ESP_PLATFORM
  if (!blocking_enabled_ && reenable_at_ms_ > 0 && static_cast<int32_t>(millis() - reenable_at_ms_) >= 0) {
    blocking_enabled_ = true;
    reenable_at_ms_ = 0;
  }
  if (sock_fd_ < 0) return;

  uint8_t buf[512];
  struct sockaddr_in client_addr{};
  socklen_t addr_len = sizeof(client_addr);
  int n = lwip_recvfrom(sock_fd_, buf, sizeof(buf) - 32, 0,
                        reinterpret_cast<struct sockaddr*>(&client_addr), &addr_len);
  if (n > 0) {
    handlePacket(buf, static_cast<size_t>(n), client_addr.sin_addr.s_addr, ntohs(client_addr.sin_port));
  }
#endif
}

void Esp32DnsServer::handlePacket(uint8_t* buf, size_t len, uint32_t client_ip, uint16_t client_port) {
  char domain[256];
  uint16_t qtype = 0;
  size_t qend = 0;
  if (!parseQname(buf, len, domain, sizeof(domain), qtype, qend)) return;

#ifdef ESP_PLATFORM
  const uint32_t t0 = micros();
  QueryStatus status = blocking_enabled_
    ? gravity_.evaluateDomain(domain, 0x0001)
    : QueryStatus::BLOCKING_DISABLED;

  if (status == QueryStatus::BLOCKED_GRAVITY ||
      status == QueryStatus::BLOCKED_EXACT ||
      status == QueryStatus::BLOCKED_WILDCARD) {
    const size_t reply_len = buildSinkholeReply(buf, qend, qtype, blocking_mode_);
    struct sockaddr_in dst{};
    dst.sin_family = AF_INET;
    dst.sin_port = htons(client_port);
    dst.sin_addr.s_addr = client_ip;
    lwip_sendto(sock_fd_, buf, reply_len, 0, reinterpret_cast<struct sockaddr*>(&dst), sizeof(dst));
  }
  const uint16_t elapsed = static_cast<uint16_t>(micros() - t0);
  recordQuery(domain, client_ip, qtype, status, elapsed);
#else
  (void)client_ip; (void)client_port;
#endif
}

void Esp32DnsServer::recordQuery(const char* domain, uint32_t client_ip, uint16_t qtype, QueryStatus status, uint16_t latency_us) {
  QueryLogEntry& slot = ring_log_[ring_head_ % QUERY_RING_SLOTS];
  slot.client_ipv4 = client_ip;
  slot.qtype = qtype;
  slot.status = status;
  slot.latency_us = latency_us;
  strncpy(slot.domain, domain, sizeof(slot.domain) - 1);
  slot.domain[sizeof(slot.domain) - 1] = '\0';
  ring_head_++;
}
