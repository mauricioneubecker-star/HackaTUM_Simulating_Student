// Preload for `offlineTurnCheck.ts` (#164), loaded into the forked inference process via NODE_OPTIONS=--import.
// Blocks every fetch (the process has no network) and, with OFFLINE_CHECK_CACHE_DIR, points transformers.js at an
// isolated cache copy so a check on a shared dev machine never touches node_modules. No paid calls.

/**
 * Fetch replacement: log the URL and fail like an offline network.
 * @param {string | URL | Request} input Requested resource.
 * @returns {Promise<never>} Always rejects with a TypeError, as undici does offline.
 */
function blockedFetch(input) {
  const url = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
  process.stderr.write(`[offline-check] blocked fetch ${url}\n`);
  return Promise.reject(new TypeError("fetch failed (offline check)"));
}

globalThis.fetch = blockedFetch;

if (process.env.OFFLINE_CHECK_CACHE_DIR && process.env.OFFLINE_CHECK_TRANSFORMERS_URL) {
  // Same URL as the plugin's import of '@huggingface/transformers' → same module instance, same `env`.
  const { env } = await import(process.env.OFFLINE_CHECK_TRANSFORMERS_URL);
  env.cacheDir = process.env.OFFLINE_CHECK_CACHE_DIR;
}
