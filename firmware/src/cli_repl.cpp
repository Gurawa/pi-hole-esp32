#include <Arduino.h>
#include <string.h>
#include "gravity_phg1.h"
#include "dns_server.h"

// UART 115200 baud `pihole` CLI REPL porting core commands from `/pihole`
void handleSerialCommand(const char* line, GravityPhg1Engine& gravity, Esp32DnsServer& dns) {
  if (!line || !line[0]) return;

  if (strncmp(line, "pihole status", 13) == 0) {
    Serial.printf("  [✓] ESP32-Hole DNS listening on UDP port %d\n", DNS_LISTEN_PORT);
    Serial.printf("  [%s] Pi-hole blocking is %s\n",
                  dns.isBlocking() ? "✓" : "✗",
                  dns.isBlocking() ? "enabled" : "disabled");
    Serial.printf("  [i] PHG1 Gravity domains: %lu | Free Heap: %lu B\n",
                  static_cast<unsigned long>(gravity.gravityCount()),
                  static_cast<unsigned long>(ESP.getFreeHeap()));
  } else if (strncmp(line, "pihole enable", 13) == 0) {
    dns.setBlocking(true, 0);
    Serial.println("  [✓] Pi-hole enabled forever");
  } else if (strncmp(line, "pihole disable", 14) == 0) {
    uint32_t secs = 0;
    const char* arg = line + 14;
    while (*arg == ' ') arg++;
    if (*arg) {
      int val = atoi(arg);
      if (strchr(arg, 'm')) secs = static_cast<uint32_t>(val) * 60;
      else secs = static_cast<uint32_t>(val);
    }
    dns.setBlocking(false, secs);
    if (secs > 0) Serial.printf("  [✓] Pi-hole disabled for %lus\n", static_cast<unsigned long>(secs));
    else Serial.println("  [✓] Pi-hole disabled forever");
  } else if (strncmp(line, "pihole allow ", 13) == 0) {
    gravity.addCustomRule(line + 13, RuleType::EXACT_ALLOW, 0x0001);
    Serial.printf("  [✓] Added exact allow domain: %s\n", line + 13);
  } else if (strncmp(line, "pihole deny ", 12) == 0) {
    gravity.addCustomRule(line + 12, RuleType::EXACT_DENY, 0x0001);
    Serial.printf("  [✓] Added exact deny domain: %s\n", line + 12);
  } else if (strncmp(line, "pihole --wild ", 14) == 0) {
    gravity.addCustomRule(line + 14, RuleType::WILDCARD_DENY, 0x0001);
    Serial.printf("  [✓] Added wildcard suffix deny rule: %s\n", line + 14);
  } else if (strncmp(line, "pihole -q ", 10) == 0) {
    const char* dom = line + 10;
    QueryStatus st = gravity.evaluateDomain(dom, 0x0001);
    Serial.printf("  [i] Query '%s' -> FNV1a64=0x%016llx -> status=%u\n",
                  dom, static_cast<unsigned long long>(fnv1a64(dom, strlen(dom))),
                  static_cast<unsigned>(st));
  } else if (strncmp(line, "pihole reloaddns", 16) == 0) {
    dns.flushCache();
    Serial.println("  [✓] Flushed ESP32 DNS LRU cache");
  } else if (strncmp(line, "pihole -f", 9) == 0) {
    dns.flushLogs();
    Serial.println("  [✓] Flushed query log ring buffer");
  } else if (strncmp(line, "pihole -v", 9) == 0) {
    Serial.printf("  ESP32-Hole Core %s (%s)\n", ESP32_HOLE_VERSION, ESP32_TARGET_PROFILE);
  } else {
    Serial.println("Usage: pihole [status|enable|disable [Ns|Nm]|allow|deny|--wild|-q|reloaddns|-f|-v]");
  }
}
