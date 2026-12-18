import { appendFileSync, existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from "fs";
import { dirname } from "path";
import { AI_LOG_FOLDER, SHARED_MEMORY_FOLDER, VAULT_PATH } from "../constants.js";
import { resolveVaultPath } from "../utils/pathSafety.js";
import { readField, setField, splitFrontmatter } from "../utils/frontmatter.js";

export type Confidence = "high" | "medium" | "low";

export interface FactInput {
  name: string;
  agent: string;
  summary: string;
  content: string;
  area: string;
  source: string;
  confidence: Confidence;
  indexHook: string;
}

// Short names for the documents that sit next to facts/.
const DOCUMENTS: Record<string, string> = {
  rules: "00-rules.md",
  "00-rules": "00-rules.md",
  profile: "profile.md",
  now: "now.md",
  review: "review.md",
};
const WRITABLE_DOCUMENTS = new Set(["now", "review"]);

/**
 * The shared AI memory in the vault's _MEMORY/ folder, plus the AI activity log.
 * Rules for using it live in _MEMORY/00-rules.md. `vaultRoot` is only changed by tests.
 */
export class SharedMemory {
  constructor(private readonly vaultRoot: string = VAULT_PATH) {}

  readIndex(): string {
    return readText(this.memoryPath("MEMORY.md"));
  }

  listFacts(): string[] {
    const factsFolder = this.memoryPath("facts");
    if (!existsSync(factsFolder)) return [];
    return readdirSync(factsFolder)
      .filter((file) => file.endsWith(".md"))
      .map((file) => file.replace(/\.md$/, ""));
  }

  /** Returns null when there is no document or fact by that name. */
  read(name: string): string | null {
    const path = isDocument(name) ? this.memoryPath(DOCUMENTS[name]!) : this.factPath(name);
    return existsSync(path) ? readText(path) : null;
  }

  /** Replaces the body of `now` or `review`, keeping its frontmatter. */
  replaceDocument(name: string, content: string, today: string): void {
    if (!WRITABLE_DOCUMENTS.has(name)) {
      throw new Error(`'${name}' is read-only for AIs. Suggest the change to Gal instead.`);
    }
    const path = this.memoryPath(DOCUMENTS[name]!);
    const { frontmatter } = splitFrontmatter(readText(path));
    writeText(path, `${setField(frontmatter, "updated", today)}\n${content.trim()}\n`);
  }

  /** Creates or updates one fact and its line in the index. Returns whether it was new. */
  upsertFact(fact: FactInput, today: string): { created: boolean } {
    if (isDocument(fact.name) || fact.name === "memory") {
      throw new Error(`'${fact.name}' is a reserved name, not a fact.`);
    }
    const path = this.factPath(fact.name);
    const created = !existsSync(path);
    const previous = created ? "" : splitFrontmatter(readText(path)).frontmatter;
    // Built first, so a broken index stops the call before the fact is written.
    const index = withIndexLine(this.readIndex(), fact, today);
    writeText(path, `${factFrontmatter(fact, previous, today)}\n${fact.content.trim()}\n`);
    writeText(this.memoryPath("MEMORY.md"), index);
    return { created };
  }

  /** Adds one line to the day's activity log. Returns the log's vault-relative path. */
  appendLog(agent: string, entry: string, today: string, time: string): string {
    const logPath = `${AI_LOG_FOLDER}/${today}.md`;
    const path = resolveVaultPath(logPath, this.vaultRoot);
    if (!existsSync(path)) writeText(path, newLogFile(today));
    appendFileSync(path, `- ${time} · ${agent} · ${toSingleLine(entry)}\n`, "utf-8");
    return logPath;
  }

  private memoryPath(file: string): string {
    return resolveVaultPath(`${SHARED_MEMORY_FOLDER}/${file}`, this.vaultRoot);
  }

  private factPath(name: string): string {
    if (!/^[a-z0-9-]+$/.test(name)) throw new Error(`Invalid name '${name}': use a kebab-case slug.`);
    return this.memoryPath(`facts/${name}.md`);
  }
}

function isDocument(name: string): boolean {
  return Object.hasOwn(DOCUMENTS, name);
}

function readText(path: string): string {
  return readFileSync(path, "utf-8").replace(/\r\n/g, "\n");
}

function writeText(path: string, text: string): void {
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, text, "utf-8");
}

function toSingleLine(text: string): string {
  return text.replace(/\s+/g, " ").trim();
}

function factFrontmatter(fact: FactInput, previous: string, today: string): string {
  // Fields this tool doesn't manage (aliases, ...) survive an update untouched.
  const base = previous || `---\ntype: memory\nstatus: 🟢 current\ncreated: ${today}\ntags: [memory, fact]\n---\n`;
  const managed: Array<[string, string]> = [
    ["area", fact.area],
    ["updated", today],
    // A JSON string is also a valid quoted YAML string, so ":" and "[[" are safe.
    ["summary", JSON.stringify(toSingleLine(fact.summary))],
    ["source", JSON.stringify(toSingleLine(fact.source))],
    ["confidence", fact.confidence],
    ["author", readField(previous, "author") ?? `agent:${fact.agent}`],
  ];
  return managed.reduce((frontmatter, [key, value]) => setField(frontmatter, key, value), base);
}

function withIndexLine(index: string, fact: FactInput, today: string): string {
  const { frontmatter, body } = splitFrontmatter(index);
  const lines = body.trimEnd().split("\n");
  const heading = lines.findIndex((line) => line.trim() === "## Facts");
  if (heading === -1) throw new Error("MEMORY.md has no '## Facts' section, so nothing was saved.");

  const linkStart = `- [[${fact.name}]]`;
  const newLine = `${linkStart} — ${toSingleLine(fact.indexHook)}`;
  const existing = lines.findIndex((line) => line.startsWith(linkStart));
  if (existing !== -1) {
    lines[existing] = newLine;
  } else {
    const nextHeading = lines.findIndex((line, i) => i > heading && line.startsWith("## "));
    let insertAt = nextHeading === -1 ? lines.length : nextHeading;
    while (insertAt > heading + 1 && lines[insertAt - 1]!.trim() === "") insertAt--;
    lines.splice(insertAt, 0, newLine);
  }
  return `${setField(frontmatter, "updated", today)}${lines.join("\n")}\n`;
}

function newLogFile(today: string): string {
  return [
    "---",
    "type: log",
    "area: meta",
    "status: 🟢 current",
    `created: ${today}`,
    `updated: ${today}`,
    `summary: What AI agents did on ${today}, one line per action.`,
    "tags: [log, ai]",
    "author: agent:jarvis",
    "---",
    "",
    `# AI log · ${today}`,
    "",
    "",
  ].join("\n");
}
