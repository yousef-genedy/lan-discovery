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

// ---------------------------------------------------------------------------
// CLI argument parsing (no external dependency)
// ---------------------------------------------------------------------------

function parseArgs(): HostArgs {
  const args = process.argv.slice(2);
  const envPort = Number(process.env.JOPLIN_DISCOVERY_PORT);

  let port = Number.isInteger(envPort) && envPort > 0 && envPort < 65536 ? envPort : 2080;
  let name = process.env.JOPLIN_DISCOVERY_NAME || `Joplin Host (${os.hostname()})`;
  let serviceType = normalizeServiceType(process.env.JOPLIN_DISCOVERY_SERVICE_TYPE || 'joplin-sync');
  let instanceId = process.env.JOPLIN_DISCOVERY_INSTANCE_ID || randomUUID();
  let disableIPv6 = parseBool(process.env.JOPLIN_DISCOVERY_IPV4_ONLY);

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
    }
  }

  return { port, name, serviceType, instanceId, disableIPv6 };
}

// ---------------------------------------------------------------------------
// Main
// ---------------------------------------------------------------------------

function main() {
  const { port, name, serviceType, instanceId, disableIPv6 } = parseArgs();
  const bonjour = new Bonjour();

  const service = bonjour.publish({
    name,
    type: serviceType,
    port,
    protocol: 'tcp',
    disableIPv6,
    txt: {
      version: '1',
      instanceId,
      app: 'joplin',
      mode: 'host',
    },
  });

  service.on('up', () => {
    console.log('\n[host] Service advertised successfully');
    console.log('------------------------------------------');
    console.log(`  Name        : ${name}`);
    console.log(`  Type        : _${serviceType}._tcp.local`);
    console.log(`  Port        : ${port}`);
    console.log(`  Instance ID : ${instanceId}`);
    console.log(`  Hostname    : ${os.hostname()}`);
    console.log(`  IPv6        : ${disableIPv6 ? 'disabled (IPv4-only mode)' : 'enabled (default)'}`);
    console.log('  TXT record  :');
    console.log('    version   = 1');
    console.log(`    instanceId= ${instanceId}`);
    console.log('    app       = joplin');
    console.log('    mode      = host');
    console.log('------------------------------------------');
    console.log('\n[host] Advertising on LAN. Press Ctrl+C to stop.\n');
  });

  service.on('error', (err: Error) => {
    console.error('[host] Service error:', err.message);
  });

  // ---------------------------------------------------------------------------
  // Graceful shutdown
  // ---------------------------------------------------------------------------

  function shutdown(signal: string) {
    console.log(`\n[host] Received ${signal}. Unpublishing service and shutting down…`);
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
