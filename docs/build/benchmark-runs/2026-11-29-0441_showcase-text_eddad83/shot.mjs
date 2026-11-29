// Screenshot of the real score card end screen (separate vite 5183 -> server 8797). Usage: node shot.mjs <sessionId> <out.png>
import { chromium } from "playwright";
const [sid, out] = process.argv.slice(2);
const b = await chromium.launch();
const p = await b.newPage({ viewport: { width: 1100, height: 900 } });
await p.goto(`http://localhost:5183/real-end.html?sid=${sid}`);
await p.waitForTimeout(3000);
await p.screenshot({ path: out, fullPage: true });
console.log((await p.innerText("body")).slice(0, 6000));
await b.close();
