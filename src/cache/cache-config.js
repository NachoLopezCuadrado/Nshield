/**
 * Cache TTL configuration by scan type
 */

module.exports = {
  // Security scan — changes frequently, short TTL
  'shield:scan': 60,

  // Cleanup scan — can change but usually stable
  'cleanup:scan': 120,

  // Optimizer/processes — changes very quickly
  'optimizer:stats': 10,
  'optimizer:processes': 10,

  // Applications — don't change that often
  'apps:scan': 300,

  // Homebrew packages — stable between refreshes
  'brew:scan': 300,

  // Startup items — medium volatility
  'startup:scan': 180,

  // Malware scan — heavy operation, longer TTL
  'malware:scan': 600,
};
