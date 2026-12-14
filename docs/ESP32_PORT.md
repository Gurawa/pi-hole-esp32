# ESP32-Hole — Porting Pi-hole Core to ESP32 Microcontrollers

![ESP32-S3-DevKitC-1 development board (image: Espressif Systems)](images/esp32-s3-devkitc-1.png)

**ESP32-Hole** ports Pi-hole's core DNS sinkhole, Gravity adlist pipeline, FTL v6 REST API surface, per-client group policy engine, and `pihole` CLI experience to Espressif ESP32 microcontrollers—while preserving all upstream Linux Pi-hole Bash scripts untouched in the same repository.

---

## Dual-Core FreeRTOS Architecture

Standard Linux Pi-hole relies on `dnsmasq`/FTL plus a multi-megabyte SQLite `gravity.db` (schema v21). On a microcontroller with 512 KB of internal SRAM, SQLite B-tree pages and dynamic string allocations cause severe heap fragmentation and slow DNS latency.

ESP32-Hole solves this by pinning a deterministic **lwIP UDP port 53 sinkhole** to **Core 0 (`PRO_CPU`)** backed by a zero-allocation **PHG1 binary partition** (SRAM Bloom filter + sorted `uint64_t` FNV-1a hashes), while isolating the **FTL v6 HTTP REST API, Web Admin UI, and UART CLI** on **Core 1 (`APP_CPU`)**:

![ESP32-Hole Dual-Core FreeRTOS and PHG1 Memory Architecture](images/esp32-dualcore-architecture.svg)

---

## Supported Hardware Targets

Three PlatformIO build profiles are included in [`firmware/platformio.ini`](../firmware/platformio.ini):

| Board Profile | PlatformIO Env | CPU & Connectivity | Internal SRAM | PSRAM / Flash Gravity | Bloom Filter | Max Gravity Domains |
| :--- | :--- | :--- | :---: | :---: | :---: | :---: |
| **ESP32-S3-DevKitC-1 (N16R8)** *(Recommended)* | `esp32-s3-psram-16mb` | Xtensa LX7 Dual-Core 240 MHz · Wi-Fi | 512 KB | 8 MB OPI PSRAM · 8 MB Flash | 128 KB (`k=5`) | ~966,000 |
| **ESP32-WROOM-32 (4 MB)** | `esp32-wroom-4mb` | Xtensa LX6 Dual-Core 240 MHz · Wi-Fi | 520 KB | Zero-copy Flash `mmap` (1.5 MB) | 32 KB (`k=5`) | ~192,000 |
| **WT32-ETH01 (Wired Ethernet)** | `wt32-eth01` | Xtensa LX6 Dual-Core 240 MHz · LAN8720 100 Mbps | 520 KB | Zero-copy Flash `mmap` (1.5 MB) | 32 KB (`k=5`) | ~192,000 |

### Memory & Flash Partition Profiler

Use the interactive **Hardware Profiler** in the Web Workbench to stress-test domain counts across boards, inspect SRAM heap headroom, verify Flash partition fit, and estimate Bloom false-positive rates before flashing:

![ESP32-Hole Hardware Profiler in Dark Mode](images/hardware-profiler-dark.png)

---

## Building & Flashing Firmware

### Prerequisites

- [PlatformIO Core](https://platformio.org/install/cli) (`pio`) and `esptool.py`
- Node.js 20+ (to run the ESP32-Hole Web Workbench and compile `gravity.phg1.bin`)

```bash
git clone https://github.com/Gurawa/pi-hole-esp32.git
cd pi-hole-esp32
```

### 1. Compile the PHG1 Gravity Binary

Start the Web Workbench (`npm install && npm run dev`, then open `http://localhost:3000`), navigate to **Adlists & Gravity**, click **Compile PHG1 Gravity**, and download `gravity.phg1.bin` (or fetch it directly from `http://localhost:3000/api/gravity/export.bin`).

![Adlists and PHG1 Gravity Compiler](images/adlists-gravity-phg1.png)

You can also export your customized C++ configuration header (`esp32_hole_config.h`) from the **ESP32 Firmware Studio** tab:

![ESP32 C++17 Firmware Studio](images/firmware-studio.png)

### 2. Build & Flash Firmware via PlatformIO

```bash
# ESP32-S3 (16 MB Flash / 8 MB OPI PSRAM)
cd firmware
pio run -e esp32-s3-psram-16mb -t upload

# ESP32-WROOM-32 (4 MB Flash, zero-copy mmap)
pio run -e esp32-wroom-4mb -t upload

# WT32-ETH01 (Wired RJ45 Ethernet)
pio run -e wt32-eth01 -t upload
```

### 3. Flash the Compiled `gravity.phg1.bin` Partition

Flash the binary directly to the dedicated `gravity` data partition defined in `partitions_16mb.csv` or `partitions_4mb.csv`:

```bash
# ESP32-S3 16 MB partition map (gravity partition @ 0x420000, 8 MB)
esptool.py write_flash 0x420000 gravity.phg1.bin

# ESP32-WROOM-32 / WT32-ETH01 4 MB partition map (gravity partition @ 0x210000, 1.5 MB)
esptool.py write_flash 0x210000 gravity.phg1.bin
```

### 4. Point Your LAN Router to the ESP32

Assign a static DHCP lease to your ESP32 (e.g., `192.168.1.2`), then configure your router's LAN DHCP server to hand out that IP as the primary DNS server. All LAN devices—including phones, smart TVs, and IoT sensors—will automatically route DNS through ESP32-Hole.

---

## UART Serial `pihole` CLI Reference (115200 8N1)

Connect over USB-UART (`pio device monitor -b 115200`) or use the **Serial CLI** tab in the Web Workbench to execute familiar Pi-hole Core commands directly against the MCU:

![ESP32-Hole UART Serial CLI Console](images/serial-cli.png)

| Command | Behavior |
| :--- | :--- |
| `pihole status` | Shows lwIP UDP/TCP port 53 state, blocking state, PHG1 domain count, CRC32, and free SRAM heap |
| `pihole enable` / `pihole disable [10s\|30s\|5m]` | Enables or pauses DNS blocking with an optional countdown timer |
| `pihole allow <domain>` / `pihole deny <domain>` | Adds an exact allowlist or denylist rule to the default group |
| `pihole --wild <domain>` / `pihole --allow-wild <domain>` | Adds a suffix-walk wildcard rule (zero-regex MCU safe) |
| `pihole -q <domain> [--partial]` | Searches custom rules and compiled PHG1 Gravity tables |
| `pihole -g` | Triggers PHG1 Gravity rebuild / verification |
| `pihole api <endpoint>` | Queries the embedded FTL v6 REST API (e.g., `pihole api stats/summary`) |
| `pihole -v` / `pihole -d` | Displays firmware version/board info or runs diagnostics |

---

## Policy Management & Mobile Admin Interface

### 16-Bit Group Bitmask Policies

Instead of joining SQLite `client_by_group` and `domainlist_by_group` tables per query, ESP32-Hole packs up to 16 groups into a `uint16_t` bitmask (`bit 0` = protected `Default` group). Every custom rule check evaluates in **one CPU instruction**: `(client_mask & rule_mask) != 0`.

![Domains, 16-Bit Groups, Clients, and Local DNS Management](images/domains-groups-policy.png)

### Responsive Mobile Dashboard

The Web Admin interface adapts cleanly to mobile screens for quick blocking toggles and real-time telemetry checks:

![ESP32-Hole Responsive Mobile Dashboard](images/dashboard-mobile.png)

---

## See Also

- [PHG1 Binary Gravity Specification (`docs/PHG1_FORMAT.md`)](PHG1_FORMAT.md)
- [PlatformIO Firmware README (`firmware/README.md`)](../firmware/README.md)
- [Root Project README (`README.md`)](../README.md)
