/**
 * In-memory scan result cache with TTL support
 * Singleton module for MacShield
 */

class ScanCache {
  constructor() {
    this.cache = new Map();
  }

  /**
   * Store data in cache with TTL
   * @param {string} key - Cache key
   * @param {*} data - Data to cache
   * @param {number} ttlSeconds - Time to live in seconds (default 300)
   */
  set(key, data, ttlSeconds = 300) {
    const expireAt = Date.now() + ttlSeconds * 1000;
    this.cache.set(key, {
      data,
      expireAt,
      ttlSeconds,
    });
  }

  /**
   * Get data from cache if it exists and hasn't expired
   * @param {string} key - Cache key
   * @returns {*} Cached data or null if missing/expired
   */
  get(key) {
    const entry = this.cache.get(key);
    if (!entry) return null;

    if (Date.now() > entry.expireAt) {
      this.cache.delete(key);
      return null;
    }

    return entry.data;
  }

  /**
   * Check if a key is stale (missing or expired)
   * @param {string} key - Cache key
   * @returns {boolean} True if key doesn't exist or is expired
   */
  isStale(key) {
    return this.get(key) === null;
  }

  /**
   * Invalidate a specific cache entry
   * @param {string} key - Cache key
   */
  invalidate(key) {
    this.cache.delete(key);
  }

  /**
   * Clear all cache entries
   */
  invalidateAll() {
    this.cache.clear();
  }

  /**
   * Get cache stats for debugging
   * @returns {object} Cache info
   */
  getStats() {
    let active = 0;
    let expired = 0;

    for (const [key, entry] of this.cache) {
      if (Date.now() > entry.expireAt) {
        expired++;
      } else {
        active++;
      }
    }

    return {
      total: this.cache.size,
      active,
      expired,
    };
  }
}

// Export singleton
module.exports = new ScanCache();
