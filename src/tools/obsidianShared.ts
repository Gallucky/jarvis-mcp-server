import { execFile } from "child_process";
import { promisify } from "util";

const exec = promisify(execFile);

// Full paths, so launching never depends on PATH. Defuddle is an npm global whose
// .cmd wrapper would need a shell, so its JS entry point is run with Node instead.
const OBSIDIAN_CLI_PATH = "C:/Program Files/Obsidian/Obsidian.com";
const DEFUDDLE_CLI_PATH = "C:/Users/admin/AppData/Roaming/npm/node_modules/defuddle/dist/cli.js";

// Never route these through `cmd /c`: it treats "&" and "|" inside an argument
// (a URL's query string, for example) as the start of a second command.
async function run(executable: string, args: string[]): Promise<string> {
  const { stdout, stderr } = await exec(executable, args, { timeout: 30_000, windowsHide: true });
  return (stdout || stderr).trim();
}

export function runObsidianCli(args: string[]): Promise<string> {
  return run(OBSIDIAN_CLI_PATH, args);
}

export function runDefuddle(args: string[]): Promise<string> {
  return run(process.execPath, [DEFUDDLE_CLI_PATH, ...args]);
}

export function errorText(error: unknown): string {
  return `Error: ${error instanceof Error ? error.message : String(error)}`;
}

/** Split a command string into argv, respecting double-quoted segments. */
export function tokenise(command: string): string[] {
  const tokens: string[] = [];
  let current = "";
  let inQuote = false;

  for (let i = 0; i < command.length; i++) {
    const ch = command[i]!;
    if (ch === '"') {
      inQuote = !inQuote;
    } else if (ch === " " && !inQuote) {
      if (current) { tokens.push(current); current = ""; }
    } else {
      current += ch;
    }
  }
  if (current) tokens.push(current);
  return tokens;
}
