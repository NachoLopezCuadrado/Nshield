const path = require('path');
const { runCmd, runSudo, SHELL_ENV } = require('./helpers');
const { shq, isSafeAppPath } = require('./shell-safe');
const { runPrivileged } = require('./privileged');

const FW = '/usr/libexec/ApplicationFirewall/socketfilterfw';

// Well-known ports considered low-risk
const WELL_KNOWN_PORTS = new Set([22, 53, 80, 443, 993, 995, 5000, 7000, 8080]);

// ─── IPC: FIREWALL ───
function registerFirewallHandlers(ipcMain, app) {

  // ─── 1. Firewall Status ───
  ipcMain.handle('firewall:status', async () => {
    try {
      // Global state
      const globalRaw = runCmd(`${FW} --getglobalstate`);
      const enabled = /enabled/i.test(globalRaw);

      // Stealth mode
      const stealthRaw = runCmd(`${FW} --getstealthmode`);
      const stealthMode = /enabled|on/i.test(stealthRaw) && !/disabled|off/i.test(stealthRaw);

      // Block all
      const blockAllRaw = runCmd(`${FW} --getblockall`);
      const blockAll = /enabled|on/i.test(blockAllRaw) && !/disabled|off/i.test(blockAllRaw);

      // List apps
      const appsRaw = runCmd(`${FW} --listapps`);
      const apps = [];
      const lines = appsRaw.split('\n');
      for (let i = 0; i < lines.length; i++) {
        const line = lines[i].trim();
        // App paths start with / or are indented paths
        if (line.startsWith('/') || line.match(/^[A-Z]:\\/)) {
          const appPath = line;
          const name = path.basename(appPath);
          // Next line usually contains the allow/block status
          const statusLine = (lines[i + 1] || '').trim().toLowerCase();
          const allowed = statusLine.includes('allow');
          apps.push({ path: appPath, name, allowed });
          i++; // skip the status line
        }
      }

      // Score: 40 for firewall on + 30 for stealth + 30 for blockAll
      const score = (enabled ? 40 : 0) + (stealthMode ? 30 : 0) + (blockAll ? 30 : 0);

      return { enabled, stealthMode, blockAll, apps, score };
    } catch (e) {
      return { error: e.message };
    }
  });

  // ─── 2. Toggle Firewall ───
  ipcMain.handle('firewall:toggle', async (_, enable) => {
    try {
      // Turning ON is whitelisted (no prompt in passwordless mode); OFF always asks.
      let success;
      if (enable) {
        success = (await runPrivileged(['firewall-on'])).success;
      } else {
        success = !runSudo(`${FW} --setglobalstate off`).startsWith('ERROR');
      }
      return { success, enabled: enable && success };
    } catch (e) {
      return { success: false, error: e.message };
    }
  });

  // ─── 3. Stealth Mode ───
  ipcMain.handle('firewall:stealth', async (_, enable) => {
    try {
      let success;
      if (enable) {
        success = (await runPrivileged(['stealth-on'])).success;
      } else {
        success = !runSudo(`${FW} --setstealthmode off`).startsWith('ERROR');
      }
      return { success, enabled: enable && success };
    } catch (e) {
      return { success: false, error: e.message };
    }
  });

  // ─── 4. Block All Incoming ───
  ipcMain.handle('firewall:blockall', async (_, enable) => {
    try {
      const flag = enable ? 'on' : 'off';
      const result = runSudo(`${FW} --setblockall ${flag}`);
      const success = !result.startsWith('ERROR');
      return { success, enabled: enable && success };
    } catch (e) {
      return { success: false, error: e.message };
    }
  });

  // ─── 5. App Rule (allow / block / remove) ───
  ipcMain.handle('firewall:rule', async (_, { appPath, action }) => {
    try {
      // La ruta llega del renderer: se valida y se entrecomilla antes de ir a root.
      if (!isSafeAppPath(appPath)) return { success: false, error: 'Ruta de aplicación no válida' };
      const p = shq(appPath);
      let result;
      if (action === 'allow') {
        result = runSudo(`${FW} --add ${p}; ${FW} --unblockapp ${p}`);
      } else if (action === 'block') {
        result = runSudo(`${FW} --add ${p}; ${FW} --blockapp ${p}`);
      } else if (action === 'remove') {
        result = runSudo(`${FW} --remove ${p}`);
      } else {
        return { success: false, error: `Unknown action: ${action}` };
      }
      const success = !result.startsWith('ERROR');
      return { success };
    } catch (e) {
      return { success: false, error: e.message };
    }
  });

  // ─── 6. Active Connections ───
  ipcMain.handle('firewall:connections', async () => {
    try {
      const raw = runCmd('lsof -i -P -n', 15000);
      const lines = raw.split('\n').filter((l) => l.trim());

      // Skip the header line
      if (lines.length === 0) return [];
      const rows = lines.slice(1);

      const connections = rows.map((line) => {
        const parts = line.split(/\s+/);
        const app = parts[0] || '';
        const pid = parts[1] || '';
        const user = parts[2] || '';
        const type = parts[4] || ''; // IPv4 / IPv6
        const protocol = parts[7] || ''; // TCP / UDP
        const name = parts[8] || '';
        const state = parts[9] || '';

        // NAME column format: local->remote or just local
        let local = '';
        let remote = '';
        if (name.includes('->')) {
          const [l, r] = name.split('->');
          local = l;
          remote = r;
        } else {
          local = name;
        }

        return { app, pid, user, type, protocol, local, remote, state };
      });

      return connections;
    } catch (e) {
      return { error: e.message };
    }
  });

  // ─── 7. Listening Ports ───
  ipcMain.handle('firewall:ports', async () => {
    try {
      const raw = runCmd('lsof -i -P -n', 15000);
      const lines = raw.split('\n').filter((l) => l.includes('LISTEN'));

      const ports = lines.map((line) => {
        const parts = line.split(/\s+/);
        const app = parts[0] || '';
        const pid = parts[1] || '';
        const protocol = parts[7] || '';
        const name = parts[8] || '';

        // Extract address and port from NAME (e.g. *:8080 or 127.0.0.1:3000)
        let address = '*';
        let port = 0;
        const lastColon = name.lastIndexOf(':');
        if (lastColon !== -1) {
          address = name.substring(0, lastColon);
          port = parseInt(name.substring(lastColon + 1), 10) || 0;
        }

        const risk = WELL_KNOWN_PORTS.has(port) ? 'info' : 'warning';

        return { port, app, pid, protocol, address, risk };
      });

      return ports;
    } catch (e) {
      return { error: e.message };
    }
  });

  // ─── 8. Network Info ───
  ipcMain.handle('firewall:network-info', async () => {
    try {
      // Get active network service (typically Wi-Fi)
      const servicesRaw = runCmd('networksetup -listallnetworkservices');
      const services = servicesRaw.split('\n').filter((l) => !l.startsWith('*') && l.trim());
      const activeService = services.find((s) => s.includes('Wi-Fi')) || services[0] || 'Wi-Fi';

      // Network info
      const infoRaw = runCmd(`networksetup -getinfo "${activeService}"`);
      let ip = '';
      let subnet = '';
      let router = '';
      for (const line of infoRaw.split('\n')) {
        if (line.startsWith('IP address:')) ip = line.split(':').slice(1).join(':').trim();
        if (line.startsWith('Subnet mask:')) subnet = line.split(':').slice(1).join(':').trim();
        if (line.startsWith('Router:')) router = line.split(':').slice(1).join(':').trim();
      }

      // DNS
      const dnsRaw = runCmd(`networksetup -getdnsservers "${activeService}"`);
      const dns = dnsRaw.includes("aren't any") ? [] : dnsRaw.split('\n').map((l) => l.trim()).filter(Boolean);

      // SSID
      const ssidRaw = runCmd('networksetup -getairportnetwork en0 2>/dev/null');
      const ssidMatch = ssidRaw.match(/Current Wi-Fi Network:\s*(.+)/i);
      const ssid = ssidMatch ? ssidMatch[1].trim() : '';

      // MAC address
      const macRaw = runCmd('ifconfig en0 | grep ether');
      const macMatch = macRaw.match(/ether\s+([0-9a-f:]+)/i);
      const macAddress = macMatch ? macMatch[1].trim() : '';

      return {
        ip,
        subnet,
        router,
        dns,
        ssid,
        macAddress,
        interface: 'en0',
      };
    } catch (e) {
      return { error: e.message };
    }
  });

  // ─── 9. Auto-Configure Optimal Security ───
  ipcMain.handle('firewall:auto-configure', async () => {
    try {
      const actions = [];

      // Check current firewall state
      const globalRaw = runCmd(`${FW} --getglobalstate`);
      const firewallEnabled = /enabled/i.test(globalRaw);

      // Check stealth mode
      const stealthRaw = runCmd(`${FW} --getstealthmode`);
      const stealthEnabled = /enabled|on/i.test(stealthRaw) && !/disabled|off/i.test(stealthRaw);

      // Check block-all state
      const blockAllRaw = runCmd(`${FW} --getblockall`);
      const blockAllEnabled = /enabled|on/i.test(blockAllRaw) && !/disabled|off/i.test(blockAllRaw);

      // 1+2. Firewall + stealth in ONE privileged call (one prompt at most)
      const wanted = [];
      if (!firewallEnabled) wanted.push('firewall-on');
      if (!stealthEnabled) wanted.push('stealth-on');
      if (wanted.length) {
        const r = await runPrivileged(wanted);
        if (r.results['firewall-on'] && r.results['firewall-on'].ok) actions.push('firewall_enabled');
        if (r.results['stealth-on'] && r.results['stealth-on'].ok) actions.push('stealth_enabled');
      }

      // 3. Block-all is left as the user set it: turning it OFF would lower security.
      if (blockAllEnabled) actions.push('block_all_kept');

      if (actions.length === 0) {
        actions.push('already_optimal');
      }

      return { success: true, actions };
    } catch (e) {
      return { success: false, error: e.message };
    }
  });

  // ─── 10. Detect Network Threats ───
  ipcMain.handle('firewall:detect-threats', async () => {
    try {
      const threats = [];

      // ─── a) Blocked connections (firewall log) ───
      try {
        const fwLog = runCmd(
          'log show --predicate \'process == "socketfilterfw"\' --last 1h --style compact 2>/dev/null',
          15000
        );
        const fwLines = fwLog.split('\n').filter(
          (l) => /deny|block/i.test(l)
        );
        for (const line of fwLines) {
          const timestampMatch = line.match(/^[\d-]+\s+[\d:.]+/);
          const appMatch = line.match(/process:\s*(\S+)/i) || line.match(/(\S+)\s+(?:Deny|Block)/i);
          threats.push({
            type: 'blocked',
            app: appMatch ? appMatch[1] : 'Unknown',
            detail: line.trim().substring(0, 200),
            timestamp: timestampMatch ? timestampMatch[0] : new Date().toISOString(),
            severity: 'info',
          });
        }
      } catch (_) {
        // Firewall log may not be accessible
      }

      // ─── b) Failed SSH / login attempts ───
      try {
        const sshLog = runCmd(
          'log show --predicate \'process == "sshd" AND eventMessage CONTAINS "Failed"\' --last 1h --style compact 2>/dev/null || echo ""',
          15000
        );
        const sshLines = sshLog.split('\n').filter((l) => /failed/i.test(l));
        const ipCounts = {};

        for (const line of sshLines) {
          const timestampMatch = line.match(/^[\d-]+\s+[\d:.]+/);
          const ipMatch = line.match(/(\d{1,3}\.\d{1,3}\.\d{1,3}\.\d{1,3})/);
          const ip = ipMatch ? ipMatch[1] : 'unknown';
          ipCounts[ip] = (ipCounts[ip] || 0) + 1;

          threats.push({
            type: 'brute_force',
            ip,
            detail: line.trim().substring(0, 200),
            timestamp: timestampMatch ? timestampMatch[0] : new Date().toISOString(),
            severity: 'high',
          });
        }

        // Escalate to critical if 5+ attempts from the same IP
        for (const [ip, count] of Object.entries(ipCounts)) {
          if (count >= 5) {
            threats
              .filter((t) => t.type === 'brute_force' && t.ip === ip)
              .forEach((t) => {
                t.severity = 'critical';
                t.isBruteForce = true;
              });
          }
        }
      } catch (_) {
        // SSH log may not be accessible
      }

      // ─── c) Suspicious outbound connections ───
      const SUSPICIOUS_PORTS = new Set([4444, 5555, 6666, 6667, 1337, 31337, 8888, 9999]);
      let lsofRaw = '';
      try {
        lsofRaw = runCmd('lsof -i -P -n 2>/dev/null', 10000);
      } catch (_) {
        // lsof may fail
      }

      if (lsofRaw) {
        const lsofLines = lsofRaw.split('\n').filter((l) => l.trim());
        const dataLines = lsofLines.slice(1); // skip header

        for (const line of dataLines) {
          const parts = line.split(/\s+/);
          const app = parts[0] || '';
          const pid = parts[1] || '';
          const name = parts[8] || '';
          const state = parts[9] || '';

          // Only check ESTABLISHED outbound connections
          if (!name.includes('->')) continue;
          if (state !== 'ESTABLISHED' && state !== '(ESTABLISHED)') continue;

          const remote = name.split('->')[1] || '';
          const portMatch = remote.match(/:(\d+)$/);
          if (!portMatch) continue;
          const port = parseInt(portMatch[1], 10);

          // Skip loopback connections
          if (remote.startsWith('127.') || remote.startsWith('[::1]')) continue;

          const isSuspiciousPort = SUSPICIOUS_PORTS.has(port);
          const isHighPort = port > 49152;

          if (isSuspiciousPort || isHighPort) {
            threats.push({
              type: 'suspicious_connection',
              app,
              pid,
              remote,
              port,
              detail: isSuspiciousPort
                ? `${app} (PID ${pid}) connected to suspicious port ${port} at ${remote}`
                : `${app} (PID ${pid}) connected to high port ${port} at ${remote}`,
              severity: 'high',
            });
          }
        }
      }

      // ─── d) DNS hijacking check ───
      const SAFE_DNS = new Set([
        '8.8.8.8', '8.8.4.4',           // Google
        '1.1.1.1', '1.0.0.1',           // Cloudflare
        '9.9.9.9',                       // Quad9
        '208.67.222.222', '208.67.220.220', // OpenDNS
      ]);

      try {
        const dnsRaw = runCmd('networksetup -getdnsservers Wi-Fi 2>/dev/null', 5000);

        if (!dnsRaw.includes("aren't any")) {
          const dnsServers = dnsRaw.split('\n').map((l) => l.trim()).filter(Boolean);
          for (const dns of dnsServers) {
            if (!SAFE_DNS.has(dns)) {
              threats.push({
                type: 'dns_hijack',
                dns,
                detail: `DNS server ${dns} is not a recognized safe provider. Possible DNS hijacking.`,
                severity: 'critical',
              });
            }
          }
        }
      } catch (_) {
        // DNS check may fail
      }

      // ─── e) Unknown listening ports ───
      const KNOWN_SAFE_PROCESSES = new Set([
        'ControlCe', 'rapportd', 'identitys', 'sharingd', 'replicato',
        'cupsd', 'remoted', 'audioclocksyncd', 'ContinuityCaptureAgent',
      ]);

      if (lsofRaw) {
        const listenLines = lsofRaw.split('\n').filter((l) => l.includes('LISTEN'));
        for (const line of listenLines) {
          const parts = line.split(/\s+/);
          const app = parts[0] || '';
          const pid = parts[1] || '';
          const name = parts[8] || '';

          if (KNOWN_SAFE_PROCESSES.has(app)) continue;

          // Extract port
          const lastColon = name.lastIndexOf(':');
          const port = lastColon !== -1 ? parseInt(name.substring(lastColon + 1), 10) || 0 : 0;

          threats.push({
            type: 'unknown_listener',
            app,
            pid,
            port,
            detail: `Unknown process "${app}" (PID ${pid}) listening on port ${port}`,
            severity: 'medium',
          });
        }
      }

      // ─── Build summary ───
      const summary = {
        total: threats.length,
        critical: threats.filter((t) => t.severity === 'critical').length,
        high: threats.filter((t) => t.severity === 'high').length,
        medium: threats.filter((t) => t.severity === 'medium').length,
        info: threats.filter((t) => t.severity === 'info').length,
        clean: threats.length === 0,
      };

      return {
        threats,
        summary,
        scannedAt: new Date().toISOString(),
      };
    } catch (e) {
      return {
        threats: [],
        summary: { total: 0, critical: 0, high: 0, medium: 0, info: 0, clean: false },
        scannedAt: new Date().toISOString(),
        error: e.message,
      };
    }
  });
}

module.exports = { registerFirewallHandlers };
