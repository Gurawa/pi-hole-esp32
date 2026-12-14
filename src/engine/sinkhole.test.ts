import test from 'node:test';
import assert from 'node:assert/strict';
import { Esp32HoleEngine } from './sinkholeEngine';

test('DNS pipeline blocks gravity domain and honors exact allowlist override', () => {
  const engine = new Esp32HoleEngine(false);

  const blocked = engine.evaluateDnsQuery({
    domain: 'googleads.g.doubleclick.net',
    type: 'A',
    clientIp: '192.168.1.10',
  });
  assert.equal(blocked.status, 'BLOCKED_GRAVITY');
  assert.equal(blocked.reply, '0.0.0.0 (NULL IPv4)');
  assert.equal(blocked.trace.bloomHit, true);
  assert.ok(blocked.trace.binarySearchSteps > 0);

  // Add exact allow override -> must permit on next query
  const added = engine.addDomainRule({
    domain: 'googleads.g.doubleclick.net',
    type: 0,
    groups: [0],
  });
  assert.equal(added.ok, true);

  const permitted = engine.evaluateDnsQuery({
    domain: 'googleads.g.doubleclick.net',
    type: 'A',
    clientIp: '192.168.1.10',
  });
  assert.equal(permitted.status, 'ALLOWED_EXACT');
});

test('16-bit group bitmask scopes wildcard rules per client IP', () => {
  const engine = new Esp32HoleEngine(false);

  // Add wildcard deny only for Group 1 (Kids Devices: 192.168.1.35)
  engine.addDomainRule({
    domain: 'gaming-example.org',
    type: 3,
    groups: [1],
  });

  // Kids iPad (groups [0, 1]) is blocked on subdomain via suffix walk
  const kidsQuery = engine.evaluateDnsQuery({
    domain: 'play.gaming-example.org',
    clientIp: '192.168.1.35',
  });
  assert.equal(kidsQuery.status, 'BLOCKED_WILDCARD');

  // MacBook Pro (groups [0]) is NOT blocked
  const devQuery = engine.evaluateDnsQuery({
    domain: 'play.gaming-example.org',
    clientIp: '192.168.1.10',
  });
  assert.equal(devQuery.status, 'FORWARDED');
});

test('Local DNS, CNAME, LRU cache, and blocking modes behave accurately', () => {
  const engine = new Esp32HoleEngine(false);

  const local = engine.evaluateDnsQuery({ domain: 'dns.lan', type: 'A' });
  assert.equal(local.status, 'LOCAL_DNS');
  assert.match(local.reply, /192\.168\.1\.2/);

  // First clean lookup forwards and caches; second hits LRU cache
  const first = engine.evaluateDnsQuery({ domain: 'example.org', type: 'A' });
  assert.equal(first.status, 'FORWARDED');
  const second = engine.evaluateDnsQuery({ domain: 'example.org', type: 'A' });
  assert.equal(second.status, 'CACHED');

  // NXDOMAIN blocking mode
  engine.setBlockingMode('NXDOMAIN');
  const nx = engine.evaluateDnsQuery({ domain: 'doubleclick.net', type: 'A' });
  assert.equal(nx.status, 'BLOCKED_GRAVITY');
  assert.match(nx.reply, /NXDOMAIN/);

  // Disabling blocking bypasses Gravity
  engine.setBlocking(false, 60);
  const bypassed = engine.evaluateDnsQuery({ domain: 'doubleclick.net', type: 'A' });
  assert.equal(bypassed.status, 'BLOCKING_DISABLED');
});

test('Default group 0 is protected by tr_group_zero and CLI commands mutate engine state', async () => {
  const engine = new Esp32HoleEngine(false);

  const delZero = engine.deleteGroup(0);
  assert.equal(delZero.ok, false);

  const disableRes = await engine.runCliCommand('pihole disable 5m');
  assert.equal(disableRes.exitCode, 0);
  assert.equal(engine.getSummaryStats().blocking, 'disabled');

  const enableRes = await engine.runCliCommand('pihole enable');
  assert.equal(enableRes.exitCode, 0);
  assert.equal(engine.getSummaryStats().blocking, 'enabled');

  const queryRes = await engine.runCliCommand('pihole -q doubleclick.net');
  assert.equal(queryRes.exitCode, 0);
  assert.ok(queryRes.lines.some((l) => l.text.includes('doubleclick.net')));
});
