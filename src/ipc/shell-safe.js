// ─── Construcción segura de comandos que se ejecutan como root ───────────────
//
// Todo lo que va a runSudo() pasa por aquí:
//  • shq(): comillas simples de shell, así una ruta con espacios o con `;`, `$()`
//    o comillas no puede añadir comandos al que se ejecuta como root.
//  • pfBlockScript(): las reglas de pf se pasan por stdin (`pfctl -f -`) desde un
//    texto fijo en base64. Antes se escribían en /tmp/nshield_pf_rules.conf y se
//    cargaban con privilegios: otro proceso podía cambiar ese archivo (o dejar un
//    enlace simbólico) entre la escritura y la carga. Ya no hay archivo.

const net = require('net');
const fs = require('fs');

const PF_ANCHOR = 'com.nshield';
const PF_TABLE = 'nshield_blocked';
const PF_RULES = [
  `table <${PF_TABLE}> persist`,
  `block drop in quick from <${PF_TABLE}> to any`,
  `block drop out quick from any to <${PF_TABLE}>`,
  '',
].join('\n');

function shq(s) {
  return `'${String(s).replace(/'/g, `'\\''`)}'`;
}

function normalizeIp(ip) {
  const v = String(ip || '').trim().replace(/^::ffff:/i, '');
  return net.isIP(v) ? v : null;
}

// Script de shell (para runSudo) que carga el ancla de N Shield y bloquea la IP.
function pfBlockScript(ip) {
  const clean = normalizeIp(ip);
  if (!clean) throw new Error(`IP no válida: ${ip}`);
  const b64 = Buffer.from(PF_RULES, 'utf-8').toString('base64');
  return [
    `/bin/echo ${b64} | /usr/bin/base64 -D | /sbin/pfctl -a ${PF_ANCHOR} -f - 2>/dev/null`,
    `/sbin/pfctl -a ${PF_ANCHOR} -t ${PF_TABLE} -T add ${clean} 2>/dev/null`,
    '/sbin/pfctl -e 2>/dev/null',
    'true',
  ].join('; ');
}

// Ruta de app válida para el firewall de aplicaciones: absoluta, sin caracteres
// de control, sin "..", y que exista.
function isSafeAppPath(p, exists = fs.existsSync) {
  if (typeof p !== 'string' || !p.startsWith('/') || p.length > 1024) return false;
  if (/[\0-\x1f\x7f]/.test(p)) return false;
  if (p.split('/').includes('..')) return false;
  return exists(p);
}

module.exports = { shq, normalizeIp, pfBlockScript, isSafeAppPath, PF_RULES, PF_ANCHOR, PF_TABLE };
