#include <Arduino.h>
#include <LittleFS.h>
#include <WebServer.h>
#include <esp_partition.h>
#include "esp32_hole_config.h"
#include "gravity_phg1.h"
#include "dns_server.h"

#ifdef ESP32_USE_ETHERNET
#include <ETH.h>
#else
#include <WiFi.h>
#endif

extern void handleSerialCommand(const char* line, GravityPhg1Engine& gravity, Esp32DnsServer& dns);

static GravityPhg1Engine g_gravity;
static Esp32DnsServer    g_dns(g_gravity);
static WebServer         g_http(HTTP_LISTEN_PORT);
static spi_flash_mmap_handle_t g_mmap_handle;

static void mountGravityPartition() {
  const esp_partition_t* part = esp_partition_find_first(
    ESP_PARTITION_TYPE_DATA, static_cast<esp_partition_subtype_t>(0x99), "gravity"
  );
  if (!part) {
    Serial.println("  [i] No PHG1 gravity partition found; running with custom rules only.");
    return;
  }
  const void* mapped_ptr = nullptr;
  if (esp_partition_mmap(part, 0, part->size, SPI_FLASH_MMAP_DATA, &mapped_ptr, &g_mmap_handle) == ESP_OK) {
    if (g_gravity.mountFromBuffer(static_cast<const uint8_t*>(mapped_ptr), part->size)) {
      Serial.printf("  [✓] Mounted PHG1 Gravity (%lu domains, %lu B Bloom)\n",
                    static_cast<unsigned long>(g_gravity.gravityCount()),
                    static_cast<unsigned long>(g_gravity.bloomBytes()));
    }
  }
}

static void dnsTask(void* /*param*/) {
  g_dns.begin(DNS_LISTEN_PORT);
  for (;;) {
    g_dns.pollOnce();
    vTaskDelay(1);
  }
}

static void registerFtlApiRoutes() {
  g_http.on("/api/stats/summary", HTTP_GET, []() {
    String json = "{";
    json += "\"gravity\":{\"domains_being_blocked\":" + String(g_gravity.gravityCount()) + "},";
    json += "\"blocking\":\"" + String(g_dns.isBlocking() ? "enabled" : "disabled") + "\",";
    json += "\"hardware\":{\"target\":\"" + String(ESP32_TARGET_PROFILE) + "\",";
    json += "\"free_heap\":" + String(ESP.getFreeHeap()) + ",\"free_psram\":" + String(ESP.getFreePsram()) + "}}";
    g_http.send(200, "application/json", json);
  });

  g_http.on("/api/dns/blocking", HTTP_POST, []() {
    bool enable = g_http.arg("plain").indexOf("true") >= 0;
    g_dns.setBlocking(enable, 0);
    g_http.send(200, "application/json", String("{\"blocking\":\"") + (enable ? "enabled" : "disabled") + "\"}");
  });

  g_http.begin();
}

void setup() {
  Serial.begin(115200);
  delay(200);
  Serial.println("\n=== ESP32-Hole DNS Sinkhole Booting ===");

  LittleFS.begin(true);
  mountGravityPartition();

#ifdef ESP32_USE_ETHERNET
  ETH.begin();
#else
  WiFi.mode(WIFI_STA);
  WiFi.setHostname(ESP32_HOLE_HOSTNAME);
  WiFi.begin(ESP32_HOLE_WIFI_SSID, ESP32_HOLE_WIFI_PASS);
  while (WiFi.status() != WL_CONNECTED) {
    delay(250);
    Serial.print(".");
  }
  Serial.printf("\n  [✓] Wi-Fi connected: %s\n", WiFi.localIP().toString().c_str());
#endif

  registerFtlApiRoutes();

  // Pin DNS Sinkhole loop to Core 1 for deterministic sub-ms UDP response
  xTaskCreatePinnedToCore(dnsTask, "esp32_hole_dns", 6144, nullptr, 5, nullptr, 1);
  Serial.println("  [✓] Ready. Type 'pihole status' on UART console.");
}

void loop() {
  g_http.handleClient();

  static char cmd_buf[160];
  static size_t cmd_len = 0;
  while (Serial.available()) {
    char c = static_cast<char>(Serial.read());
    if (c == '\n' || c == '\r') {
      cmd_buf[cmd_len] = '\0';
      handleSerialCommand(cmd_buf, g_gravity, g_dns);
      cmd_len = 0;
    } else if (cmd_len + 1 < sizeof(cmd_buf)) {
      cmd_buf[cmd_len++] = c;
    }
  }
  delay(2);
}
