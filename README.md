# LAN Discovery

A minimal mDNS LAN discovery spike with host and browse CLI modes.

This is a standalone feasibility spike for a future Joplin LAN Sync feature.
It is **not** the main Joplin implementation — no sync logic, no note logic, just discovery.

---

## What it does

| Mode       | Command          | Description                                                               |
|------------|------------------|---------------------------------------------------------------------------|
| **Host**   | `npm run host`   | Advertises a `_joplin-sync._tcp.local` service on the LAN via mDNS        |
| **Browse** | `npm run browse` | Scans the LAN continuously and logs every host that appears or disappears |

### Advertised service metadata

```
Service type : _joplin-sync._tcp.local
TXT record   : version=1, instanceId=<random-uuid>, app=joplin, mode=host
```

---

## Requirements

- **Node.js** >= 18 (uses `crypto.randomUUID` and ESM-compatible CommonJS)
- **npm** ≥ 8
- Both devices must be on the **same Wi-Fi / LAN** subnet
- macOS: built-in mDNS stack via `mDNSResponder`
- Linux: UDP multicast must be allowed; `avahi-daemon` is optional for this Node-based approach but useful as an OS-level verifier (`avahi-browse`)
- Windows: works out of the box; Windows Firewall may block multicast on first run - allow it when prompted

---

## Installation

```bash
git clone <repo-url>
cd discovery
npm install
```

---

## Running

### Host mode (advertise)

```bash
npm run host
```

With options:

```bash
npm run host -- --port 2080 --name "My Joplin Host"
npm run host -- --service-type joplin-sync --instance-id demo-001
npm run host -- --host-target my-host.local
npm run host:ipv4 -- --name "My IPv4 Host"
```

| Flag             | Default                        | Description                                               |
|------------------|--------------------------------|-----------------------------------------------------------|
| `--port`         | `2080`                         | Port to advertise                                         |
| `--name`         | `Joplin Host (<hostname>)`     | Service display name                                      |
| `--service-type` | `joplin-sync`                  | Service type (also accepts `_joplin-sync._tcp.local`)     |
| `--instance-id`  | random UUID each run           | Stable service instance ID                                |
| `--host-target`  | auto (bonjour-service default) | Optional SRV hostname override (advanced troubleshooting) |
| `--ipv4-only`    | off                            | Disable IPv6 advertisement                                |

**Example output:**

```
✅  Service advertised successfully
──────────────────────────────────────────
  Name        : Joplin Host (macbook-pro.local)
  Type        : _joplin-sync._tcp.local
  Port        : 2080
  Instance ID : 3f2a1b4c-8e9d-4c2f-a1b2-7e3d5f6a8b9c
  Hostname    : macbook-pro.local
  TXT record  :
    version   = 1
    instanceId= 3f2a1b4c-8e9d-4c2f-a1b2-7e3d5f6a8b9c
    app       = joplin
    mode      = host
──────────────────────────────────────────

👂  Advertising on LAN. Press Ctrl+C to stop.
```

### Browse mode (discover)

```bash
npm run browse
```

With options:

```bash
npm run browse -- --service-type joplin-sync
npm run browse:ipv4
npm run browse -- --query-interval-ms 3000 --startup-grace-ms 15000
```

| Flag | Default | Description |
|------|---------|-------------|
| `--service-type` | `joplin-sync` | Service type to browse |
| `--ipv4-only` | off | Show IPv4 addresses only |
| `--query-interval-ms` | `5000` | Actively send browse query every N ms |
| `--startup-grace-ms` | `12000` | Print troubleshooting hint if nothing discovered after N ms |

Environment variables are also supported:
- `JOPLIN_DISCOVERY_SERVICE_TYPE`
- `JOPLIN_DISCOVERY_IPV4_ONLY=1`
- `JOPLIN_DISCOVERY_QUERY_INTERVAL_MS=5000` (browse)
- `JOPLIN_DISCOVERY_STARTUP_GRACE_MS=12000` (browse)
- `JOPLIN_DISCOVERY_PORT` (host)
- `JOPLIN_DISCOVERY_NAME` (host)
- `JOPLIN_DISCOVERY_INSTANCE_ID` (host)
- `JOPLIN_DISCOVERY_HOST_TARGET` (host)

**Example output:**

```
🔍  Joplin LAN Discovery — Browse Mode
──────────────────────────────────────────
  Scanning for _joplin-sync._tcp.local services…
  Press Ctrl+C to stop.

[2026-03-12T17:15:42.123Z] 🟢  SERVICE FOUND
──────────────────────────────────────────
  Name     : Joplin Host (macbook-pro.local)
  Host     : macbook-pro.local
  Address  : 192.168.1.42
  Port     : 2080
  Type     : _joplin-sync._tcp.local
  TXT      :
      version    = 1
      instanceId = 3f2a1b4c-8e9d-4c2f-a1b2-7e3d5f6a8b9c
      app        = joplin
      mode       = host
──────────────────────────────────────────

[2026-03-12T17:16:10.456Z] 🔴  SERVICE LOST
──────────────────────────────────────────
  Name     : Joplin Host (macbook-pro.local)
  Host     : macbook-pro.local
  Port     : 2080
──────────────────────────────────────────
```

---

## Build (optional)

Compile TypeScript to `dist/` and run the compiled JS:

```bash
npm run build
npm run host:built
npm run browse:built
```

---

## Testing

For a dedicated Linux + macOS two-machine runbook, see:
- `docs/LINUX_MACOS_TEST.md`

### Test on a single machine (two terminals)

Open **Terminal 1** and start the host:

```bash
npm run host
```

Open **Terminal 2** and start the browser:

```bash
npm run browse
```

You should see the host appear in Terminal 2 within a few seconds.
Stop the host with `Ctrl+C` — Terminal 2 should log the service as lost shortly after
(mDNS goodbye packets are sent on clean shutdown; if the process is killed forcibly,
the browser detects the loss after the TTL expires — typically ~5 seconds).

---

### Test across two machines on the same Wi-Fi / LAN

**Machine A** (host, recommended first pass):

```bash
npm run host -- --name "Machine A" --ipv4-only
```

**Machine B** (browser, recommended first pass):

```bash
npm run browse -- --ipv4-only --query-interval-ms 3000
```

Machine B should log `SERVICE FOUND` (or `SERVICE UPDATED`) within a few seconds.
If not, keep both running for at least 20-30 seconds while checking packet capture in troubleshooting.

---

## Troubleshooting

### Service not discovered across two machines

1. **Same subnet?** Both machines must be on the same physical network segment.
   mDNS uses link-local multicast (`224.0.0.251`, port `5353`) and does not cross routers.

2. **Firewall blocking multicast?**
   - **macOS**: System Settings → Network → Firewall — ensure Node.js is not blocked.
   - **Linux**: `sudo ufw allow 5353/udp`
   - **Windows**: Allow Node.js in Windows Defender Firewall when prompted, or run:
     ```powershell
     netsh advfirewall firewall add rule name="mDNS" protocol=UDP dir=in localport=5353 action=allow
     ```

3. **AP isolation / client isolation enabled?**
   Some Wi-Fi routers and access points block multicast between wireless clients
   (common on public Wi-Fi or guest networks). Check your router's wireless settings
   and disable "AP isolation" or "client isolation".

4. **VPN active?**
   VPNs often route all traffic through a tunnel and suppress local multicast.
   Disconnect the VPN and try again.

5. **Multiple network interfaces?**
   If the machine has both Wi-Fi and Ethernet active, `bonjour-service` may bind to
   the wrong interface. Disconnect the unused interface and retry.

6. **Linux: avahi-daemon check (optional but useful)?**
   This project uses Node.js sockets (`bonjour-service`) and does not require Avahi.
   Still, Avahi tools can help verify your LAN publishes/queries:
   - install tools: `sudo apt install avahi-utils`
   - browse all mDNS services: `avahi-browse -art`

7. **Slow discovery or no events for >10s?**
   mDNS is multicast and may be dropped on noisy networks.
   Use active re-query mode in browser:
   - `npm run browse -- --query-interval-ms 3000`
   - optionally force IPv4: `npm run browse -- --ipv4-only --query-interval-ms 3000`

## Optional packet capture (most decisive check)

Linux:

```bash
sudo tcpdump -n -i any udp port 5353
```

macOS (replace `en0` if needed):

```bash
sudo tcpdump -n -i en0 udp port 5353
```

You should see packets to `224.0.0.251:5353` while host and browse are running.

---

## Library

Uses [`bonjour-service`](https://github.com/nicholasgasior/bonjour-service) — a pure-JS,
zero-native-dependency mDNS implementation for Node.js. No build tools or native bindings required.
