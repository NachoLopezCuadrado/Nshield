// ─── Borrar solo lo antiguo de cachés y registros ────────────────────────────
//
// 18-dic-2026: «Limpieza › Logs del Sistema» hacía
//   find ~/Library/Logs -mindepth 1 -exec rm -rf {} +
// y vació la carpeta entera, también los registros de las apps abiertas: Claude
// se quedó escribiendo su main.log en un archivo ya borrado y dejó de verse.
// «Cachés de Usuario» hacía lo mismo con ~/Library/Caches.
//
// Ahora la Limpieza y «Dejar perfecto» usan estas mismas órdenes:
//  • solo archivos antiguos (registros > 7 días, cachés > 3 días), así lo que
//    una app abierta está escribiendo no se toca;
//  • se saltan las cachés del sistema que guardan estado de cuentas y sincronía;
//  • después se quitan las subcarpetas que hayan quedado vacías, nunca las de
//    primer nivel (cada app espera encontrar la suya).

const LOGS_DAYS = 7;
const CACHES_DAYS = 3;

// Cachés del sistema que guardan estado de iCloud, cuentas o HomeKit.
const CACHE_KEEP = [
  'CloudKit', 'com.apple.bird', 'com.apple.akd', 'FamilyCircle', 'com.apple.HomeKit',
  'com.apple.containermanagerd', 'com.apple.nsurlsessiond', 'com.apple.ap.adprivacyd',
];

// Comillas dobles de shell (igual que en perfect.js).
const q = (p) => `"${String(p).replace(/(["\\$`])/g, '\\$1')}"`;

const keepExpr = (keep) =>
  keep.length ? `\\( ${keep.map((n) => `-name ${n}`).join(' -o ')} \\) -prune -o ` : '';

// Orden que borra los archivos de más de `days` días y luego las subcarpetas vacías.
// Con `rm -f` y no con `-delete`: `-delete` activa el recorrido en profundidad
// (-d) y entonces `-prune` no hace nada, así que las cachés de CACHE_KEEP se
// borraban igual (fallo que tenía «Dejar perfecto» hasta el 18-dic-2026).
function oldFilesCmd(dir, days, keep = []) {
  return `find ${q(dir)} -mindepth 1 ${keepExpr(keep)}-type f -mtime +${days} -exec rm -f {} + 2>/dev/null; ` +
    `find ${q(dir)} -mindepth 2 -type d -empty -delete 2>/dev/null; true`;
}

// Orden que suma los bytes que borraría oldFilesCmd (para enseñarlo antes de limpiar).
function oldBytesCmd(dir, days, keep = []) {
  return `find ${q(dir)} -mindepth 1 ${keepExpr(keep)}-type f -mtime +${days} -print0 2>/dev/null ` +
    `| xargs -0 stat -f %z 2>/dev/null | awk '{s+=$1} END {print s+0}'`;
}

const oldLogsCmd = (dir) => oldFilesCmd(dir, LOGS_DAYS);
const oldCachesCmd = (dir) => oldFilesCmd(dir, CACHES_DAYS, CACHE_KEEP);
const oldLogsBytesCmd = (dir) => oldBytesCmd(dir, LOGS_DAYS);
const oldCachesBytesCmd = (dir) => oldBytesCmd(dir, CACHES_DAYS, CACHE_KEEP);

module.exports = {
  LOGS_DAYS, CACHES_DAYS, CACHE_KEEP, q,
  oldFilesCmd, oldBytesCmd, oldLogsCmd, oldCachesCmd, oldLogsBytesCmd, oldCachesBytesCmd,
};
