/**
 * browse.ts — Joplin LAN Discovery Spike: Browse Mode
 *
 * Continuously scans the local network for _joplin-sync._tcp services.
 * Logs every service that appears or disappears with full metadata.
 * Run with: npm run browse
 */

import Bonjour, { Service } from 'bonjour-service';

type BrowseArgs = {
  serviceType: string;
  ipv4Only: boolean;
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

function parseArgs(): BrowseArgs {
  const args = process.argv.slice(2);
  let serviceType = normalizeServiceType(process.env.JOPLIN_DISCOVERY_SERVICE_TYPE || 'joplin-sync');
  let ipv4Only = parseBool(process.env.JOPLIN_DISCOVERY_IPV4_ONLY);

  for (let i = 0; i < args.length; i++) {
    if (args[i] === '--service-type' && args[i + 1]) {
      serviceType = normalizeServiceType(args[i + 1]);
      i++;
    } else if (args[i] === '--ipv4-only') {
      ipv4Only = true;
    }
  }

  return { serviceType, ipv4Only };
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
    `  Address  : ${addresses}`,
    `  Port     : ${svc.port}`,
    `  Type     : _${svc.type}._${svc.protocol}.local`,
    `  TXT      :`,
    formatTxt(svc.txt),
  ].join('\n');
}

// ---------------------------------------------------------------------------
// Main
// ---------------------------------------------------------------------------

function main() {
  const { serviceType, ipv4Only } = parseArgs();
  const bonjour = new Bonjour();
  const activeServices = new Map<string, Service>();

  console.log('\n[browse] Joplin LAN Discovery - Browse Mode');
  console.log('------------------------------------------');
  console.log(`  Scanning for _${serviceType}._tcp.local services...`);
  console.log(`  Address mode: ${ipv4Only ? 'IPv4 only' : 'IPv4 + IPv6'}`);
  console.log('  Press Ctrl+C to stop.\n');

  const browser = bonjour.find({ type: serviceType });

  browser.on('up', (svc: Service) => {
    const serviceId = getServiceId(svc);
    activeServices.set(serviceId, svc);

    console.log(`[${timestamp()}] [browse] SERVICE FOUND (${serviceId})`);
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

  // Trigger an initial query immediately so we don't wait for the next multicast interval.
  browser.update();

  // ---------------------------------------------------------------------------
  // Graceful shutdown
  // ---------------------------------------------------------------------------

  function shutdown(signal: string) {
    console.log(`\n[browse] Received ${signal}. Stopping browser…`);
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
