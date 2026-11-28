/**
 * Browser entry. In dev only, `?replay=voice` runs the scripted voice call (dev/voiceReplay.ts) and `?preview=encounter[&pain=1]` and `?preview=end` render static
 * look previews; they are loaded with a dynamic import inside `import.meta.env.DEV`, so the
 * production build drops them.
 */
import { StrictMode, type ReactNode } from "react";
import { createRoot } from "react-dom/client";
import { App } from "./App.js";
import { createApiClient } from "./api/client.js";
import "./styles/tokens.css";
import "./styles/layout.css";
import "./styles/app.css";
import "./styles/face.css";
import "./styles/call.css";
import "./styles/mobile.css";

/**
 * Pick the root element and render.
 * @returns Promise that settles once rendering has started.
 */
async function boot(): Promise<void> {
  const root = document.getElementById("root");
  if (!root) throw new Error("#root missing in index.html");
  let node: ReactNode = <App api={createApiClient()} />;
  if (import.meta.env.DEV) {
    const params = new URLSearchParams(window.location.search);
    if (params.get("replay") === "voice") {
      const { createVoiceReplay } = await import("./dev/voiceReplay.js");
      const replay = createVoiceReplay(params);
      node = <App api={replay.api} voice={replay.voice} />;
    }
    if (params.has("preview")) {
      const { renderPreview } = await import("./preview/Preview.js");
      node = renderPreview(params) ?? node;
    }
  }
  createRoot(root).render(<StrictMode>{node}</StrictMode>);
}

void boot();
