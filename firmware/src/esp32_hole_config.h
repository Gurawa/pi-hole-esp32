#pragma once
#include <stdint.h>

// ============================================================================
// ESP32-Hole Compile-Time & Default Runtime Configuration
// Generated for Pi-hole Core -> ESP32 Port (Gravity PHG1 Binary Format)
// ============================================================================

#ifndef ESP32_HOLE_WIFI_SSID
#define ESP32_HOLE_WIFI_SSID "YOUR_WIFI_SSID"
#endif

#ifndef ESP32_HOLE_WIFI_PASS
#define ESP32_HOLE_WIFI_PASS "YOUR_WIFI_PASSWORD"
#endif

#ifndef ESP32_HOLE_HOSTNAME
#define ESP32_HOLE_HOSTNAME "pi.hole"
#endif

// Primary and secondary upstream DNS resolvers
#ifndef ESP32_HOLE_UPSTREAM_1
#define ESP32_HOLE_UPSTREAM_1 "1.1.1.1"
#endif

#ifndef ESP32_HOLE_UPSTREAM_2
#define ESP32_HOLE_UPSTREAM_2 "9.9.9.9"
#endif

#define DNS_LISTEN_PORT       53
#define HTTP_LISTEN_PORT      80
#define MAX_CUSTOM_RULES      256
#define MAX_CLIENT_BINDINGS   64
#define MAX_LOCAL_DNS_RECORDS 64
#define MAX_GROUPS            16

// Blocking reply mode matching Pi-hole FTL dns.blocking.mode
enum class BlockingMode : uint8_t {
  NULL_IP  = 0,  // Reply with 0.0.0.0 (A) / :: (AAAA)
  NXDOMAIN = 1,  // Reply with RCODE=3 NXDOMAIN
  NODATA   = 2   // Reply with RCODE=0 NOERROR, 0 answers
};

// Pi-hole domainlist types from gravity.db.sql
enum class RuleType : uint8_t {
  EXACT_ALLOW    = 0,
  EXACT_DENY     = 1,
  WILDCARD_ALLOW = 2, // Suffix walk match (replaces unbounded regex allow)
  WILDCARD_DENY  = 3  // Suffix walk match (replaces unbounded regex deny)
};

// Pi-hole query decision status codes
enum class QueryStatus : uint8_t {
  UNKNOWN           = 0,
  BLOCKED_GRAVITY   = 1,
  FORWARDED         = 2,
  CACHED            = 3,
  BLOCKED_WILDCARD  = 4,
  BLOCKED_EXACT     = 5,
  ALLOWED_EXACT     = 6,
  ALLOWED_WILDCARD  = 7,
  ALLOWED_ANTIGRAV  = 8,
  LOCAL_DNS         = 9,
  BLOCKING_DISABLED = 10
};
