import { realpathSync } from "fs";
import path from "path";
import { AI_READ_ONLY_FILES, FS_ALLOWED_PATHS, VAULT_PATH } from "../constants.js";

// Segments no tool may touch, even inside an otherwise-allowed directory. The
// project root is allowed, so without this a tool could read .env directly.
// Exact-segment match: deliberately does NOT block ".env.example" (no secrets).
const DENIED_SEGMENTS = new Set([".env", ".git"]);

export function isInside(parent: string, child: string): boolean {
    const relative = path.relative(parent, child);
    const climbsOut = relative === ".." || relative.startsWith(`..${path.sep}`);
    return !climbsOut && !path.isAbsolute(relative);
}

/**
 * Resolves symlinks, junctions and Windows 8.3 short names ("GALPRI~1"), so a path
 * is judged by where it really lands. The part that doesn't exist yet is kept as is.
 */
function toRealPath(target: string): string {
    const resolved = path.resolve(target);
    try {
        return realpathSync.native(resolved);
    } catch {
        const parent = path.dirname(resolved);
        return parent === resolved ? resolved : path.join(toRealPath(parent), path.basename(resolved));
    }
}

// Windows ignores case and trailing dots/spaces, so ".ENV" and ".env." open ".env".
function normalizeSegment(segment: string): string {
    return segment.toLowerCase().replace(/[. ]+$/, "");
}

function assertNoDeniedSegment(resolvedPath: string, originalPath: string): void {
    const segments = resolvedPath.slice(path.parse(resolvedPath).root.length).split(path.sep);
    // A colon after the drive letter addresses an NTFS alternate stream (".env::$DATA").
    const isDenied = segments.some((s) => s.includes(":") || DENIED_SEGMENTS.has(normalizeSegment(s)));
    if (isDenied) {
        throw new Error(`Access denied: '${originalPath}' matches a denied file/pattern (.env, .git).`);
    }
}

function assertInsideAny(allowedRoots: string[], checkPath: string): string {
    // Checked both before and after resolving links: realpath turns a stream name
    // or short name into something else, and neither form may be a denied one.
    assertNoDeniedSegment(path.resolve(checkPath), checkPath);
    const realPath = toRealPath(checkPath);
    assertNoDeniedSegment(realPath, checkPath);
    if (!allowedRoots.some((root) => isInside(toRealPath(root), realPath))) {
        throw new Error(`Access denied: '${checkPath}' is outside the allowed directories.`);
    }
    return realPath;
}

/** Throws unless the path is inside FS_ALLOWED_PATHS and not a denied file. */
export default function assertPathAllowed(checkPath: string): void {
    assertInsideAny(FS_ALLOWED_PATHS, checkPath);
}

/**
 * Like assertPathAllowed, and also refuses files only Gal may change. Covers their
 * parent folders too, so moving or deleting a whole folder can't get around it.
 */
export function assertWriteAllowed(checkPath: string): void {
    const realPath = assertInsideAny(FS_ALLOWED_PATHS, checkPath);
    const protectedFile = AI_READ_ONLY_FILES.find((file) => isInside(realPath, toRealPath(file)));
    if (protectedFile) {
        throw new Error(`Access denied: '${path.basename(protectedFile)}' is read-only for AIs. Suggest the change to Gal instead.`);
    }
}

/** Turns a vault-relative path into an absolute one, refusing anything outside the vault. */
export function resolveVaultPath(notePath: string, vaultRoot: string = VAULT_PATH): string {
    const absolutePath = path.join(vaultRoot, notePath);
    assertInsideAny([vaultRoot], absolutePath);
    return absolutePath;
}
