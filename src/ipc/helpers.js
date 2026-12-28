const { execSync, execFileSync, exec } = require('child_process');
const fs = require('fs');
const os = require('os');

// ─── Shell environment with Homebrew paths ───
const SHELL_ENV = {
  ...process.env,
  PATH: `/opt/homebrew/bin:/opt/homebrew/sbin:/usr/local/bin:/usr/bin:/bin:/usr/sbin:/sbin:${process.env.PATH || ''}`,
};

// ─── Run shell command safely ───
function runCmd(cmd, timeout = 10000) {
  try {
    return execSync(cmd, {
      encoding: 'utf-8',
      timeout,
      stdio: ['pipe', 'pipe', 'pipe'],
      env: SHELL_ENV,
    }).trim();
  } catch (e) {
    return e.stderr ? e.stderr.trim() : e.message;
  }
}

// ─── Run command with sudo via osascript ───
// Only for actions that are NOT in the privileged helper whitelist (see
// privileged.js), e.g. turning protection OFF. Those must keep asking.
// execFile + proper AppleScript escaping: no extra shell layer to break out of.
function runSudo(cmd) {
  try {
    const asString = '"' + cmd.replace(/\\/g, '\\\\').replace(/"/g, '\\"') + '"';
    return execFileSync('osascript', ['-e', `do shell script ${asString} with administrator privileges`], {
      encoding: 'utf-8',
      timeout: 120000,
    }).trim();
  } catch (e) {
    return `ERROR: ${e.message}`;
  }
}

// ─── Async shell command (doesn't block the UI while it runs) ───
function runCmdAsync(cmd, timeout = 60000) {
  return new Promise((resolve) => {
    exec(cmd, { encoding: 'utf-8', timeout, env: SHELL_ENV, maxBuffer: 16 * 1024 * 1024, shell: '/bin/bash' },
      (err, stdout, stderr) => resolve({ ok: !err, code: err ? err.code : 0, stdout: (stdout || '').trim(), stderr: (stderr || '').trim() }));
  });
}

// ─── Quote a value for sh/bash: nothing inside it is ever expanded ───
const shq = (value) => `'${String(value).replace(/'/g, "'\\''")}'`;

// ─── Format bytes to human-readable ───
function formatSize(bytes) {
  if (!bytes || bytes === 0) return '0 B';
  const k = 1024;
  const sizes = ['B', 'KB', 'MB', 'GB'];
  const i = Math.floor(Math.log(bytes) / Math.log(k));
  return parseFloat((bytes / Math.pow(k, i)).toFixed(1)) + ' ' + sizes[i];
}

module.exports = {
  runCmd,
  runSudo,
  runCmdAsync,
  formatSize,
  shq,
  SHELL_ENV,
};
