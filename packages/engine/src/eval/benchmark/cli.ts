import { resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { findRepoRoot } from "../../engine/config.js";
import { downloadPriMock57, normalizePriMock57Directory } from "./download.js";

/** Transcript ingestion only; benchmark metrics/reporting are later checkpoints of #7. */
export async function main(argv: string[]): Promise<number> {
  const [command, dataset, ...options] = argv;
  if (!["download", "normalize"].includes(command ?? "") || dataset !== "primock57" ||
      (options.length !== 0 && (options.length !== 2 || options[0] !== "--data-dir" || !options[1]))) {
    console.error("usage: npm run benchmark -w @vip/engine -- download|normalize primock57 [--data-dir <directory>]");
    return 2;
  }
  const dataRoot = options[1] ? resolve(options[1]) : resolve(findRepoRoot(), "data");
  if (command === "download") await downloadPriMock57(dataRoot);
  console.log(JSON.stringify(await normalizePriMock57Directory(dataRoot), null, 2));
  return 0;
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  main(process.argv.slice(2)).then((code) => { process.exitCode = code; }, (error: unknown) => {
    console.error(error instanceof Error ? error.message : String(error));
    process.exitCode = 1;
  });
}
