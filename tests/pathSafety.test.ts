import assert from "node:assert/strict";
import { test } from "node:test";
import assertPathAllowed, { assertWriteAllowed, resolveVaultPath } from "../src/utils/pathSafety.js";
import { appendNote, createNote, listNotes, readNote } from "../src/tools/vault.js";
import { writeBaseFile } from "../src/tools/obsidianStructured.js";
import { extractWebPage } from "../src/tools/obsidian.js";

// Nothing here opens a private file: every refused path must throw before any I/O.
const DENIED = /Access denied/;
const VAULT = "C:/Gal's Obsidian Vault";

test("vault tools refuse paths that leave the vault", async () => {
  const outside = "../Gal Private/does-not-exist.md";
  assert.throws(() => readNote(outside), DENIED);
  assert.throws(() => createNote(outside, "x", false), DENIED);
  assert.throws(() => appendNote(outside, "x"), DENIED);
  assert.throws(() => listNotes("../Gal Private"), DENIED);
  assert.throws(() => listNotes(".."), DENIED);
  await assert.rejects(writeBaseFile("../does-not-exist", "views: []"), DENIED);
});

test("secrets are refused however they are spelled", () => {
  for (const name of [".env", ".ENV", ".env.", ".env ", ".env::$DATA"]) {
    assert.throws(() => assertPathAllowed(`C:/jarvis-mcp-server/${name}`), DENIED, name);
  }
  assert.throws(() => readNote("../jarvis-mcp-server/.env"), DENIED);
  assert.throws(() => readNote(".git/config"), DENIED);
});

test("normal paths still work", () => {
  assertPathAllowed("C:/jarvis-mcp-server/.env.example");
  assertPathAllowed("C:/jarvis-mcp-server/README.md");
  assertWriteAllowed(`${VAULT}/00 Inbox/new note.md`);
  assertWriteAllowed(`${VAULT}/_MEMORY/now.md`);
  resolveVaultPath("01 Notes/../00 Inbox/new note.md");
  resolveVaultPath("..notes with leading dots.md");
  assert.equal(readNote("_MEMORY/00-rules.md").found, true);
  assert.ok(listNotes("").entries.length > 0);
});

test("the rules file can't be written, moved or deleted, even via its folder", () => {
  for (const path of ["_MEMORY/00-rules.md", "_memory/00-RULES.md", "_MEMORY", ""]) {
    assert.throws(() => assertWriteAllowed(`${VAULT}/${path}`), DENIED, path);
  }
  assert.throws(() => createNote("_MEMORY/00-rules.md", "x", true), DENIED);
  assert.throws(() => appendNote("_MEMORY/00-rules.md", "x"), DENIED);
});

test("web extraction refuses anything that isn't a web address", async () => {
  await assert.rejects(extractWebPage("file:///C:/jarvis-mcp-server/README.md"), /Only http/);
  await assert.rejects(extractWebPage("C:/jarvis-mcp-server/README.md"), /Only http/);
});
