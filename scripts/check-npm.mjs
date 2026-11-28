#!/usr/bin/env node
/**
 * Root `preinstall` guard (docs/build/README.md §8 "Dependencies and the lockfile").
 *
 * npm 11.6 drops the platform entries of rolldown / lightningcss from package-lock.json on any
 * `npm install`, which breaks vitest and vite ("Cannot find native binding"). This guard stops a
 * plain `npm install` run with npm < 12. `npm ci` and the documented lock-only command
 * (`npx npm@12.2.3 install --package-lock-only --ignore-scripts …`) are not affected.
 */
import { pathToFileURL } from "node:url";

/**
 * Decide whether the current npm invocation must be refused.
 * @param {Record<string, string | undefined>} env Environment of the lifecycle script (npm sets
 *   `npm_command` and `npm_config_user_agent`, e.g. "npm/11.6.0 node/v24.9.0 …").
 * @returns {string | undefined} Error message if the install must stop, else undefined.
 */
export function checkNpm(env) {
  if (env.npm_command !== "install") return undefined;
  const major = Number(/^npm\/(\d+)\./.exec(env.npm_config_user_agent ?? "")?.[1]);
  if (!Number.isFinite(major) || major >= 12) return undefined;
  return (
    `Refusing "npm install" with npm ${major}: it corrupts package-lock.json (native bindings).\n` +
    "Use `npm ci` after a pull; add dependencies with the npm 12 lock-only command in docs/build/README.md §8."
  );
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) {
  const message = checkNpm(process.env);
  if (message) {
    console.error(message);
    process.exit(1);
  }
}
