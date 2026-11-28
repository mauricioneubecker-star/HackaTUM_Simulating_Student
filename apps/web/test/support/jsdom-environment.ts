/**
 * Vitest environment "jsdom-web": the builtin jsdom environment, but importing jsdom from this
 * package. jsdom is installed only in apps/web/node_modules, where vitest's builtin environment
 * (which imports jsdom from vitest's own location) cannot find it. Test files opt in with
 * `// @vitest-environment jsdom-web`; vitest.config.ts aliases the name to this file.
 * Ports from vitest 5.1.2 (dist/chunks/index.C7Nn66Gy.js): window error forwarding, AbortSignal
 * bridging for addEventListener, teardown. Not ported: the Request/URL compat for Blob/FormData
 * bodies (unused here).
 */
// @ts-expect-error jsdom 29 ships no type declarations and @types/jsdom is not installed.
import { JSDOM } from "jsdom";
import type { Environment } from "vitest/runtime";
import { populateGlobal } from "vitest/runtime";

interface JsdomWindow {
  addEventListener: (...args: unknown[]) => void;
  removeEventListener: (...args: unknown[]) => void;
  AbortSignal: typeof AbortSignal;
  AbortController: typeof AbortController;
  EventTarget: typeof EventTarget;
  close: () => void;
}

/**
 * Report uncaught errors raised inside the window (e.g. in a React event handler) to the test
 * runner as uncaught exceptions, unless the test registered its own "error" listener.
 * @param window Window whose error events are forwarded.
 * @returns Function that removes the forwarding listener.
 */
function catchWindowErrors(window: JsdomWindow): () => void {
  let userErrorListenerCount = 0;
  /**
   * Forward one error event.
   * @param e The window's error event.
   * @returns Nothing.
   */
  function throwUnhandledError(e: ErrorEvent): void {
    if (userErrorListenerCount === 0 && e.error != null) {
      e.preventDefault();
      process.emit("uncaughtException", e.error as Error);
    }
  }
  const add = window.addEventListener.bind(window);
  const remove = window.removeEventListener.bind(window);
  add("error", throwUnhandledError);
  window.addEventListener = function (...args: unknown[]) {
    if (args[0] === "error") userErrorListenerCount++;
    return add(...args);
  };
  window.removeEventListener = function (...args: unknown[]) {
    if (args[0] === "error" && userErrorListenerCount) userErrorListenerCount--;
    return remove(...args);
  };
  return () => remove("error", throwUnhandledError);
}

/**
 * Let jsdom's addEventListener accept a Node AbortSignal in its options (fetch and React's
 * code may pass one) by bridging it to a jsdom AbortSignal.
 * @param window Window whose EventTarget prototype is patched.
 * @returns Function that restores the original addEventListener.
 */
function patchAddEventListener(window: JsdomWindow): () => void {
  const controllers = new WeakMap<AbortSignal, AbortController>();
  const JsdomAbortSignal = window.AbortSignal;
  const JsdomAbortController = window.AbortController;
  const original = window.EventTarget.prototype.addEventListener;
  /**
   * Get (or create) the jsdom controller mirroring a Node signal.
   * @param signal Node AbortSignal.
   * @returns jsdom AbortController that aborts with the signal.
   */
  function bridge(signal: AbortSignal): AbortController {
    let controller = controllers.get(signal);
    if (!controller) {
      const created = new JsdomAbortController();
      signal.addEventListener("abort", () => created.abort(signal.reason));
      controllers.set(signal, created);
      controller = created;
    }
    return controller;
  }
  window.EventTarget.prototype.addEventListener = function (
    this: EventTarget,
    type: string,
    callback: EventListenerOrEventListenerObject | null,
    options?: boolean | AddEventListenerOptions,
  ) {
    if (typeof options === "object" && options?.signal != null && !(options.signal instanceof JsdomAbortSignal)) {
      const { signal, ...rest } = options;
      return original.call(this, type, callback, { ...rest, signal: bridge(signal).signal });
    }
    return original.call(this, type, callback, options);
  };
  return () => {
    window.EventTarget.prototype.addEventListener = original;
  };
}

const environment: Environment = {
  name: "jsdom-web",
  viteEnvironment: "client",
  /**
   * Create a jsdom window and copy its globals onto the test's global object.
   * @param global The test worker's global object.
   * @returns Teardown that closes the window and restores the globals.
   */
  setup(global) {
    const dom = new JSDOM("<!DOCTYPE html>", {
      pretendToBeVisual: true,
      runScripts: "dangerously",
      url: "http://localhost:3000",
    }) as { window: JsdomWindow };
    const clearAddEventListenerPatch = patchAddEventListener(dom.window);
    const { keys, originals } = populateGlobal(global, dom.window, { bindFunctions: true });
    const clearWindowErrors = catchWindowErrors(global as JsdomWindow);
    global.jsdom = dom;
    return {
      /**
       * Undo setup.
       * @param g The test worker's global object.
       * @returns Nothing.
       */
      teardown(g) {
        clearAddEventListenerPatch();
        clearWindowErrors();
        dom.window.close();
        delete g.jsdom;
        keys.forEach((key) => delete g[key]);
        originals.forEach((d, k) => Object.defineProperty(g, k, d));
      },
    };
  },
};

export default environment;
