import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { SharedMemory } from "../services/sharedMemory.js";
import {
  MemoryGetInputSchema,
  type MemoryGetInput,
  MemoryLogInputSchema,
  type MemoryLogInput,
  MemoryUpsertInputSchema,
  type MemoryUpsertInput,
} from "../schemas/memory.js";

const READ_ONLY = { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false };

const INDEX_DESCRIPTION = `Reads the index of Gal's shared AI memory: one line per fact.
Call this first when a task needs to know something about Gal, then open only the
facts that matter with memory_get.

Returns:
  The index as Markdown.`;

const GET_DESCRIPTION = `Reads one item from Gal's shared AI memory.

Args:
  - name (string): a fact's slug from memory_index, or one of:
    'profile' (who Gal is), 'now' (current focus and dates),
    'review' (contradictions waiting for Gal), 'rules' (how to use this memory)

Returns:
  The note as Markdown, or the list of known names if there is no match.`;

const UPSERT_DESCRIPTION = `Adds or updates one fact in Gal's shared AI memory and its index line,
or replaces the body of 'now' or 'review'.

Read 'rules' before the first write. Check memory_index first and update an existing
fact instead of adding a second one. If new information contradicts a fact, don't pick
a winner: add it to 'review' and tell Gal. Never store passwords, keys, account numbers
or health details.

Args:
  - name (string): fact slug, or 'now' / 'review'
  - agent (string): which AI is writing
  - content (string): Markdown body. For 'now' and 'review' it replaces everything
    below the frontmatter, so read the current text first and keep what still applies
  - summary, area, source, confidence, indexHook: required for facts

Returns:
  Confirmation. 'rules' and 'profile' are refused: suggest those changes to Gal.`;

const LOG_DESCRIPTION = `Adds one timestamped line to today's AI activity log in the vault
(_AI-SPACE/Logs/). Use after finishing something Gal may want to look back on.

Args:
  - agent (string): which AI is writing
  - entry (string): one short line, up to 500 characters. No secrets or health details

Returns:
  The log file's path.`;

function textResult(text: string) {
  return { content: [{ type: "text" as const, text }] };
}

function runSafely(action: () => string) {
  try {
    return textResult(action());
  } catch (error) {
    return { isError: true, ...textResult(`Error: ${error instanceof Error ? error.message : String(error)}`) };
  }
}

function localDateAndTime(now: Date): { today: string; time: string } {
  const pad = (value: number) => String(value).padStart(2, "0");
  return {
    today: `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`,
    time: `${pad(now.getHours())}:${pad(now.getMinutes())}`,
  };
}

export function getMemory(memory: SharedMemory, name: string): string {
  return memory.read(name) ?? `Nothing named '${name}'. Facts: ${memory.listFacts().join(", ") || "(none)"}.`;
}

export function upsertMemory(memory: SharedMemory, params: MemoryUpsertInput, today: string): string {
  const { name, agent, content, summary, area, source, confidence, indexHook } = params;
  if (["now", "review", "profile", "rules", "00-rules"].includes(name)) {
    memory.replaceDocument(name, content, today);
    return `Updated '${name}'.`;
  }
  if (!summary || !area || !source || !confidence || !indexHook) {
    throw new Error("A fact needs summary, area, source, confidence and indexHook.");
  }
  const fact = { name, agent, content, summary, area, source, confidence, indexHook };
  const { created } = memory.upsertFact(fact, today);
  return `${created ? "Added" : "Updated"} fact '${name}' and its index line.`;
}

/** Gal's shared AI memory (_MEMORY/ in the vault). Storage lives in services/sharedMemory.ts. */
export function registerMemoryTools(server: McpServer, memory: SharedMemory = new SharedMemory()): void {
  server.registerTool(
    "memory_index",
    { title: "Read Memory Index", description: INDEX_DESCRIPTION, inputSchema: {}, annotations: READ_ONLY },
    () => runSafely(() => memory.readIndex())
  );

  server.registerTool(
    "memory_get",
    { title: "Read Memory", description: GET_DESCRIPTION, inputSchema: MemoryGetInputSchema.shape, annotations: READ_ONLY },
    (params: MemoryGetInput) => runSafely(() => getMemory(memory, params.name))
  );

  server.registerTool(
    "memory_upsert",
    {
      title: "Save Memory",
      description: UPSERT_DESCRIPTION,
      inputSchema: MemoryUpsertInputSchema.shape,
      annotations: { readOnlyHint: false, destructiveHint: true, idempotentHint: true, openWorldHint: false },
    },
    (params: MemoryUpsertInput) => runSafely(() => upsertMemory(memory, params, localDateAndTime(new Date()).today))
  );

  server.registerTool(
    "memory_log",
    {
      title: "Log AI Activity",
      description: LOG_DESCRIPTION,
      inputSchema: MemoryLogInputSchema.shape,
      annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: false },
    },
    (params: MemoryLogInput) =>
      runSafely(() => {
        const { today, time } = localDateAndTime(new Date());
        return `Logged in '${memory.appendLog(params.agent, params.entry, today, time)}'.`;
      })
  );
}
