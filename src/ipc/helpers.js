const { execSync, exec } = require('child_process');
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
function runSudo(cmd) {
  try {
    return execSync(`osascript -e 'do shell script "${cmd.replace(/"/g, '\\"')}" with administrator privileges'`, {
      encoding: 'utf-8',
      timeout: 30000,
    }).trim();
  } catch (e) {
    return `ERROR: ${e.message}`;
  }
}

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
  formatSize,
  SHELL_ENV,
};
