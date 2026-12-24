import { execFile } from "node:child_process";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { resolve } from "node:path";
import { promisify } from "node:util";
import { MAX_SCRIPT_LENGTH } from "./content";

const run = promisify(execFile);

export async function renderLocalVideo(script: string, style: "blue" | "mint") {
  if (!script.trim() || script.length > MAX_SCRIPT_LENGTH) throw Error("Invalid presenter script");
  const cwd = await mkdtemp(resolve(tmpdir(), "jobfair-video-"));
  const env = Object.fromEntries(
    Object.entries(process.env).filter(([key]) =>
      /^(path|pathext|systemroot|windir|temp|tmp|userprofile|localappdata|appdata|programdata|programfiles|comspec|psmodulepath)$/i.test(
        key,
      ),
    ),
  );
  const options = {
    cwd,
    windowsHide: true,
    env: { ...env, NODE_ENV: process.env.NODE_ENV },
    timeout: 180_000,
  };
  try {
    // Only fixed paths and preset names are arguments. Visitor text never enters a command line.
    await writeFile(resolve(cwd, "script.txt"), script);
    await run(
      "powershell.exe",
      ["-NoProfile", "-NonInteractive", "-File", resolve("scripts/presenter/speech.ps1")],
      options,
    );
    await run(process.execPath, [resolve("scripts/presenter/render.cjs"), style], options);
    const data = await readFile(resolve(cwd, "result.mp4"));
    if (data.subarray(4, 8).toString() !== "ftyp") throw Error("Invalid output");
    return data;
  } catch {
    throw Error("Local animation failed. Check Windows Thai speech, FFmpeg and the renderer.");
  } finally {
    await rm(cwd, { recursive: true, force: true });
  }
}
