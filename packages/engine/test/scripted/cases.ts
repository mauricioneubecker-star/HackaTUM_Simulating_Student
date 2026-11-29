/** Cases the #205 scripted-student tests run on: the authored ones and the committed generated ones. */
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import type { MvpCaseFile } from "@vip/shared";
import { loadRepoCase } from "@vip/shared/testing/contract";

const AUTHORED_IDS = ["angina-stable-001", "migraine-noaura-001", "pneumonia-cap-001", "t2dm-newonset-001"];
const GEN_DIR = join(import.meta.dirname, "../../../../cases/generated");

/** @returns All cases the builder is tested on: authored and the committed generated ones. */
export function allCases(): MvpCaseFile[] {
  const gen = readdirSync(GEN_DIR)
    .filter((f) => /^gen-.*\.case\.json$/.test(f))
    .map((f) => JSON.parse(readFileSync(join(GEN_DIR, f), "utf8")) as MvpCaseFile);
  return [...AUTHORED_IDS.map(loadRepoCase), ...gen];
}

