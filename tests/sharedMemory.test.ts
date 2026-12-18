import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, test } from "node:test";
import { SharedMemory } from "../src/services/sharedMemory.js";
import { getMemory, upsertMemory } from "../src/tools/memory.js";

const INDEX = `---
type: memory
updated: 2026-01-01
---

# Memory index

## Facts
- [[old-fact]] — first hook

## Later section
text
`;
const NOW = `---
type: memory
updated: 2026-01-01
aliases: [Right now]
---

# Right now
old body
`;
const OLD_FACT = `---
type: memory
created: 2026-01-01
updated: 2026-01-01
aliases: [keep me]
summary: old
author: agent:codex
---

old text
`;
const FACT = {
  agent: "claude-code",
  content: "New text",
  summary: 'Has: colon, "quotes" and [[link]]',
  area: "work",
  source: "Gal in chat",
  confidence: "high" as const,
  indexHook: "new hook",
};

let vault: string;
let memory: SharedMemory;
const readVaultFile = (path: string) => readFileSync(join(vault, path), "utf-8");

beforeEach(() => {
  vault = mkdtempSync(join(tmpdir(), "jarvis-memory-"));
  mkdirSync(join(vault, "_MEMORY/facts"), { recursive: true });
  writeFileSync(join(vault, "_MEMORY/MEMORY.md"), INDEX);
  writeFileSync(join(vault, "_MEMORY/now.md"), NOW);
  writeFileSync(join(vault, "_MEMORY/profile.md"), NOW);
  writeFileSync(join(vault, "_MEMORY/00-rules.md"), NOW);
  writeFileSync(join(vault, "_MEMORY/facts/old-fact.md"), OLD_FACT);
  memory = new SharedMemory(vault);
});
afterEach(() => rmSync(vault, { recursive: true }));

test("a new fact is written and added to the Facts section", () => {
  assert.match(upsertMemory(memory, { name: "new-fact", ...FACT }, "2026-12-18"), /^Added/);
  const fact = readVaultFile("_MEMORY/facts/new-fact.md");
  assert.match(fact, /created: 2026-12-18/);
  assert.match(fact, /author: agent:claude-code/);
  assert.ok(fact.includes(`summary: ${JSON.stringify(FACT.summary)}`));
  const index = readVaultFile("_MEMORY/MEMORY.md");
  assert.ok(index.includes("- [[old-fact]] — first hook\n- [[new-fact]] — new hook\n\n## Later section"));
  assert.match(index, /updated: 2026-12-18/);
});

test("updating a fact keeps its other fields and doesn't duplicate its index line", () => {
  assert.match(upsertMemory(memory, { name: "old-fact", ...FACT }, "2026-12-18"), /^Updated/);
  const fact = readVaultFile("_MEMORY/facts/old-fact.md");
  for (const kept of ["created: 2026-01-01", "aliases: [keep me]", "author: agent:codex", "updated: 2026-12-18"]) {
    assert.ok(fact.includes(kept), kept);
  }
  assert.ok(!fact.includes("old text"));
  assert.equal(readVaultFile("_MEMORY/MEMORY.md").match(/\[\[old-fact\]\]/g)?.length, 1);
});

test("now can be replaced and keeps its frontmatter", () => {
  upsertMemory(memory, { name: "now", agent: "codex", content: "# Right now\nnew body" }, "2026-12-18");
  const now = readVaultFile("_MEMORY/now.md");
  assert.ok(now.includes("aliases: [Right now]") && now.includes("updated: 2026-12-18") && now.includes("new body"));
  assert.ok(!now.includes("old body"));
});

test("rules and profile are refused", () => {
  for (const name of ["rules", "00-rules", "profile"]) {
    assert.throws(() => upsertMemory(memory, { name, ...FACT }, "2026-12-18"), /read-only/);
  }
  assert.equal(readVaultFile("_MEMORY/00-rules.md"), NOW);
  assert.equal(readVaultFile("_MEMORY/profile.md"), NOW);
});

test("bad input changes nothing", () => {
  assert.throws(() => upsertMemory(memory, { name: "x", agent: "codex", content: "y" }, "2026-12-18"), /needs summary/);
  assert.throws(() => memory.read("../../secret"), /Invalid name/);
  assert.throws(() => memory.upsertFact({ name: "memory", ...FACT }, "2026-12-18"), /reserved/);
  writeFileSync(join(vault, "_MEMORY/MEMORY.md"), INDEX.replace("## Facts", "## Other"));
  assert.throws(() => upsertMemory(memory, { name: "new-fact", ...FACT }, "2026-12-18"), /nothing was saved/);
  assert.deepEqual(memory.listFacts(), ["old-fact"]);
});

test("unknown names list the known facts", () => {
  assert.match(getMemory(memory, "missing"), /Facts: old-fact/);
});

test("the log gets one line per entry under a single header", () => {
  memory.appendLog("codex", "first\nentry", "2026-12-18", "09:00");
  const path = memory.appendLog("claude-code", "second", "2026-12-18", "09:05");
  assert.equal(path, "_AI-SPACE/Logs/2026-12-18.md");
  const log = readVaultFile(path);
  assert.ok(log.endsWith("- 09:00 · codex · first entry\n- 09:05 · claude-code · second\n"));
  assert.equal(log.match(/^# AI log/gm)?.length, 1);
});
