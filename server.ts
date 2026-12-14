import express from 'express';
import dns from 'node:dns/promises';
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { Esp32HoleEngine } from './src/engine/sinkholeEngine';
import type { BlockingMode, BoardId, DnsRecordType, FirmwareFileEntry, RuleType } from './src/engine/types';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT) || 3000;
const IS_PROD = process.env.NODE_ENV === 'production';

const app = express();
app.use(express.json({ limit: '2mb' }));

const engine = new Esp32HoleEngine(true);

const FIRMWARE_MANIFEST: Array<{ rel: string; language: FirmwareFileEntry['language']; description: string }> = [
  {
    rel: 'firmware/platformio.ini',
    language: 'ini',
    description: 'PlatformIO multi-board build environments (ESP32-S3 16MB/8MB PSRAM, ESP32-WROOM 4MB, WT32-ETH01)',
  },
  {
    rel: 'firmware/partitions_16mb.csv',
    language: 'csv',
    description: '16MB Flash partition map with dual OTA slots and 8MB PHG1 Gravity partition',
  },
  {
    rel: 'firmware/partitions_4mb.csv',
    language: 'csv',
    description: '4MB Flash partition map dedicating 1.5MB zero-copy mmap partition for non-PSRAM ESP32 boards',
  },
  {
    rel: 'firmware/src/gravity_phg1.h',
    language: 'cpp',
    description: 'PHG1 binary Gravity engine: FNV-1a 64-bit hash, SRAM Bloom filter, sorted binary search & suffix walk',
  },
  {
    rel: 'firmware/src/dns_server.h',
    language: 'cpp',
    description: 'lwIP UDP port 53 DNS server header, LRU cache slots & ring-buffer query log structs',
  },
  {
    rel: 'firmware/src/dns_server.cpp',
    language: 'cpp',
    description: 'RFC 1035 wire parser & in-place sinkhole packet builder (NULL 0.0.0.0 / NXDOMAIN / NODATA)',
  },
  {
    rel: 'firmware/src/cli_repl.cpp',
    language: 'cpp',
    description: 'UART 115200 baud Serial REPL porting Pi-hole CLI subcommands',
  },
  {
    rel: 'firmware/src/main.cpp',
    language: 'cpp',
    description: 'FreeRTOS dual-core task orchestrator (Core 0 Wi-Fi/ETH + HTTP FTL API, Core 1 DNS :53)',
  },
  {
    rel: 'firmware/src/esp32_hole_config.h',
    language: 'cpp',
    description: 'Compile-time board configuration, blocking modes, and rule type enums',
  },
];

// ---- Pi-hole FTL v6 & ESP32-Hole REST API ----

app.get('/api/stats/summary', (_req, res) => {
  res.json(engine.getSummaryStats());
});

app.post('/api/dns/blocking', (req, res) => {
  const { blocking, timer, mode } = req.body as {
    blocking?: boolean;
    timer?: number | null;
    mode?: BlockingMode;
  };
  if (mode === 'NULL' || mode === 'NXDOMAIN' || mode === 'NODATA') {
    engine.setBlockingMode(mode);
  }
  const result =
    typeof blocking === 'boolean'
      ? engine.setBlocking(blocking, timer ?? null)
      : {
          blocking: engine.getSummaryStats().blocking,
          timer: engine.getBlockingRemainingSec(),
        };
  res.json({ ...result, mode: engine.getSummaryStats().blockingMode });
});

app.post('/api/dns/simulate', async (req, res) => {
  const { domain, type, clientIp, liveLookup } = req.body as {
    domain?: string;
    type?: DnsRecordType;
    clientIp?: string;
    liveLookup?: boolean;
  };
  if (!domain || !domain.trim()) {
    res.status(400).json({ error: 'Domain is required' });
    return;
  }

  let liveReplyOverride: string | null = null;
  if (liveLookup) {
    try {
      const qtype = type ?? 'A';
      if (qtype === 'AAAA') {
        const addrs = await dns.resolve6(domain.trim());
        if (addrs.length > 0) liveReplyOverride = `${addrs[0]} (live DNS)`;
      } else if (qtype === 'TXT') {
        const recs = await dns.resolveTxt(domain.trim());
        if (recs.length > 0) liveReplyOverride = `${recs[0].join('')} (live DNS)`;
      } else {
        const addrs = await dns.resolve4(domain.trim());
        if (addrs.length > 0) liveReplyOverride = `${addrs[0]} (live DNS)`;
      }
    } catch {
      liveReplyOverride = null;
    }
  }

  const entry = engine.evaluateDnsQuery({
    domain,
    type: type ?? 'A',
    clientIp: clientIp ?? '192.168.1.10',
    liveReplyOverride,
  });
  res.json({ entry, summary: engine.getSummaryStats() });
});

app.post('/api/dns/burst', (req, res) => {
  const count = Math.min(12, Math.max(1, Number(req.body?.count ?? 3)));
  const entries = engine.simulateTrafficBurst(count);
  res.json({ entries, summary: engine.getSummaryStats() });
});

app.get('/api/queries', (req, res) => {
  const queries = engine.getQueryLog({
    search: typeof req.query.search === 'string' ? req.query.search : undefined,
    status: typeof req.query.status === 'string' ? req.query.status : undefined,
    type: typeof req.query.type === 'string' ? req.query.type : undefined,
    client: typeof req.query.client === 'string' ? req.query.client : undefined,
    limit: req.query.limit ? Number(req.query.limit) : 150,
  });
  res.json({ queries });
});

// Domains
app.get('/api/domains', (_req, res) => {
  res.json({ domains: engine.getDomainRules() });
});

app.post('/api/domains', (req, res) => {
  const { domain, type, comment, groups } = req.body as {
    domain?: string;
    type?: RuleType;
    comment?: string;
    groups?: number[];
  };
  if (!domain || typeof type !== 'number' || type < 0 || type > 3) {
    res.status(400).json({ error: 'Valid domain and rule type (0..3) are required' });
    return;
  }
  const result = engine.addDomainRule({ domain, type, comment, groups });
  if (!result.ok) {
    res.status(409).json({ error: result.error });
    return;
  }
  res.status(201).json({ rule: result.rule });
});

app.patch('/api/domains/:id', (req, res) => {
  const updated = engine.updateDomainRule(Number(req.params.id), req.body);
  if (!updated) {
    res.status(404).json({ error: 'Domain rule not found' });
    return;
  }
  res.json({ rule: updated });
});

app.delete('/api/domains/:id', (req, res) => {
  const ok = engine.deleteDomainRule(Number(req.params.id));
  if (!ok) {
    res.status(404).json({ error: 'Domain rule not found' });
    return;
  }
  res.status(204).end();
});

// Adlists
app.get('/api/lists', (_req, res) => {
  res.json({ lists: engine.getAdlists() });
});

app.post('/api/lists', (req, res) => {
  const { address, type, comment, groups } = req.body as {
    address?: string;
    type?: 0 | 1;
    comment?: string;
    groups?: number[];
  };
  if (!address) {
    res.status(400).json({ error: 'Adlist URL is required' });
    return;
  }
  const result = engine.addAdlist({ address, type, comment, groups });
  if (!result.ok) {
    res.status(409).json({ error: result.error });
    return;
  }
  res.status(201).json({ adlist: result.adlist });
});

app.patch('/api/lists/:id', (req, res) => {
  const updated = engine.toggleAdlist(Number(req.params.id), Boolean(req.body?.enabled));
  if (!updated) {
    res.status(404).json({ error: 'Adlist not found' });
    return;
  }
  res.json({ adlist: updated });
});

app.delete('/api/lists/:id', (req, res) => {
  const ok = engine.deleteAdlist(Number(req.params.id));
  if (!ok) {
    res.status(404).json({ error: 'Adlist not found' });
    return;
  }
  res.status(204).end();
});

// Groups
app.get('/api/groups', (_req, res) => {
  res.json({ groups: engine.getGroups() });
});

app.post('/api/groups', (req, res) => {
  const { name, description } = req.body as { name?: string; description?: string };
  const result = engine.addGroup(name ?? '', description ?? '');
  if (!result.ok) {
    res.status(400).json({ error: result.error });
    return;
  }
  res.status(201).json({ group: result.group });
});

app.patch('/api/groups/:id', (req, res) => {
  const updated = engine.toggleGroup(Number(req.params.id), Boolean(req.body?.enabled));
  if (!updated) {
    res.status(404).json({ error: 'Group not found' });
    return;
  }
  res.json({ group: updated });
});

app.delete('/api/groups/:id', (req, res) => {
  const resDel = engine.deleteGroup(Number(req.params.id));
  if (!resDel.ok) {
    res.status(400).json({ error: resDel.error });
    return;
  }
  res.status(204).end();
});

// Clients
app.get('/api/clients', (_req, res) => {
  res.json({ clients: engine.getClients() });
});

app.post('/api/clients', (req, res) => {
  const result = engine.addClient(req.body ?? {});
  if (!result.ok) {
    res.status(400).json({ error: result.error });
    return;
  }
  res.status(201).json({ client: result.client });
});

app.patch('/api/clients/:id', (req, res) => {
  const groups = Array.isArray(req.body?.groups) ? (req.body.groups as number[]) : [0];
  const updated = engine.updateClientGroups(Number(req.params.id), groups);
  if (!updated) {
    res.status(404).json({ error: 'Client not found' });
    return;
  }
  res.json({ client: updated });
});

app.delete('/api/clients/:id', (req, res) => {
  const ok = engine.deleteClient(Number(req.params.id));
  if (!ok) {
    res.status(404).json({ error: 'Client not found' });
    return;
  }
  res.status(204).end();
});

// Local DNS & CNAME
app.get('/api/local-dns', (_req, res) => {
  res.json({ records: engine.getLocalDns(), cnames: engine.getCnames() });
});

app.post('/api/local-dns', (req, res) => {
  const { domain, ip } = req.body as { domain?: string; ip?: string };
  const result = engine.addLocalDns(domain ?? '', ip ?? '');
  if (!result.ok) {
    res.status(400).json({ error: result.error });
    return;
  }
  res.status(201).json({ record: result.record });
});

app.delete('/api/local-dns/:id', (req, res) => {
  if (!engine.deleteLocalDns(Number(req.params.id))) {
    res.status(404).json({ error: 'Record not found' });
    return;
  }
  res.status(204).end();
});

app.post('/api/cnames', (req, res) => {
  const { domain, target } = req.body as { domain?: string; target?: string };
  const result = engine.addCname(domain ?? '', target ?? '');
  if (!result.ok) {
    res.status(400).json({ error: result.error });
    return;
  }
  res.status(201).json({ record: result.record });
});

app.delete('/api/cnames/:id', (req, res) => {
  if (!engine.deleteCname(Number(req.params.id))) {
    res.status(404).json({ error: 'CNAME not found' });
    return;
  }
  res.status(204).end();
});

// Search (`pihole -q`)
app.get('/api/search/:domain', (req, res) => {
  const partial = req.query.partial === 'true';
  const result = engine.searchLists(req.params.domain, partial);
  res.json(result);
});

// Gravity compilation & PHG1 binary export
app.post('/api/action/gravity', async (req, res) => {
  const attemptRemote = req.body?.attemptRemote !== false;
  const result = await engine.compileGravity(attemptRemote);
  res.json({ ...result, summary: engine.getSummaryStats(), lists: engine.getAdlists() });
});

app.get('/api/gravity/export.bin', (_req, res) => {
  const bin = engine.getPhg1Binary();
  res.setHeader('Content-Type', 'application/octet-stream');
  res.setHeader('Content-Disposition', 'attachment; filename="gravity.phg1.bin"');
  res.send(Buffer.from(bin));
});

// Maintenance actions
app.post('/api/action/flush/logs', (_req, res) => {
  engine.flushLogs();
  res.json({ ok: true, summary: engine.getSummaryStats() });
});

app.post('/api/action/flush/cache', (_req, res) => {
  const cleared = engine.flushCache();
  res.json({ ok: true, cleared, summary: engine.getSummaryStats() });
});

app.post('/api/action/flush/network', (_req, res) => {
  engine.flushNetworkTable();
  res.json({ ok: true, summary: engine.getSummaryStats() });
});

// Hardware board & config
app.post('/api/hardware/board', (req, res) => {
  const boardId = req.body?.boardId as BoardId;
  engine.setBoardId(boardId);
  res.json({ summary: engine.getSummaryStats() });
});

app.post('/api/config', (req, res) => {
  const { blockingMode, queryLogging, upstreamServers } = req.body as {
    blockingMode?: BlockingMode;
    queryLogging?: boolean;
    upstreamServers?: string[];
  };
  if (blockingMode === 'NULL' || blockingMode === 'NXDOMAIN' || blockingMode === 'NODATA') {
    engine.setBlockingMode(blockingMode);
  }
  if (typeof queryLogging === 'boolean') {
    engine.setQueryLogging(queryLogging);
  }
  if (Array.isArray(upstreamServers)) {
    engine.setUpstreamServers(upstreamServers);
  }
  res.json({ summary: engine.getSummaryStats() });
});

// Teleporter JSON export/import
app.get('/api/teleporter/export', (_req, res) => {
  const payload = engine.exportTeleporter();
  res.setHeader('Content-Type', 'application/json');
  res.setHeader('Content-Disposition', 'attachment; filename="esp32-hole-teleporter.json"');
  res.send(JSON.stringify(payload, null, 2));
});

app.post('/api/teleporter/import', (req, res) => {
  const result = engine.importTeleporter(req.body ?? {});
  if (!result.ok) {
    res.status(400).json({ error: result.error });
    return;
  }
  res.json({ ok: true, summary: engine.getSummaryStats() });
});

// UART Serial / Web CLI
app.post('/api/cli', async (req, res) => {
  const command = String(req.body?.command ?? '');
  const result = await engine.runCliCommand(command);
  res.json({ result, summary: engine.getSummaryStats() });
});

// Firmware source files + live generated header
app.get('/api/firmware/files', async (_req, res) => {
  const files: FirmwareFileEntry[] = [];
  for (const item of FIRMWARE_MANIFEST) {
    try {
      const content = await fs.readFile(path.join(__dirname, item.rel), 'utf-8');
      files.push({
        path: item.rel,
        language: item.language,
        description: item.description,
        content,
      });
    } catch {
      // Skip missing file if removed
    }
  }
  files.unshift({
    path: 'firmware/src/generated_user_config.h',
    language: 'cpp',
    description: 'Live C++ header generated from your current Workbench board, upstream DNS, Local DNS & custom rules',
    content: engine.generateConfigHeader(),
  });
  res.json({ files });
});

app.get('/api/firmware/config.h', (_req, res) => {
  res.setHeader('Content-Type', 'text/plain; charset=utf-8');
  res.setHeader('Content-Disposition', 'attachment; filename="esp32_hole_user_config.h"');
  res.send(engine.generateConfigHeader());
});

// ---- Vite Dev Middleware / Production Static Serving ----

async function startServer() {
  if (!IS_PROD) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true, hmr: false },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.join(__dirname, 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`ESP32-Hole Workbench listening on http://0.0.0.0:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start ESP32-Hole server:', err);
  process.exit(1);
});
