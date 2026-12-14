<!-- markdownlint-configure-file { "MD004": { "style": "consistent" } } -->

# ESP32-Hole

**Pi-hole Core ported to ESP32 microcontrollers — zero-SQLite PHG1 DNS sinkhole, PlatformIO C++17 firmware, and Web Workbench**

![ESP32-S3-DevKitC-1 development board (image: Espressif Systems)](docs/images/esp32-s3-devkitc-1.png)

This repository ([`Gurawa/pi-hole-esp32`](https://github.com/Gurawa/pi-hole-esp32), `master` branch) ports Pi-hole's DNS sinkhole architecture to **ESP32 microcontrollers** (`ESP32-S3`, `ESP32-WROOM-32`, and `WT32-ETH01`). Instead of Linux `dnsmasq` and SQLite `gravity.db`, it uses a zero-allocation **PHG1 binary format** (internal SRAM Bloom filter + sorted 64-bit FNV-1a hash table) paired with dual-core FreeRTOS C++17 firmware and a bit-identical **Web Workbench & Digital Twin**.

### Documentation

- **[ESP32 Port & Flashing Guide (`docs/ESP32_PORT.md`)](docs/ESP32_PORT.md)** — Dual-core FreeRTOS architecture, supported board matrix, PlatformIO build & `esptool.py` partition flashing, and UART CLI reference
- **[PHG1 Binary Gravity Specification (`docs/PHG1_FORMAT.md`)](docs/PHG1_FORMAT.md)** — 64-byte binary header, FNV-1a + `fmix64` Bloom math, and 6-stage DNS precedence pipeline
- **[PlatformIO C++17 Firmware (`firmware/README.md`)](firmware/README.md)** — Firmware source module map, partition tables, and build environments

---

## Visual Tour

### Admin Dashboard & MCU Runtime Telemetry

Pi-hole main-branch visual design paired with live ESP32 SRAM, PSRAM/Flash partition, and LRU cache telemetry:

![ESP32-Hole Admin Dashboard (Light Mode)](docs/images/dashboard-light.png)

### Live RFC 1035 DNS Packet Simulator & PHG1 Lookup Trace

Trace every lookup stage—from RFC 1035 QNAME parsing and 16-bit group bitmask checks to SRAM Bloom bit offsets and sorted `uint64_t` binary search hops:

![ESP32-Hole Query Log and RFC 1035 Lookup Pipeline Trace](docs/images/query-log-simulator.png)

### Hardware Memory Profiler (Dark Mode) & PHG1 Gravity Compiler

Profile SRAM/Flash headroom across ESP32 boards before flashing, and compile remote StevenBlack / AdGuard adlists directly into `gravity.phg1.bin`:

| Hardware Memory Profiler (Dark Mode) | Adlists & PHG1 Binary Compiler |
| :---: | :---: |
| ![Hardware Memory Profiler in Dark Mode](docs/images/hardware-profiler-dark.png) | ![Adlists and PHG1 Gravity Compiler](docs/images/adlists-gravity-phg1.png) |

### Dual-Core Architecture, UART CLI & Firmware Studio

![ESP32-Hole Dual-Core FreeRTOS Architecture](docs/images/esp32-dualcore-architecture.svg)

| UART 115200 `pihole` Serial CLI | ESP32 C++17 Firmware Studio |
| :---: | :---: |
| ![UART Serial pihole CLI Console](docs/images/serial-cli.png) | ![ESP32 C++17 Firmware Studio](docs/images/firmware-studio.png) |

---

## Quick Start

### 1. Clone This Repository

```bash
git clone https://github.com/Gurawa/pi-hole-esp32.git
cd pi-hole-esp32
```

### 2. Run the Web Workbench & PHG1 Compiler Locally

```bash
npm install
npm run dev
# Open http://localhost:3000
```

Run the pure-TypeScript PHG1 & DNS sinkhole unit test suite:

```bash
npx tsx --test src/engine/phg1.test.ts src/engine/sinkhole.test.ts
```

### 3. Build & Flash to an ESP32 Board

```bash
# Build & upload firmware (choose esp32-s3-psram-16mb, esp32-wroom-4mb, or wt32-eth01)
cd firmware
pio run -e esp32-s3-psram-16mb -t upload

# Flash gravity.phg1.bin exported from the Workbench (0x420000 for 16MB S3, 0x210000 for 4MB)
esptool.py write_flash 0x420000 gravity.phg1.bin
```

| Target Board | PlatformIO Env | SRAM | Gravity Storage | Bloom Filter | Capacity |
| :--- | :--- | :---: | :--- | :---: | :---: |
| **ESP32-S3-DevKitC-1 (N16R8)** | `esp32-s3-psram-16mb` | 512 KB | 8 MB OPI PSRAM + 8 MB Flash | 128 KB (`k=5`) | ~966k domains |
| **ESP32-WROOM-32 (4 MB)** | `esp32-wroom-4mb` | 520 KB | 1.5 MB Flash `mmap` | 32 KB (`k=5`) | ~192k domains |
| **WT32-ETH01 (Wired RJ45)** | `wt32-eth01` | 520 KB | 1.5 MB Flash `mmap` | 32 KB (`k=5`) | ~192k domains |

### 4. Configure LAN DNS

1. Assign a static DHCP IP lease to the flashed ESP32 (for example, `192.168.1.2`).
2. Configure the router's LAN DHCP settings to advertise that IP as the primary DNS server.
3. Alternatively, set individual devices to use the ESP32's IP address directly as their DNS resolver.

---

## Core Capabilities

### Deterministic PHG1 DNS Sinkhole (Core 0)

- **lwIP UDP Port 53 RFC 1035 Server**: Parses QNAME/QTYPE packets and emits `0.0.0.0` / `::` (NULL), `NXDOMAIN`, or `NODATA` sinkhole replies in under 100 µs.
- **Zero-SQLite Storage**: 8 bytes per blocked domain via sorted 64-bit FNV-1a hashes, fronted by an internal SRAM Bloom filter (`k=5`, zero false negatives) and IEEE CRC32 partition verification.
- **16-Bit Group Bitmask Policies**: Per-client Exact Allow, Suffix Wildcard Allow, Exact Deny, and Suffix Wildcard Deny evaluated in a single CPU cycle via `(client_mask & rule_mask) != 0`.
- **Local DNS, CNAME & 1024-Slot LRU Cache**: Resolves LAN hostnames (such as `pi.hole`) and caches upstream TTL answers without dynamic heap fragmentation.

### FTL v6-Compatible HTTP REST API (Core 1)

Exposes Pi-hole FTL v6-compatible JSON endpoints for dashboards and automation:

- `/api/stats/summary` — Query totals, blocked percentage, PHG1 binary size, Bloom false-positive estimate, and MCU SRAM/PSRAM/Flash telemetry
- `/api/dns/blocking` — Enable or pause blocking with optional timed countdowns (`10s`, `30s`, `5m`, or indefinite)
- `/api/queries`, `/api/domains`, `/api/groups`, `/api/clients`, `/api/lists`, `/api/gravity/export.bin`

### UART Serial `pihole` CLI (115200 8N1)

Connect over USB-UART (`pio device monitor -b 115200`) or use the in-browser Serial CLI console:

- `pihole status` — Inspect lwIP listener status, PHG1 domain count, CRC32, and free SRAM heap
- `pihole enable` / `pihole disable [10s|30s|5m]` — Toggle blocking live
- `pihole allow <domain>` / `pihole deny <domain>` / `pihole --wild <domain>` — Mutate policy rules
- `pihole -q <domain> [--partial]` — Search custom rules and compiled PHG1 Gravity tables
- `pihole -g` / `pihole -v` / `pihole -d` / `pihole api <endpoint>`

### Responsive Admin Interface

- Classic light and dark themes with mobile layout support (`docs/images/dashboard-mobile.png`)
- Interactive 24-hour query bar chart, QTYPE donut breakdown, and weighted top domains/clients
- Filterable live query log with per-packet pipeline trace and one-click Allow/Deny actions
- Teleporter JSON configuration export/import and live C++ header (`esp32_hole_config.h`) generation

---

## License

Licensed under the **European Union Public Licence v1.2 (EUPL-1.2)** — see [`LICENSE`](LICENSE). Forked from Pi-hole Core; upstream Linux scripts remain in this repository for reference.
