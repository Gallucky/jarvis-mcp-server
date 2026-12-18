/**
 * Line-based frontmatter edits. Deliberately not a YAML parser: rewriting one
 * field must leave every other line exactly as Gal (or another tool) wrote it.
 */

/** Splits a note. `frontmatter` keeps its `---` fences and trailing newline. */
export function splitFrontmatter(text: string): { frontmatter: string; body: string } {
  const frontmatter = /^---\n[\s\S]*?\n---(?:\n|$)/.exec(text)?.[0];
  if (!frontmatter) throw new Error("Note has no frontmatter, so it was left unchanged.");
  return { frontmatter, body: text.slice(frontmatter.length) };
}

export function readField(frontmatter: string, key: string): string | null {
  const line = frontmatter.split("\n").find((candidate) => candidate.startsWith(`${key}:`));
  return line ? line.slice(key.length + 1).trim() : null;
}

/** Replaces a one-line field, or adds it just before the closing fence. */
export function setField(frontmatter: string, key: string, value: string): string {
  const lines = frontmatter.trimEnd().split("\n");
  const existing = lines.findIndex((line) => line.startsWith(`${key}:`));
  if (existing === -1) lines.splice(lines.length - 1, 0, `${key}: ${value}`);
  else lines[existing] = `${key}: ${value}`;
  return `${lines.join("\n")}\n`;
}
