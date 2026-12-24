import { mkdir, readFile, rm, writeFile } from "node:fs/promises";
import path from "node:path";
import { env } from "./env";

/** Resolves a stored path and refuses anything outside the private folder. */
export function resolveStoragePath(relativePath: string) {
  const root = path.resolve(env().STORAGE_DIR);
  const resolved = path.resolve(root, relativePath);
  if (resolved !== root && !resolved.startsWith(root + path.sep)) {
    throw new Error("Storage path escapes the storage folder");
  }
  if (resolved === root) throw new Error("Storage path must name a file");
  return resolved;
}

export async function saveStoredFile(relativePath: string, data: Buffer) {
  const target = resolveStoragePath(relativePath);
  await mkdir(path.dirname(target), { recursive: true });
  await writeFile(target, data);
}

export async function readStoredFile(relativePath: string) {
  return readFile(resolveStoragePath(relativePath));
}

/** A file that is already gone counts as deleted. */
export async function deleteStoredFile(relativePath: string) {
  await rm(resolveStoragePath(relativePath), { force: true });
}
