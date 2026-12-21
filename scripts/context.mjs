#!/usr/bin/env node
/**
 * Load current Cortex requirements and constraints via Antigravity PreInvocation
 * hook (debounced to invocationNum === 0 and hashed so ordinary Q&A gets zero
 * injection noise and unchanged snapshots do not bloat trajectories).
 */

import crypto from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

const MAX_SNAPSHOT_BYTES = 32 * 1024;
const SESSION_ID_RE = /^[A-Za-z0-9_-]+$/;
const IS_WIN = process.platform === "win32";
const WIN_ABS_RE = /^(?:[A-Za-z]:[\\/]|\\\\)/;

function toPosix(filePath) {
  return filePath.replace(/\\/g, "/");
}

function resolveHomeDir() {
  const envHome = process.env.HOME;
  if (envHome) {
    if (!IS_WIN && path.isAbsolute(envHome)) return envHome;
    if (IS_WIN && WIN_ABS_RE.test(envHome)) return envHome;
  }
  const fallback = (IS_WIN ? process.env.USERPROFILE : null) || os.homedir();
  if (!fallback || !path.isAbsolute(fallback)) {
    throw new Error("The user home directory must be absolute");
  }
  return fallback;
}

function assertNotSymlinked(realHome, sessionId, targetPath) {
  const sessionsDir = path.join(realHome, ".sessions");
  const sessionDir = path.join(sessionsDir, sessionId);
  const lexicalTarget = path.resolve(targetPath);
  for (const candidate of [sessionsDir, sessionDir, lexicalTarget]) {
    try {
      if (fs.lstatSync(candidate).isSymbolicLink()) {
        throw new Error(`Redirected session path is not allowed: ${candidate}`);
      }
    } catch (err) {
      if (err && err.code === "ENOENT") continue;
      throw err;
    }
  }
  if (fs.existsSync(lexicalTarget)) {
    const realTarget = fs.realpathSync(lexicalTarget);
    const same = IS_WIN
      ? realTarget.toLowerCase() === lexicalTarget.toLowerCase()
      : realTarget === lexicalTarget;
    if (!same) {
      throw new Error(`Redirected session file is not allowed: ${lexicalTarget}`);
    }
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

function debounceStatePath(event, sessionId) {
  if (typeof event.artifactDirectoryPath === "string" && event.artifactDirectoryPath.trim()) {
    return path.join(event.artifactDirectoryPath, "scratch", ".cortex_context_state.json");
  }
  const base = process.env.PLUGIN_DATA || path.join(os.tmpdir(), "cortex-context-state");
  const key = crypto.createHash("sha256").update(sessionId, "utf8").digest("hex").slice(0, 24);
  return path.join(base, `context-${key}.json`);
}

function readDebounceState(statePath) {
  try {
    return JSON.parse(fs.readFileSync(statePath, "utf8"));
  } catch {
    return null;
  }
}

function writeDebounceState(statePath, state) {
  try {
    fs.mkdirSync(path.dirname(statePath), { recursive: true });
    fs.writeFileSync(statePath, JSON.stringify(state), "utf8");
  } catch {
    // Non-fatal: fail open if scratch directory is unwritable
  }
}

export function loadContext(event) {
  if (!event || typeof event !== "object" || Array.isArray(event)) {
    throw new Error("Hook input must be a JSON object");
  }
  const hookName = event.hookEventName;
  if (hookName !== "PreInvocation") {
    return {};
  }
  // Fire once per user turn; default omitted proto3 zero to 0 and skip non-zero invocations.
  const invocationNum = event.invocationNum ?? 0;
  if (invocationNum !== 0) {
    return {};
  }
  const sessionId = event.conversationId;
  if (typeof sessionId !== "string" || !SESSION_ID_RE.test(sessionId)) {
    throw new Error("A valid host conversationId is required");
  }
  const realHome = fs.realpathSync(resolveHomeDir());
  const snapshotPath = path.join(realHome, ".sessions", sessionId, "context.md");
  const statePath = debounceStatePath(event, sessionId);
  const prevState = readDebounceState(statePath);

  let status = "missing";
  let hash = "missing";
  let content = "";

  try {
    assertNotSymlinked(realHome, sessionId, snapshotPath);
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
    prevState &&
    prevState.sessionId === sessionId &&
    prevState.status === status &&
    prevState.hash === hash;

  // Avoid creating scratch state files on ordinary Q&A or rewriting unchanged turns.
  if (!unchanged && (status !== "missing" || prevState !== null)) {
    writeDebounceState(statePath, { sessionId, status, hash });
  }

  // Zero injection noise when no context.md exists (e.g., ordinary Q&A or pre-task turns).
  if (status === "missing") {
    return {};
  }

  // When context.md exists and has not changed, emit a 1-line anchor (~20 tokens)
  // so post-compaction turns still know the exact file to re-read without duplicating up to 32 KiB.
  if (unchanged && status === "present") {
    return {
      injectSteps: [
        {
          systemMessage: {
            systemMessage: `Cortex active requirements (unchanged): ${toPosix(snapshotPath)} (re-read directly after compaction).`,
          },
        },
      ],
    };
  }

  if (unchanged && status === "empty") {
    return {};
  }

  const header = `Cortex Task Context | File: ${toPosix(snapshotPath)}\n`;
  return {
    injectSteps: [
      {
        systemMessage: {
          systemMessage: header + content,
        },
      },
    ],
  };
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
