# ESP32-Hole C++17 PlatformIO Firmware

![ESP32-Hole Dual-Core Architecture](../docs/images/esp32-dualcore-architecture.svg)

This directory contains the standalone, flashable **ESP32-Hole** C++17 firmware (Arduino + ESP-IDF dual-core FreeRTOS + lwIP). It runs a deterministic UDP port 53 RFC 1035 DNS sinkhole, Pi-hole FTL v6 HTTP REST API, and UART 115200 baud `pihole` CLI REPL without SQLite.

---

## Directory Structure

| File | Responsibility |
| :--- | :--- |
| `platformio.ini` | Multi-board build environments (`esp32-s3-psram-16mb`, `esp32-wroom-4mb`, `wt32-eth01`) |
| `partitions_16mb.csv` | 16 MB Flash map with dual OTA app slots and an **8 MB** `gravity` data partition (`0x420000`) |
| `partitions_4mb.csv` | 4 MB Flash map with a **1.5 MB** zero-copy `mmap` `gravity` data partition (`0x210000`) |
| `src/esp32_hole_config.h` | Board defaults, Wi-Fi/ETH settings, upstream DNS, blocking mode, and capacity limits |
| `src/gravity_phg1.h` | PHG1 header parser, FNV-1a 64-bit, `fmix64` Bloom probe, sorted `uint64_t` binary search, suffix walker, and 16-bit group bitmask evaluator |
| `src/dns_server.h` / `.cpp` | lwIP UDP `:53` task, RFC 1035 `parseQname`, in-place `buildSinkholeReply` (`NULL` / `NXDOMAIN` / `NODATA`), 1024-slot LRU cache, and query ring buffer |
| `src/cli_repl.cpp` | UART0 115200 baud interactive `pihole` CLI (`status`, `enable`, `disable`, `allow`, `deny`, `-q`, `-v`, `-d`) |
| `src/main.cpp` | Dual-core FreeRTOS orchestrator (`Core 0` DNS task, `Core 1` HTTP FTL v6 API + UART CLI), `esp_partition_mmap`, Wi-Fi/LAN8720 init |

---

## Quick Build & Flash

```bash
# 1. Build & flash firmware (pick your board environment)
pio run -e esp32-s3-psram-16mb -t upload
# pio run -e esp32-wroom-4mb -t upload
# pio run -e wt32-eth01 -t upload

# 2. Flash compiled gravity.phg1.bin from the Web Workbench
# For 16 MB ESP32-S3:
esptool.py write_flash 0x420000 gravity.phg1.bin

# For 4 MB ESP32-WROOM-32 / WT32-ETH01:
esptool.py write_flash 0x210000 gravity.phg1.bin

# 3. Open the UART pihole CLI console (115200 baud)
pio device monitor -b 115200
```

You can also browse every firmware file and download a pre-populated `esp32_hole_config.h` directly from the **ESP32 Firmware** view in the Web Workbench:

![ESP32 Firmware Studio in the Web Workbench](../docs/images/firmware-studio.png)

---

## Related Documentation

- [Complete ESP32 Port Guide (`../docs/ESP32_PORT.md`)](../docs/ESP32_PORT.md)
- [PHG1 Binary Format Specification (`../docs/PHG1_FORMAT.md`)](../docs/PHG1_FORMAT.md)
