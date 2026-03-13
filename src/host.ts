/**
 * host.ts — Joplin LAN Discovery Spike: Host Mode
 *
 * Advertises a _joplin-sync._tcp service on the local network using mDNS.
 * Run with: npm run host
 *           npm run host -- --port 2080 --name "My Joplin Host"
 */

import Bonjour from 'bonjour-service';
import { randomUUID } from 'crypto';
import * as os from 'os';

type HostArgs = {
  port: number;
  name: string;
  serviceType: string;
  instanceId: string;
  disableIPv6: boolean;
  hostTarget?: string;
};

function parseBool(value: string | undefined): boolean {
  if (!value) return false;
  return ['1', 'true', 'yes', 'on'].includes(value.toLowerCase());
}

function normalizeServiceType(raw: string): string {
  // Accept `joplin-sync`, `_joplin-sync._tcp`, or `_joplin-sync._tcp.local`.
  return raw
    .trim()
    .replace(/^_/, '')
    .replace(/\._(?:tcp|udp)(?:\.local)?\.?$/i, '')
    .replace(/\.$/, '');
}

function normalizeHostTarget(raw: string): string {
  const trimmed = raw.trim();
  if (!trimmed) return '';
  return trimmed.endsWith('.local') ? trimmed : `${trimmed}.local`;
}

function defaultServiceNameFromHostname(): string {
  // Keep name human-readable; DNS target is controlled separately by hostTarget.
  return os.hostname().replace(/\.local$/i, '');
}

// ---------------------------------------------------------------------------
// CLI argument parsing (no external dependency)
// ---------------------------------------------------------------------------

function parseArgs(): HostArgs {
  const args = process.argv.slice(2);
  const envPort = Number(process.env.JOPLIN_DISCOVERY_PORT);

  let port = Number.isInteger(envPort) && envPort > 0 && envPort < 65536 ? envPort : 2080;
  let name = process.env.JOPLIN_DISCOVERY_NAME || `Joplin Host (${defaultServiceNameFromHostname()})`;
  let serviceType = normalizeServiceType(process.env.JOPLIN_DISCOVERY_SERVICE_TYPE || 'joplin-sync');
  let instanceId = process.env.JOPLIN_DISCOVERY_INSTANCE_ID || randomUUID();
  let disableIPv6 = parseBool(process.env.JOPLIN_DISCOVERY_IPV4_ONLY);
  let hostTarget = process.env.JOPLIN_DISCOVERY_HOST_TARGET
    ? normalizeHostTarget(process.env.JOPLIN_DISCOVERY_HOST_TARGET)
    : undefined;

  for (let i = 0; i < args.length; i++) {
    if (args[i] === '--port' && args[i + 1]) {
      const parsed = parseInt(args[i + 1], 10);
      if (!Number.isNaN(parsed) && parsed > 0 && parsed < 65536) {
        port = parsed;
      } else {
        console.error(`[host] Invalid port "${args[i + 1]}", using ${port}`);
      }
      i++;
    } else if (args[i] === '--name' && args[i + 1]) {
      name = args[i + 1];
      i++;
    } else if (args[i] === '--service-type' && args[i + 1]) {
      serviceType = normalizeServiceType(args[i + 1]);
      i++;
    } else if (args[i] === '--instance-id' && args[i + 1]) {
      instanceId = args[i + 1];
      i++;
    } else if (args[i] === '--ipv4-only') {
      disableIPv6 = true;
    } else if (args[i] === '--host-target' && args[i + 1]) {
      hostTarget = normalizeHostTarget(args[i + 1]);
      i++;
    }
  }

  return { port, name, serviceType, instanceId, disableIPv6, hostTarget };
}

type NetworkAddressInfo = {
  interface: string;
  family: string;
  address: string;
  netmask: string;
  internal: boolean;
};

function listNetworkAddresses(): NetworkAddressInfo[] {
  const interfaces = os.networkInterfaces();
  const output: NetworkAddressInfo[] = [];

  for (const [ifName, addresses] of Object.entries(interfaces)) {
    if (!addresses) continue;
    for (const addr of addresses) {
      output.push({
        interface: ifName,
        family: addr.family,
        address: addr.address,
        netmask: addr.netmask,
        internal: addr.internal,
      });
    }
  }

  return output;
}

function formatNetworkAddresses(): string {
  const addresses = listNetworkAddresses().filter((addr) => !addr.internal);
  if (addresses.length === 0) return '  (no non-internal interfaces detected)';

  return addresses
    .map((addr) => `  - ${addr.interface}: ${addr.family} ${addr.address} (netmask ${addr.netmask})`)
    .join('\n');
}

// ---------------------------------------------------------------------------
// Main
// ---------------------------------------------------------------------------

function main() {
  const { port, name, serviceType, instanceId, disableIPv6, hostTarget } = parseArgs();
  const bonjour = new Bonjour();
  const txtRecord = {
    version: '1',
    instanceId,
    app: 'joplin',
    mode: 'host',
  };

  console.log('\n[host] Joplin LAN Discovery - Host Mode');
  console.log('------------------------------------------');
  console.log(`  Startup time : ${new Date().toISOString()}`);
  console.log(`  Service type : _${serviceType}._tcp.local`);
  console.log(`  Name         : ${name}`);
  console.log(`  Port         : ${port}`);
  console.log(`  Instance ID  : ${instanceId}`);
  console.log(`  IPv6         : ${disableIPv6 ? 'disabled (IPv4-only mode)' : 'enabled (default)'}`);
  console.log(`  Host target  : ${hostTarget || '(auto by bonjour-service)'}`);
  console.log(`  Hostname     : ${os.hostname()}`);
  console.log('  Interfaces   :');
  console.log(formatNetworkAddresses());
  console.log('------------------------------------------');

  const service = bonjour.publish({
    name,
    type: serviceType,
    port,
    protocol: 'tcp',
    disableIPv6,
    host: hostTarget,
    txt: txtRecord,
  });

  let isAdvertised = false;
  const startupWarningTimer = setTimeout(() => {
    if (!isAdvertised) {
      console.warn('[host] Warning: publish("up") not observed yet. This can happen with blocked multicast, wrong interface, VPN, or AP isolation.');
    }
  }, 8000);

  service.on('up', () => {
    isAdvertised = true;
    clearTimeout(startupWarningTimer);

    console.log('\n[host] Service advertised successfully');
    console.log('------------------------------------------');
    console.log(`  Name        : ${name}`);
    console.log(`  Type        : _${serviceType}._tcp.local`);
    console.log(`  Port        : ${port}`);
    console.log(`  Instance ID : ${instanceId}`);
    console.log(`  Host target : ${hostTarget || '(auto by bonjour-service)'}`);
    console.log(`  Hostname    : ${os.hostname()}`);
    console.log(`  IPv6        : ${disableIPv6 ? 'disabled (IPv4-only mode)' : 'enabled (default)'}`);
    console.log('  TXT record  :');
    console.log('    version   = 1');
    console.log(`    instanceId= ${instanceId}`);
    console.log('    app       = joplin');
    console.log('    mode      = host');
    console.log('  Raw publish :');
    console.log(`    ${JSON.stringify({
      name,
      type: serviceType,
      protocol: 'tcp',
      port,
      disableIPv6,
      host: hostTarget,
      txt: txtRecord,
    })}`);
    console.log('------------------------------------------');
    console.log('\n[host] Advertising on LAN. Press Ctrl+C to stop.\n');
  });

  service.on('error', (err: Error & { code?: string }) => {
    clearTimeout(startupWarningTimer);
    console.error('[host] Service error event received');
    console.error(`  message: ${err.message}`);
    if (err.code) console.error(`  code   : ${err.code}`);
    if (err.stack) console.error(`  stack  : ${err.stack}`);
  });

  // ---------------------------------------------------------------------------
  // Graceful shutdown
  // ---------------------------------------------------------------------------

  function shutdown(signal: string) {
    clearTimeout(startupWarningTimer);
    console.log(`\n[host] Received ${signal}. Unpublishing service and shutting down...`);
    bonjour.unpublishAll(() => {
      bonjour.destroy(() => {
        console.log('[host] Done. Goodbye.');
        process.exit(0);
      });
    });
  }

  process.on('SIGINT', () => shutdown('SIGINT'));
  process.on('SIGTERM', () => shutdown('SIGTERM'));
}

main();
