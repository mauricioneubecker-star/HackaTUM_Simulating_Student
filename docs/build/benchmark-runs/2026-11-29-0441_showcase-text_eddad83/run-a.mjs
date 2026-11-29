#!/usr/bin/env node
// Run (a): scripted 12-turn migraine showcase lines through the text API.
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
const L = JSON.parse(readFileSync("../../../../cases/student-lines/migraine-noaura-001.lines.json", "utf8")).lines;
const t = (id) => L.find((l) => l.id === id).text;
const cli = (...a) => console.log(execFileSync("node", ["student-cli.mjs", ...a], { encoding: "utf8" }));
cli("start", "s1", "migraine-noaura-001", "P-overthinker");
for (const id of ["mig-01","mig-02","mig-03","mig-04","mig-05","mig-06","mig-07","mig-08","mig-09"]) cli("say", "s1", t(id));
cli("order", "s1", "mri", "head");
cli("say", "s1", t("mig-10"));
cli("say", "s1", t("mig-11"));
