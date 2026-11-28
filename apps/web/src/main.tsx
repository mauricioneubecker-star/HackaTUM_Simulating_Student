/**
 * Browser entry. In dev only, `?preview=encounter[&pain=1]` and `?preview=end` render static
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
    if (params.has("preview")) {
      const { renderPreview } = await import("./preview/Preview.js");
      node = renderPreview(params) ?? node;
    }
  }
  createRoot(root).render(<StrictMode>{node}</StrictMode>);
}

void boot();
