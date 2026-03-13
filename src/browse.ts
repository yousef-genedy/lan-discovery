/**
 * browse.ts — Joplin LAN Discovery Spike: Browse Mode
 *
 * Continuously scans the local network for _joplin-sync._tcp services.
 * Logs every service that appears or disappears with full metadata.
 * Run with: npm run browse
 */

import Bonjour, { Service } from 'bonjour-service';
import * as os from 'os';

type BrowseArgs = {
  serviceType: string;
  ipv4Only: boolean;
  queryIntervalMs: number;
  startupGraceMs: number;
};

function parseBool(value: string | undefined): boolean {
  if (!value) return false;
  return ['1', 'true', 'yes', 'on'].includes(value.toLowerCase());
}

function normalizeServiceType(raw: string): string {
  return raw
    .trim()
    .replace(/^_/, '')
    .replace(/\._(?:tcp|udp)(?:\.local)?\.?$/i, '')
    .replace(/\.$/, '');
}

function parseIntInRange(raw: string | undefined, fallback: number, min: number, max: number): number {
  const parsed = Number(raw);
  if (!Number.isInteger(parsed) || parsed < min || parsed > max) {
    return fallback;
  }
  return parsed;
}

function parseArgs(): BrowseArgs {
  const args = process.argv.slice(2);
  let serviceType = normalizeServiceType(process.env.JOPLIN_DISCOVERY_SERVICE_TYPE || 'joplin-sync');
  let ipv4Only = parseBool(process.env.JOPLIN_DISCOVERY_IPV4_ONLY);
  let queryIntervalMs = parseIntInRange(process.env.JOPLIN_DISCOVERY_QUERY_INTERVAL_MS, 5000, 1000, 60000);
  let startupGraceMs = parseIntInRange(process.env.JOPLIN_DISCOVERY_STARTUP_GRACE_MS, 12000, 3000, 120000);

  for (let i = 0; i < args.length; i++) {
    if (args[i] === '--service-type' && args[i + 1]) {
      serviceType = normalizeServiceType(args[i + 1]);
      i++;
    } else if (args[i] === '--ipv4-only') {
      ipv4Only = true;
    } else if (args[i] === '--query-interval-ms' && args[i + 1]) {
      queryIntervalMs = parseIntInRange(args[i + 1], queryIntervalMs, 1000, 60000);
      i++;
    } else if (args[i] === '--startup-grace-ms' && args[i + 1]) {
      startupGraceMs = parseIntInRange(args[i + 1], startupGraceMs, 3000, 120000);
      i++;
    }
  }

  return { serviceType, ipv4Only, queryIntervalMs, startupGraceMs };
}

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

function timestamp(): string {
  return new Date().toISOString();
}

function getServiceId(svc: Service): string {
  const txt = (svc.txt || {}) as Record<string, unknown>;
  const instanceId = typeof txt.instanceId === 'string' ? txt.instanceId : '';
  if (instanceId) {
    return `instance:${instanceId}`;
  }
  return `fallback:${svc.fqdn || `${svc.name}:${svc.host}:${svc.port}`}`;
}

function pickAddresses(svc: Service, ipv4Only: boolean): string[] {
  const addresses = svc.addresses || [];
  if (!ipv4Only) return addresses;
  return addresses.filter((address) => /^\d+\.\d+\.\d+\.\d+$/.test(address));
}

function formatTxt(txt?: unknown): string {
  if (!txt || typeof txt !== 'object') return '      (none)';
  const entries = Object.entries(txt as Record<string, unknown>);
  if (entries.length === 0) return '      (none)';
  return entries
    .map(([k, v]) => `      ${k} = ${String(v)}`)
    .join('\n');
}

function formatService(svc: Service, ipv4Only: boolean): string {
  const selectedAddresses = pickAddresses(svc, ipv4Only);
  const addresses = selectedAddresses.length > 0
    ? selectedAddresses.join(', ')
    : svc.referer?.address ?? '(unknown)';

  return [
    `  Name     : ${svc.name}`,
    `  Host     : ${svc.host}`,
    `  FQDN     : ${svc.fqdn || '(unknown)'}`,
    `  Address  : ${addresses}`,
    `  Port     : ${svc.port}`,
    `  Type     : _${svc.type}._${svc.protocol}.local`,
    `  Referer  : ${svc.referer?.address || '(unknown)'}:${svc.referer?.port || '(unknown)'}`,
    `  TXT      :`,
    formatTxt(svc.txt),
  ].join('\n');
}

function formatNetworkAddresses(): string {
  const interfaces = os.networkInterfaces();
  const lines: string[] = [];

  for (const [name, addresses] of Object.entries(interfaces)) {
    if (!addresses) continue;
    for (const addr of addresses) {
      if (addr.internal) continue;
      lines.push(`  - ${name}: ${addr.family} ${addr.address} (netmask ${addr.netmask})`);
    }
  }

  return lines.length > 0 ? lines.join('\n') : '  (no non-internal interfaces detected)';
}

// ---------------------------------------------------------------------------
// Main
// ---------------------------------------------------------------------------

function main() {
  const { serviceType, ipv4Only, queryIntervalMs, startupGraceMs } = parseArgs();
  const bonjour = new Bonjour();
  const activeServices = new Map<string, Service>();

  console.log('\n[browse] Joplin LAN Discovery - Browse Mode');
  console.log('------------------------------------------');
  console.log(`  Startup time : ${timestamp()}`);
  console.log(`  Scanning for : _${serviceType}._tcp.local`);
  console.log(`  Address mode : ${ipv4Only ? 'IPv4 only' : 'IPv4 + IPv6'}`);
  console.log(`  Re-query     : every ${queryIntervalMs} ms`);
  console.log(`  Grace timer  : ${startupGraceMs} ms`);
  console.log('  Interfaces   :');
  console.log(formatNetworkAddresses());
  console.log('  Press Ctrl+C to stop.\n');

  const browser = bonjour.find({ type: serviceType, protocol: 'tcp' });

  browser.on('up', (svc: Service) => {
    const serviceId = getServiceId(svc);
    const wasKnown = activeServices.has(serviceId);
    activeServices.set(serviceId, svc);

    console.log(`[${timestamp()}] [browse] ${wasKnown ? 'SERVICE UPDATED' : 'SERVICE FOUND'} (${serviceId})`);
    console.log('------------------------------------------');
    console.log(formatService(svc, ipv4Only));
    console.log(`  Active   : ${activeServices.size}`);
    console.log('------------------------------------------\n');
  });

  browser.on('down', (svc: Service) => {
    const serviceId = getServiceId(svc);
    activeServices.delete(serviceId);

    console.log(`[${timestamp()}] [browse] SERVICE LOST (${serviceId})`);
    console.log('------------------------------------------');
    console.log(`  Name     : ${svc.name}`);
    console.log(`  Host     : ${svc.host}`);
    console.log(`  Port     : ${svc.port}`);
    console.log(`  Active   : ${activeServices.size}`);
    console.log('------------------------------------------\n');
  });

  browser.on('error', (err: Error & { code?: string }) => {
    console.error(`[${timestamp()}] [browse] Browser error event`);
    console.error(`  message: ${err.message}`);
    if (err.code) console.error(`  code   : ${err.code}`);
    if (err.stack) console.error(`  stack  : ${err.stack}`);
  });

  browser.update();

  const rescanTimer = setInterval(() => {
    console.log(`[${timestamp()}] [browse] Triggering active mDNS query (known services: ${activeServices.size})`);
    browser.update();
  }, queryIntervalMs);

  const startupHintTimer = setTimeout(() => {
    if (activeServices.size === 0) {
      console.warn(`[${timestamp()}] [browse] No services discovered yet.`);
      console.warn('  Hint: verify same subnet, VPN off, AP isolation off, and UDP 5353 multicast allowed on both machines.');
    }
  }, startupGraceMs);

  // ---------------------------------------------------------------------------
  // Graceful shutdown
  // ---------------------------------------------------------------------------

  function shutdown(signal: string) {
    clearInterval(rescanTimer);
    clearTimeout(startupHintTimer);
    console.log(`\n[browse] Received ${signal}. Stopping browser...`);
    browser.stop();
    bonjour.destroy(() => {
      console.log('[browse] Done. Goodbye.');
      process.exit(0);
    });
  }

  process.on('SIGINT', () => shutdown('SIGINT'));
  process.on('SIGTERM', () => shutdown('SIGTERM'));
}

main();
