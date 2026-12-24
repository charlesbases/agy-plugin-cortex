#!/usr/bin/env node
/**
 * Load active Cortex requirements from <artifactDirectoryPath>/scratch/context.md
 * via Antigravity's PreInvocation hook (debounced to invocationNum === 0 and hashed).
 */

import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const MAX_SNAPSHOT_BYTES = 32 * 1024;
const IS_WIN = process.platform === "win32";

function toPosix(filePath) {
  return filePath.replace(/\\/g, "/");
}

function assertNotRedirected(targetPath, label) {
  const lexical = path.resolve(targetPath);
  try {
    if (fs.lstatSync(lexical).isSymbolicLink()) {
      throw new Error(`Redirected ${label} is not allowed: ${lexical}`);
    }
  } catch (err) {
    if (err && err.code === "ENOENT") return;
    throw err;
  }
  const real = fs.realpathSync(lexical);
  const same = IS_WIN
    ? real.toLowerCase() === lexical.toLowerCase()
    : real === lexical;
  if (!same) {
    throw new Error(`Redirected ${label} is not allowed: ${lexical}`);
  }
}

function readBoundedBytes(filePath, maxBytes) {
  const fd = fs.openSync(filePath, "r");
  try {
    const buffer = Buffer.alloc(maxBytes);
    let offset = 0;
    while (offset < maxBytes) {
      const read = fs.readSync(fd, buffer, offset, maxBytes - offset, null);
      if (read <= 0) break;
      offset += read;
    }
    return buffer.subarray(0, offset);
  } finally {
    fs.closeSync(fd);
  }
}

function readState(statePath) {
  assertNotRedirected(statePath, "scratch state file");
  try {
    return JSON.parse(fs.readFileSync(statePath, "utf8"));
  } catch {
    return null;
  }
}

function writeState(statePath, state) {
  try {
    assertNotRedirected(statePath, "scratch state file");
    fs.mkdirSync(path.dirname(statePath), { recursive: true });
    fs.writeFileSync(statePath, JSON.stringify(state), "utf8");
  } catch {
    // Non-fatal: fail open if scratch directory is unwritable or redirected
  }
}

function injectMessage(message) {
  return {
    injectSteps: [
      {
        systemMessage: {
          systemMessage: message,
        },
      },
    ],
  };
}

export function loadContext(event) {
  if (!event || typeof event !== "object" || Array.isArray(event)) {
    throw new Error("Hook input must be a JSON object");
  }
  if (event.hookEventName !== "PreInvocation") {
    return {};
  }
  if ((event.invocationNum ?? 0) !== 0) {
    return {};
  }
  const artDir = typeof event.artifactDirectoryPath === "string" ? event.artifactDirectoryPath.trim() : "";
  if (!artDir || !path.isAbsolute(artDir) || !fs.existsSync(artDir)) {
    return {};
  }

  const realArtDir = fs.realpathSync(artDir);
  const scratchDir = path.join(realArtDir, "scratch");
  const snapshotPath = path.join(scratchDir, "context.md");
  const statePath = path.join(scratchDir, ".cortex_context_state.json");

  // Validate scratch directory before reading or writing any state or snapshot files.
  try {
    assertNotRedirected(scratchDir, "scratch path");
  } catch (error) {
    return injectMessage(
      `Cortex Task Context | File: ${toPosix(snapshotPath)}\nFailed to read requirements snapshot: ${error.message || String(error)}.`
    );
  }

  let prevState = null;
  let stateSafe = true;
  try {
    prevState = readState(statePath);
  } catch {
    stateSafe = false;
  }

  let status = "missing";
  let hash = "missing";
  let content = "";

  try {
    assertNotRedirected(snapshotPath, "scratch file");
    const raw = readBoundedBytes(snapshotPath, MAX_SNAPSHOT_BYTES + 1);
    hash = crypto.createHash("sha256").update(raw).digest("hex");
    if (raw.length > MAX_SNAPSHOT_BYTES) {
      status = "oversized";
      content =
        "Snapshot exceeds 32 KiB. Read the full file and condense it without losing effective user requirements.";
    } else {
      let body = new TextDecoder("utf-8", { fatal: true }).decode(raw);
      if (body.startsWith("\uFEFF")) body = body.slice(1);
      if (body.trim()) {
        status = "present";
        content = "Saved user requirements & constraints (JSON string):\n" + JSON.stringify(body);
      } else {
        status = "empty";
        content = "The requirements snapshot is empty. Recover explicit user requirements before affected work.";
      }
    }
  } catch (error) {
    if (error && error.code === "ENOENT") {
      status = "missing";
      hash = "missing";
    } else {
      status = "error";
      hash = `error:${error.message || String(error)}`;
      content = `Failed to read requirements snapshot: ${error.message || String(error)}.`;
    }
  }

  const unchanged =
    stateSafe &&
    prevState &&
    prevState.status === status &&
    prevState.hash === hash;

  if (stateSafe && !unchanged && (status !== "missing" || prevState !== null)) {
    writeState(statePath, { status, hash });
  }

  if (status === "missing") {
    return {};
  }

  if (unchanged && status === "present") {
    return injectMessage(
      `Cortex active requirements (unchanged): ${toPosix(snapshotPath)} (re-read directly after compaction).`
    );
  }

  if (unchanged && status === "oversized") {
    return injectMessage(
      `Cortex active requirements (oversized >32 KiB): ${toPosix(snapshotPath)} (read and condense).`
    );
  }

  if (unchanged && (status === "empty" || status === "error")) {
    return {};
  }

  return injectMessage(`Cortex Task Context | File: ${toPosix(snapshotPath)}\n${content}`);
}

function main() {
  try {
    const raw = fs.readFileSync(0, "utf8");
    const result = loadContext(JSON.parse(raw));
    process.stdout.write(JSON.stringify(result) + "\n");
  } catch (error) {
    process.stderr.write(`Cortex context error: ${error.message || String(error)}\n`);
    process.stdout.write("{}\n");
  }
}

function isDirectEntry() {
  if (!process.argv[1]) return false;
  try {
    const a = fs.realpathSync(path.resolve(process.argv[1]));
    const b = fs.realpathSync(fileURLToPath(import.meta.url));
    return IS_WIN ? a.toLowerCase() === b.toLowerCase() : a === b;
  } catch {
    return false;
  }
}

if (isDirectEntry()) {
  main();
}
