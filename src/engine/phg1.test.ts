import test from 'node:test';
import assert from 'node:assert/strict';
import {
  binarySearch64,
  compilePhg1Binary,
  computeHardwareBudget,
  domainSuffixes,
  fnv1a64,
  formatHash64,
  parseAdlistText,
  parsePhg1Binary,
  probeBloom,
} from './phg1';

test('fnv1a64 normalizes case and trailing dot deterministically', () => {
  const h1 = fnv1a64('DoubleClick.NET.');
  const h2 = fnv1a64('doubleclick.net');
  assert.equal(h1, h2);
  assert.match(formatHash64(h1), /^0x[0-9a-f]{16}$/);
});

test('domainSuffixes walks subdomains down to registrable root without bare TLD', () => {
  assert.deepEqual(domainSuffixes('a.b.ads.example.com'), [
    'a.b.ads.example.com',
    'b.ads.example.com',
    'ads.example.com',
    'example.com',
  ]);
  assert.deepEqual(domainSuffixes('pi.hole'), ['pi.hole']);
});

test('parseAdlistText parses hosts, plain domains, ABP block, and ABP allow exceptions', () => {
  const sample = `
    # Comment line
    ! ABP comment
    0.0.0.0 ads.example.com # inline comment
    127.0.0.1 localhost
    ||tracker.sample.org^
    @@||safe.sample.org^
    plain.adnet.io
    invalid_host_no_dot
  `;
  const parsed = parseAdlistText(sample, 'block');
  assert.deepEqual(parsed.domains, ['ads.example.com', 'tracker.sample.org', 'plain.adnet.io']);
  assert.deepEqual(parsed.allowDomains, ['safe.sample.org']);
  assert.equal(parsed.abpEntries, 2);
  assert.equal(parsed.invalidDomains, 1);
});

test('compilePhg1Binary round-trips cleanly through parsePhg1Binary with CRC32 validation', () => {
  const blocked = ['ads.alpha.com', 'tracker.beta.net', 'ads.alpha.com', 'pixel.gamma.io'];
  const allowed = ['safe.alpha.com'];
  const compiled = compilePhg1Binary(blocked, allowed, 4096, 5, 1700000000);

  const parsed = parsePhg1Binary(compiled.buffer);
  assert.equal(parsed.valid, true);
  assert.equal(parsed.version, 1);
  assert.equal(parsed.gravityCount, 3);
  assert.equal(parsed.antigravityCount, 1);
  assert.equal(parsed.bloomBytes, 4096);
  assert.equal(parsed.crc32Hex, compiled.crc32Hex);

  // Zero false negatives on Bloom filter and exact match on sorted binary search
  for (const dom of ['ads.alpha.com', 'tracker.beta.net', 'pixel.gamma.io']) {
    const h = fnv1a64(dom);
    assert.equal(probeBloom(parsed.bloom, h, parsed.bloomK).maybeContains, true);
    assert.equal(binarySearch64(parsed.gravityHashes, h).found, true);
  }
  assert.equal(binarySearch64(parsed.antigravityHashes, fnv1a64('safe.alpha.com')).found, true);
  assert.equal(binarySearch64(parsed.gravityHashes, fnv1a64('github.com')).found, false);

  // Corrupting a payload byte must fail CRC32 check
  const corrupted = compiled.buffer.slice();
  corrupted[corrupted.length - 1] ^= 0xff;
  assert.equal(parsePhg1Binary(corrupted).valid, false);
});

test('computeHardwareBudget reflects PSRAM vs Flash mmap capacities accurately', () => {
  const s3 = computeHardwareBudget('esp32-s3-n16r8', 50_000, 100, 12);
  const wroom = computeHardwareBudget('esp32-wroom-32', 50_000, 100, 12);
  assert.equal(s3.status, 'nominal');
  assert.ok(s3.psramUsedBytes > 0);
  assert.equal(wroom.psramUsedBytes, 0);
  assert.ok(s3.maxDomainsCapacity > wroom.maxDomainsCapacity);

  // Exceeding 1.5MB gravity partition on 4MB WROOM triggers overflow
  const overflow = computeHardwareBudget('esp32-wroom-32', 250_000, 0, 12);
  assert.equal(overflow.status, 'overflow');
  assert.ok(overflow.warnings.length > 0);
});
