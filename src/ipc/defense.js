const net = require('net');
const { runCmd, runSudo } = require('./helpers');
const { exec } = require('child_process');
const fs = require('fs');
const path = require('path');

let isDefenseActive = false;
let defenseLevel = 3; // 1: Pasivo, 2: Activo, 3: Agresivo
let honeypotServers = [];
let threats = [];
let tarpitIntervals = new Map(); // Socket -> Interval
let configPath = '';

function saveConfig() {
  if (!configPath) return;
  try {
    fs.writeFileSync(configPath, JSON.stringify({
      active: isDefenseActive,
      level: defenseLevel
    }));
  } catch(e) {}
}

const HONEYPOT_PORTS = [3306, 8080, 2222]; // MySQL decoy, Admin Panel decoy, alt-SSH

function playSiren() {
  // Reproduce un sonido de sistema fuerte
  exec('afplay /System/Library/Sounds/Basso.aiff', () => {});
}

async function getGeoIp(ip) {
  if (ip === '127.0.0.1' || ip === '::1') return { country: 'Local', isp: 'Localhost' };
  try {
    const res = await fetch(`http://ip-api.com/json/${ip}?fields=country,city,isp`);
    if (res.ok) {
      const data = await res.json();
      return data;
    }
  } catch (e) {
    // Ignore
  }
  return null;
}

async function blockIp(ip) {
  // Usa el firewall de macOS para bloquear la IP agresivamente
  try {
    const anchorFile = '/tmp/nshield_pf_rules.conf';
    const anchorContent = `table <nshield_blocked> persist\nblock drop in quick from <nshield_blocked> to any\nblock drop out quick from any to <nshield_blocked>`;
    const fs = require('fs');
    fs.writeFileSync(anchorFile, anchorContent);
    // Carga ancla y añade IP
    await runSudo(`pfctl -a com.nshield -f ${anchorFile} 2>/dev/null; pfctl -a com.nshield -t nshield_blocked -T add ${ip} 2>/dev/null; pfctl -e 2>/dev/null`);
    return true;
  } catch (e) {
    console.error("PF Block Error:", e);
    return false;
  }
}

async function handleAttack(socket, port) {
  const ip = socket.remoteAddress?.replace('::ffff:', '');
  if (!ip) return;

  const timestamp = new Date().toISOString();
  
  // Registrar amenaza
  let threat = threats.find(t => t.ip === ip);
  if (!threat) {
    threat = { ip, port, timestamp, actions: [], geo: null, count: 1 };
    threats.unshift(threat); // Add to top
    
    // Ejecutar Nivel 1 (Bloqueo)
    threat.actions.push('Pfctl Firewall Block');
    blockIp(ip);

    // Ejecutar Nivel 2 (Sonido y GeoIP)
    if (defenseLevel >= 2) {
      playSiren();
      getGeoIp(ip).then(geo => {
        if (geo) {
          threat.geo = geo;
          threat.actions.push('GeoIP Recon');
        }
      });
    }

    // Ejecutar Nivel 3 (Psychological Warfare, Tarpit y Reverse Recon)
    if (defenseLevel >= 3) {
      threat.actions.push('Psychological Banner');
      threat.actions.push('Dynamic Tarpit');
      threat.actions.push('Reverse DNS & Portscan');
      
      exec(`dig +short -x ${ip}`, (err, stdout) => {
        if (stdout && stdout.trim()) {
          threat.dns = stdout.trim();
        }
      });

      // Node-based quick portscan (since nmap is missing)
      const commonPorts = [21, 22, 80, 443, 3389];
      threat.openPorts = [];
      commonPorts.forEach(p => {
        const s = new net.Socket();
        s.setTimeout(2000);
        s.on('connect', () => { threat.openPorts.push(p); s.destroy(); });
        s.on('timeout', () => { s.destroy(); });
        s.on('error', () => { s.destroy(); });
        s.connect(p, ip);
      });
    }
  } else {
    threat.count++;
    threat.timestamp = timestamp;
  }

  // Tarpit Logic
  if (defenseLevel === 3) {
    // 1. Enviar el banner de guerra psicológica inmediatamente
    const banner = "\r\n========================================================================\r\n" +
                   "WARNING: YOU HAVE BREACHED A CLASSIFIED HONEYPOT SYSTEM.\r\n" +
                   `YOUR IP ADDRESS (${ip}) HAS BEEN LOGGED AND TRACED.\r\n` +
                   "COUNTER-MEASURES DEPLOYED. REPORTING TO YOUR ISP ABUSE CONTACT.\r\n" +
                   "========================================================================\r\n\r\n";
    try {
      socket.write(Buffer.from(banner));
    } catch(e) {}

    // 2. Tarpit Dinámico (Latencia Variable para volver locos a los bots)
    const runDynamicTarpit = () => {
      if (socket.destroyed) return;
      try {
        socket.write(Buffer.from([Math.floor(Math.random() * 256)]));
        const randomDelay = Math.floor(Math.random() * 25000) + 1000; // Entre 1 y 26 segundos
        const timeout = setTimeout(runDynamicTarpit, randomDelay);
        tarpitIntervals.set(socket, timeout);
      } catch (e) {
        socket.destroy();
      }
    };
    
    // Start dynamic tarpit after 2 seconds
    const initialTimeout = setTimeout(runDynamicTarpit, 2000);
    tarpitIntervals.set(socket, initialTimeout);
    
  } else {
    // Si no es nivel 3, cerramos la conexión inmediatamente (RST)
    socket.destroy();
  }
}

function startHoneypots() {
  if (isDefenseActive) return;
  HONEYPOT_PORTS.forEach(port => {
    const server = net.createServer((socket) => {
      handleAttack(socket, port);
    });
    
    server.on('error', (e) => {
      console.error(`Honeypot error on ${port}:`, e.message);
    });

    server.listen(port, '0.0.0.0', () => {
      honeypotServers.push(server);
    });
  });
  isDefenseActive = true;
  saveConfig();
}

function stopHoneypots() {
  honeypotServers.forEach(server => {
    try { server.close(); } catch (e) {}
  });
  honeypotServers = [];
  
  // Clear tarpits
  for (let [socket, timeout] of tarpitIntervals.entries()) {
    clearTimeout(timeout);
    try { socket.destroy(); } catch (e) {}
  }
  tarpitIntervals.clear();
  
  isDefenseActive = false;
  saveConfig();
}

function registerDefenseHandlers(ipcMain, app) {
  try {
    configPath = path.join(app.getPath('userData'), 'nshield_defense.json');
    if (fs.existsSync(configPath)) {
      const data = JSON.parse(fs.readFileSync(configPath, 'utf8'));
      if (data.level) defenseLevel = data.level;
      if (data.active) startHoneypots();
    }
  } catch(e) {}

  ipcMain.handle('defense:status', () => {
    return {
      active: isDefenseActive,
      level: defenseLevel,
      threats: threats
    };
  });

  ipcMain.handle('defense:start', () => {
    startHoneypots();
    return { success: true, active: isDefenseActive };
  });

  ipcMain.handle('defense:stop', () => {
    stopHoneypots();
    return { success: true, active: isDefenseActive };
  });

  ipcMain.handle('defense:set-level', (e, level) => {
    defenseLevel = parseInt(level);
    saveConfig();
    return { success: true, level: defenseLevel };
  });
  
  ipcMain.handle('defense:clear', () => {
    threats = [];
    return { success: true };
  });
}

module.exports = { registerDefenseHandlers };
