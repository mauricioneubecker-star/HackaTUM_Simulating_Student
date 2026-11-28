/**
 * Tests of the root preinstall guard (scripts/check-npm.mjs).
 */
import { describe, expect, it } from "vitest";
import { checkNpm } from "./check-npm.mjs";

const UA = (v) => `npm/${v} node/v24.9.0 darwin arm64 workspaces/false`;

describe("checkNpm", () => {
  it("refuses npm install with npm 11", () => {
    expect(checkNpm({ npm_command: "install", npm_config_user_agent: UA("11.6.0") })).toMatch(/npm ci/);
  });
  it("allows npm ci with npm 11", () => {
    expect(checkNpm({ npm_command: "ci", npm_config_user_agent: UA("11.6.0") })).toBeUndefined();
  });
  it("allows npm install with npm 12", () => {
    expect(checkNpm({ npm_command: "install", npm_config_user_agent: UA("12.2.3") })).toBeUndefined();
  });
  it("does nothing outside npm (no user agent)", () => {
    expect(checkNpm({ npm_command: "install" })).toBeUndefined();
  });
});
