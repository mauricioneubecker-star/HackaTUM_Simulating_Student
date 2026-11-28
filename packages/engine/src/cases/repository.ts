/**
 * File-backed case repository (T-CM2). S1.0: constructible; list/get become real in S1.0b (plain JSON) and get
 * Zod validation in S1.1a.
 */
import type { CaseRepository, MvpCaseFile } from "@vip/shared";
import { notImplemented } from "../engine/stubs.js";

/** Reads `*.case.json` from one folder. */
export class FileCaseRepository implements CaseRepository {
  /** Absolute cases folder (EngineEnvConfig.casesDir). */
  readonly dir: string;

  /**
   * @param dir Absolute folder with `*.case.json` files (config.casesDir). No I/O happens here.
   */
  constructor(dir: string) {
    this.dir = dir;
  }

  /**
   * @returns All valid cases; invalid files are reported in `errors`, never thrown.
   */
  async list(): Promise<{ cases: MvpCaseFile[]; errors: { file: string; issues: string[] }[] }> {
    throw notImplemented("S1.0b");
  }

  /**
   * @param _caseId Case id.
   * @returns The case, or undefined.
   */
  async get(_caseId: string): Promise<MvpCaseFile | undefined> {
    throw notImplemented("S1.0b");
  }
}
