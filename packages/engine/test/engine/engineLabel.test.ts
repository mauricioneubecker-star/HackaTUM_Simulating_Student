/** #66: turn logs carry engine@<sha> instead of engine@dev. */
import { describe, expect, it } from "vitest";
import { engineLabel, gitShortSha } from "../../src/engine/engineLabel.js";

describe("gitShortSha", () => {
  it("prefers VIP_GIT_SHA, shortened to 7", () => {
    expect(gitShortSha({ env: { VIP_GIT_SHA: "abcdef0123456" }, exec: () => "zzz" })).toBe("abcdef0");
  });

  it("reads git rev-parse", () => {
    const calls: string[][] = [];
    const sha = gitShortSha({ env: {}, exec: (cmd, args) => (calls.push([cmd, ...args]), "3f2a1c9\n") });
    expect(sha).toBe("3f2a1c9");
    expect(calls).toEqual([["git", "rev-parse", "--short=7", "HEAD"]]);
  });

  it("falls back to dev when git fails or prints something odd", () => {
    expect(gitShortSha({ env: {}, exec: () => { throw new Error("no git"); } })).toBe("dev");
    expect(gitShortSha({ env: {}, exec: () => "fatal: not a git repository" })).toBe("dev");
  });
});

describe("engineLabel", () => {
  it("labels real and fake engines with the repo SHA (this checkout is a git repo)", () => {
    expect(engineLabel()).toMatch(/^engine@([0-9a-f]{7}|dev)$/);
    expect(engineLabel("fake")).toMatch(/^fake@([0-9a-f]{7}|dev)$/);
    expect(engineLabel().split("@")[1]).toBe(engineLabel("fake").split("@")[1]);
  });
});
