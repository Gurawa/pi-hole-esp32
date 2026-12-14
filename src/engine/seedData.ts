import type {
  AdlistRecord,
  ClientRecord,
  CnameRecord,
  DomainRule,
  GroupRecord,
  LocalDnsRecord,
} from './types';

export const BUILTIN_ADLIST_BUNDLES: Record<string, string> = {
  stevenblack: `
# StevenBlack Unified Hosts (Curated ESP32-Hole Default Bundle)
0.0.0.0 doubleclick.net
0.0.0.0 ad.doubleclick.net
0.0.0.0 googleads.g.doubleclick.net
0.0.0.0 pagead2.googlesyndication.com
0.0.0.0 tpc.googlesyndication.com
0.0.0.0 adservice.google.com
0.0.0.0 analytics.google.com
0.0.0.0 www.google-analytics.com
0.0.0.0 ssl.google-analytics.com
0.0.0.0 googletagservices.com
0.0.0.0 ads.facebook.com
0.0.0.0 pixel.facebook.com
0.0.0.0 an.facebook.com
0.0.0.0 graph.instagram.com
0.0.0.0 ads.twitter.com
0.0.0.0 analytics.twitter.com
0.0.0.0 ads-api.twitter.com
0.0.0.0 ads.linkedin.com
0.0.0.0 px.ads.linkedin.com
0.0.0.0 ads.pinterest.com
0.0.0.0 trk.pinterest.com
0.0.0.0 ads.reddit.com
0.0.0.0 events.redditmedia.com
0.0.0.0 ads.tiktok.com
0.0.0.0 analytics.tiktok.com
0.0.0.0 log-va.tiktokv.com
0.0.0.0 aax.amazon-adsystem.com
0.0.0.0 fls-na.amazon.com
0.0.0.0 device-metrics-us.amazon.com
0.0.0.0 unagi-na.amazon.com
0.0.0.0 metrics.icloud.com
0.0.0.0 iadsdk.apple.com
0.0.0.0 ads.yahoo.com
0.0.0.0 analytics.yahoo.com
0.0.0.0 gemini.yahoo.com
0.0.0.0 bat.bing.com
0.0.0.0 c.msn.com
0.0.0.0 browser.events.data.microsoft.com
0.0.0.0 vortex.data.microsoft.com
0.0.0.0 telemetry.microsoft.com
0.0.0.0 settings-win.data.microsoft.com
0.0.0.0 watson.telemetry.microsoft.com
0.0.0.0 ad.atdmt.com
0.0.0.0 ads.pubmatic.com
0.0.0.0 hbopenbid.pubmatic.com
0.0.0.0 ib.adnxs.com
0.0.0.0 secure.adnxs.com
0.0.0.0 fastlane.rubiconproject.com
0.0.0.0 pixel.rubiconproject.com
0.0.0.0 casalemedia.com
0.0.0.0 openx.net
0.0.0.0 us-u.openx.net
0.0.0.0 criteo.com
0.0.0.0 gum.criteo.com
0.0.0.0 bidswitch.net
0.0.0.0 taboola.com
0.0.0.0 trc.taboola.com
0.0.0.0 outbrain.com
0.0.0.0 widgets.outbrain.com
0.0.0.0 scorecardresearch.com
0.0.0.0 sb.scorecardresearch.com
0.0.0.0 quantserve.com
0.0.0.0 pixel.quantserve.com
0.0.0.0 hotjar.com
0.0.0.0 static.hotjar.com
0.0.0.0 mixpanel.com
0.0.0.0 api.mixpanel.com
0.0.0.0 segment.io
0.0.0.0 api.segment.io
0.0.0.0 cdn.amplitude.com
0.0.0.0 api2.amplitude.com
0.0.0.0 sentry.io
0.0.0.0 o450.ingest.sentry.io
0.0.0.0 crashlytics.com
0.0.0.0 app-measurement.com
0.0.0.0 firebaselogging-pa.googleapis.com
0.0.0.0 branch.io
0.0.0.0 api2.branch.io
0.0.0.0 adjust.com
0.0.0.0 app.adjust.com
0.0.0.0 appsflyer.com
0.0.0.0 launches.appsflyer.com
0.0.0.0 chartbeat.net
0.0.0.0 ping.chartbeat.net
0.0.0.0 newrelic.com
0.0.0.0 bam.nr-data.net
0.0.0.0 optimizely.com
0.0.0.0 logx.optimizely.com
0.0.0.0 fullstory.com
0.0.0.0 rs.fullstory.com
0.0.0.0 clarity.ms
0.0.0.0 c.clarity.ms
0.0.0.0 moatads.com
0.0.0.0 z.moatads.com
0.0.0.0 doubleverify.com
0.0.0.0 cdn.doubleverify.com
0.0.0.0 adroll.com
0.0.0.0 s.adroll.com
0.0.0.0 mediavine.com
0.0.0.0 scripts.mediavine.com
`,
  smarttv_iot: `
! AdGuard + Smart TV / IoT Telemetry Filter (ABP Syntax)
||samsungcloudsolution.com^
||samsungacr.com^
||lcprd1.samsungcloudsolution.net^
||ad.lgappstv.com^
||yumenetworks.com^
||smartclip.net^
||roku.com^
||scribe.logs.roku.com^
||cooper.logs.roku.com^
||giga.logs.roku.com^
||telemetry.nvidia.com^
||events.gfe.nvidia.com^
||metrics.plex.tv^
||analytics.plex.tv^
||telemetry.sonos.com^
||msmetrics.ws.sonos.com^
||tuya.com^
||a1.tuyaus.com^
||metrics.ring.com^
||events.ring.com^
||data.flurry.com^
||unityads.unity3d.com^
||applovin.com^
||d.applovin.com^
||vungle.com^
||ads.api.vungle.com^
||ironsrc.com^
||outcome-ssp.supersonicads.com^
||inmobi.com^
||sdkm.w.inmobi.com^
||mopub.com^
||ads.mopub.com^
||adcolony.com^
||events3alt.adcolony.com^
||tapjoy.com^
||rpc.tapjoy.com^
||braze.com^
||sdk.iad-01.braze.com^
||onesignal.com^
||api.onesignal.com^
||bugsnag.com^
||notify.bugsnag.com^
||datadoghq.com^
||browser-intake-datadoghq.com^
@@||plex.tv^
@@||api.roku.com^
`,
  antigravity_safe: `
! Curated Antigravity Allowlist (prevents breaking common services)
||s.youtube.com^
||video-stats.l.google.com^
||clients4.google.com^
||clients2.google.com^
||ocsp.apple.com^
||mesu.apple.com^
||swscan.apple.com^
||connectivitycheck.gstatic.com^
||msftconnecttest.com^
||time.nist.gov^
||pool.ntp.org^
||api.github.com^
`,
};

// Expand deterministic synthetic tracker variants for realistic ESP32 scale testing (e.g. ~2,400 domains out-of-the-box)
export function buildExpandedBundle(key: string): string {
  const base = BUILTIN_ADLIST_BUNDLES[key] ?? '';
  if (key === 'stevenblack') {
    const prefixes = [
      'ad', 'ads', 'adserver', 'track', 'tracker', 'pixel', 'beacon', 'telemetry',
      'metrics', 'click', 'banner', 'pop', 'promo', 'rtb', 'bid', 'cdn-ads',
      'stats', 'tag', 'sync', 'dmp', 'ssp', 'dsp', 'events', 'collect',
    ];
    const roots = [
      'adtech-net.com', 'clickstream-hub.io', 'metricpulse.net', 'adgrid-exchange.com',
      'pixelvault.co', 'retarget-engine.net', 'bannerflow-cdn.com', 'tracknode.org',
      'syndicate-ads.net', 'bidder-cloud.io', 'telemetry-edge.net', 'impression-log.com',
      'adnexus-rtb.com', 'audience-sync.net', 'conversion-tag.io', 'monetize-sdk.com',
      'mobile-adnet.net', 'native-promo.io', 'video-vast.net', 'popunder-srv.com',
      'analytics-pipe.io', 'device-fp.net', 'crossdevice-id.com', 'ad-mediation.net',
      'sponsor-feed.io', 'clicktrack-pro.net', 'yield-opt.com', 'headerbid-js.net',
      'offerwall-cdn.io', 'app-attribution.net', 'behavioral-dmp.com', 'omni-tracker.net',
      'ad-delivery.io', 'prebid-router.net', 'viewability-js.com', 'brand-safety-px.net',
      'ctv-adbreak.io', 'smarttv-acr.net', 'ott-beacon.com', 'ad-stitcher.net',
      'push-monetize.io', 'interstitial-sdk.net', 'rewarded-ads.com', 'inapp-bidding.net',
      'lookalike-sync.io', 'cookie-match.net', 'retargeting-px.com', 'campaign-log.net',
      'affiliate-redir.io', 'sponsored-tile.net', 'funnel-metrics.com', 'session-replay.net',
      'heatmap-collect.io', 'abtest-beacon.net', 'crash-telemetry.com', 'sdk-ping.net',
      'geo-adserver.io', 'local-promo.net', 'retail-media-ads.com', 'shopping-pixel.net',
      'social-embed-trk.io', 'share-widget-log.net', 'comment-adbox.com', 'news-outstream.net',
      'audio-ad-insert.io', 'podcast-dai.net', 'gaming-ad-sdk.com', 'play-telemetry.net',
      'iot-diagnostics.io', 'firmware-metrics.net', 'cloud-usage-log.com', 'ping-collector.net',
    ];
    const extra: string[] = [];
    for (const root of roots) {
      extra.push(`0.0.0.0 ${root}`);
      for (const p of prefixes) {
        extra.push(`0.0.0.0 ${p}.${root}`);
      }
    }
    return `${base}\n${extra.join('\n')}`;
  }
  return base;
}

export const INITIAL_GROUPS: GroupRecord[] = [
  {
    id: 0,
    name: 'Default',
    enabled: true,
    description: 'Default Pi-hole group (bit 0 = 0x0001). Protected by tr_group_zero.',
    dateAdded: Math.floor(Date.now() / 1000) - 86400 * 14,
    dateModified: Math.floor(Date.now() / 1000) - 86400 * 14,
  },
  {
    id: 1,
    name: 'Kids Devices',
    enabled: true,
    description: 'Stricter wildcard filtering for tablets & consoles (bit 1 = 0x0002).',
    dateAdded: Math.floor(Date.now() / 1000) - 86400 * 10,
    dateModified: Math.floor(Date.now() / 1000) - 86400 * 2,
  },
  {
    id: 2,
    name: 'IoT & Smart TVs',
    enabled: true,
    description: 'Aggressive ACR & telemetry sinkholing for TVs and smart plugs (bit 2 = 0x0004).',
    dateAdded: Math.floor(Date.now() / 1000) - 86400 * 8,
    dateModified: Math.floor(Date.now() / 1000) - 86400 * 1,
  },
  {
    id: 3,
    name: 'Workstation Bypass',
    enabled: false,
    description: 'Optional unblocked test group (bit 3 = 0x0008).',
    dateAdded: Math.floor(Date.now() / 1000) - 86400 * 5,
    dateModified: Math.floor(Date.now() / 1000) - 86400 * 5,
  },
];

export const INITIAL_ADLISTS: AdlistRecord[] = [
  {
    id: 1,
    address: 'https://raw.githubusercontent.com/StevenBlack/hosts/master/hosts',
    type: 0,
    enabled: true,
    comment: 'StevenBlack Unified Hosts (adware + malware)',
    groups: [0, 1, 2],
    dateAdded: Math.floor(Date.now() / 1000) - 86400 * 14,
    dateUpdated: Math.floor(Date.now() / 1000) - 3600 * 2,
    number: 0,
    invalidDomains: 0,
    abpEntries: 0,
    status: 1,
    builtInKey: 'stevenblack',
  },
  {
    id: 2,
    address: 'https://adguardteam.github.io/AdGuardSDNSFilter/Filters/filter.txt',
    type: 0,
    enabled: true,
    comment: 'AdGuard DNS & Smart TV Telemetry (ABP ||domain^)',
    groups: [0, 2],
    dateAdded: Math.floor(Date.now() / 1000) - 86400 * 9,
    dateUpdated: Math.floor(Date.now() / 1000) - 3600 * 2,
    number: 0,
    invalidDomains: 0,
    abpEntries: 0,
    status: 1,
    builtInKey: 'smarttv_iot',
  },
  {
    id: 3,
    address: 'https://raw.githubusercontent.com/anudeepND/whitelist/master/domains/whitelist.txt',
    type: 1,
    enabled: true,
    comment: 'Antigravity Essential Service Allowlist',
    groups: [0, 1, 2],
    dateAdded: Math.floor(Date.now() / 1000) - 86400 * 7,
    dateUpdated: Math.floor(Date.now() / 1000) - 3600 * 2,
    number: 0,
    invalidDomains: 0,
    abpEntries: 0,
    status: 2,
    builtInKey: 'antigravity_safe',
  },
];

export const INITIAL_DOMAIN_RULES: DomainRule[] = [
  {
    id: 1,
    type: 0,
    domain: 's.youtube.com',
    enabled: true,
    comment: 'Keep YouTube watch history syncing',
    groups: [0],
    dateAdded: Math.floor(Date.now() / 1000) - 86400 * 12,
    dateModified: Math.floor(Date.now() / 1000) - 86400 * 12,
  },
  {
    id: 2,
    type: 1,
    domain: 'telemetry.smartdevice.internal',
    enabled: true,
    comment: 'Manual exact denylist for noisy LAN sensor',
    groups: [0, 2],
    dateAdded: Math.floor(Date.now() / 1000) - 86400 * 6,
    dateModified: Math.floor(Date.now() / 1000) - 86400 * 6,
  },
  {
    id: 3,
    type: 3,
    domain: 'tiktokv.com',
    enabled: true,
    comment: 'Suffix wildcard deny for Kids Devices group',
    groups: [1],
    dateAdded: Math.floor(Date.now() / 1000) - 86400 * 4,
    dateModified: Math.floor(Date.now() / 1000) - 86400 * 4,
  },
  {
    id: 4,
    type: 3,
    domain: 'samsungacr.com',
    enabled: true,
    comment: 'Block all Smart TV ACR subdomains via suffix walk',
    groups: [0, 2],
    dateAdded: Math.floor(Date.now() / 1000) - 86400 * 3,
    dateModified: Math.floor(Date.now() / 1000) - 86400 * 3,
  },
  {
    id: 5,
    type: 2,
    domain: 'githubusercontent.com',
    enabled: true,
    comment: 'Allow GitHub raw assets for ESP32 Gravity updates',
    groups: [],
    dateAdded: Math.floor(Date.now() / 1000) - 86400 * 2,
    dateModified: Math.floor(Date.now() / 1000) - 86400 * 2,
  },
];

export const INITIAL_CLIENTS: ClientRecord[] = [
  {
    id: 1,
    ip: '192.168.1.10',
    hostname: 'macbook-pro.lan',
    mac: 'A4:83:E7:21:9B:04',
    comment: 'Primary developer workstation',
    groups: [0],
    queries: 0,
    dateAdded: Math.floor(Date.now() / 1000) - 86400 * 14,
  },
  {
    id: 2,
    ip: '192.168.1.22',
    hostname: 'livingroom-tv.lan',
    mac: 'BC:7E:8B:44:10:C2',
    comment: 'Samsung 4K Smart TV',
    groups: [0, 2],
    queries: 0,
    dateAdded: Math.floor(Date.now() / 1000) - 86400 * 12,
  },
  {
    id: 3,
    ip: '192.168.1.35',
    hostname: 'kids-ipad.lan',
    mac: 'D0:81:7A:90:E1:55',
    comment: 'Kids iPad Air',
    groups: [0, 1],
    queries: 0,
    dateAdded: Math.floor(Date.now() / 1000) - 86400 * 10,
  },
  {
    id: 4,
    ip: '192.168.1.48',
    hostname: 'homeassistant.lan',
    mac: 'E4:5F:01:6C:3A:19',
    comment: 'Home automation controller',
    groups: [0, 2],
    queries: 0,
    dateAdded: Math.floor(Date.now() / 1000) - 86400 * 9,
  },
  {
    id: 5,
    ip: '192.168.1.60',
    hostname: 'pixel-9.lan',
    mac: '3C:28:6D:14:F8:71',
    comment: 'Mobile phone',
    groups: [0],
    queries: 0,
    dateAdded: Math.floor(Date.now() / 1000) - 86400 * 6,
  },
];

export const INITIAL_LOCAL_DNS: LocalDnsRecord[] = [
  { id: 1, domain: 'pi.hole', ip: '192.168.1.2' },
  { id: 2, domain: 'esp32-hole.lan', ip: '192.168.1.2' },
  { id: 3, domain: 'homeassistant.lan', ip: '192.168.1.48' },
  { id: 4, domain: 'nas.lan', ip: '192.168.1.5' },
];

export const INITIAL_CNAMES: CnameRecord[] = [
  { id: 1, domain: 'dns.lan', target: 'pi.hole' },
  { id: 2, domain: 'storage.lan', target: 'nas.lan' },
];

export const SAMPLE_TRAFFIC_DOMAINS: Array<{ domain: string; type: 'A' | 'AAAA' | 'HTTPS'; clientIp: string }> = [
  { domain: 'github.com', type: 'A', clientIp: '192.168.1.10' },
  { domain: 'api.github.com', type: 'HTTPS', clientIp: '192.168.1.10' },
  { domain: 'googleads.g.doubleclick.net', type: 'A', clientIp: '192.168.1.10' },
  { domain: 'pagead2.googlesyndication.com', type: 'HTTPS', clientIp: '192.168.1.60' },
  { domain: 'lcprd1.samsungcloudsolution.net', type: 'A', clientIp: '192.168.1.22' },
  { domain: 'us-east.samsungacr.com', type: 'A', clientIp: '192.168.1.22' },
  { domain: 'scribe.logs.roku.com', type: 'A', clientIp: '192.168.1.22' },
  { domain: 'log-va.tiktokv.com', type: 'HTTPS', clientIp: '192.168.1.35' },
  { domain: 'cdn.cloudflare.net', type: 'AAAA', clientIp: '192.168.1.10' },
  { domain: 'www.wikipedia.org', type: 'A', clientIp: '192.168.1.35' },
  { domain: 's.youtube.com', type: 'HTTPS', clientIp: '192.168.1.35' },
  { domain: 'pixel.facebook.com', type: 'A', clientIp: '192.168.1.60' },
  { domain: 'app-measurement.com', type: 'A', clientIp: '192.168.1.60' },
  { domain: 'api.segment.io', type: 'HTTPS', clientIp: '192.168.1.10' },
  { domain: 'homeassistant.lan', type: 'A', clientIp: '192.168.1.48' },
  { domain: 'a1.tuyaus.com', type: 'A', clientIp: '192.168.1.48' },
  { domain: 'telemetry.microsoft.com', type: 'A', clientIp: '192.168.1.10' },
  { domain: 'news.ycombinator.com', type: 'A', clientIp: '192.168.1.10' },
  { domain: 'registry.npmjs.org', type: 'A', clientIp: '192.168.1.10' },
  { domain: 'pi.hole', type: 'A', clientIp: '192.168.1.10' },
  { domain: 'trc.taboola.com', type: 'A', clientIp: '192.168.1.60' },
  { domain: 'browser.events.data.microsoft.com', type: 'AAAA', clientIp: '192.168.1.10' },
  { domain: 'docs.espressif.com', type: 'A', clientIp: '192.168.1.10' },
  { domain: 'fastlane.rubiconproject.com', type: 'A', clientIp: '192.168.1.60' },
];
