import { z } from "zod";

const agentField = z
  .string()
  .regex(/^[a-z0-9-]+$/, "must be lowercase letters, digits and hyphens")
  .describe("Which AI is writing, e.g. 'claude-app', 'claude-code', 'codex'");

const nameField = z
  .string()
  .regex(/^[a-z0-9-]+$/, "must be a kebab-case slug (lowercase letters, digits, hyphens)");

export const MemoryGetInputSchema = z
  .object({
    name: nameField.describe("A fact's slug from the index, or 'profile', 'now', 'review' or 'rules'"),
  })
  .strict();
export type MemoryGetInput = z.infer<typeof MemoryGetInputSchema>;

export const MemoryUpsertInputSchema = z
  .object({
    name: nameField.describe("The fact's slug, e.g. 'driving-license', or 'now' / 'review'"),
    agent: agentField,
    content: z
      .string()
      .min(1)
      .refine((text) => !text.trimStart().startsWith("---"), "must not include frontmatter")
      .describe("Markdown body without frontmatter. For 'now' and 'review' this replaces the whole body"),
    summary: z.string().min(1).optional().describe("Facts only: one-line summary"),
    area: nameField.optional().describe("Facts only: e.g. 'psychometric', 'work', 'personal', 'meta'"),
    source: z.string().min(1).optional().describe("Facts only: where it comes from, e.g. 'Gal in chat, 2026-12-18'"),
    confidence: z.enum(["high", "medium", "low"]).optional().describe("Facts only"),
    indexHook: z.string().min(1).optional().describe("Facts only: the short text shown next to its link in the index"),
  })
  .strict();
export type MemoryUpsertInput = z.infer<typeof MemoryUpsertInputSchema>;

export const MemoryLogInputSchema = z
  .object({
    agent: agentField,
    entry: z.string().min(1).max(500).describe("One short line: what was done and where"),
  })
  .strict();
export type MemoryLogInput = z.infer<typeof MemoryLogInputSchema>;
