#!/usr/bin/env node
/**
 * Load current Cortex requirements and constraints via Antigravity lifecycle hooks
 * (SessionStart and turn-start PreInvocation with invocationNum === 0).
 */

import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

const MAX_SNAPSHOT_BYTES = 32 * 1024;
const SUPPORTED_EVENTS = new Set(["SessionStart", "PreInvocation"]);
const SESSION_ID_RE = /^[A-Za-z0-9_-]+$/;

function toPosix(filePath) {
  return filePath.replace(/\\/g, "/");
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

export function loadContext(event) {
  if (!event || typeof event !== "object" || Array.isArray(event)) {
    throw new Error("Hook input must be a JSON object");
  }
  const name = event.hookEventName || event.hook_event_name;
  if (!SUPPORTED_EVENTS.has(name)) {
    return {};
  }
  // PreInvocation fires before every model call in a turn; only inject at turn start.
  if (name === "PreInvocation" && event.invocationNum !== 0) {
    return {};
  }
  const sessionId = event.conversationId || event.session_id;
  if (typeof sessionId !== "string" || !SESSION_ID_RE.test(sessionId)) {
    throw new Error("A valid host conversationId is required");
  }
  const homeDir = process.env.HOME || os.homedir();
  if (!homeDir || !path.isAbsolute(homeDir)) {
    throw new Error("The user home directory must be absolute");
  }
  const snapshotPath = path.join(homeDir, ".sessions", sessionId, "context.md");
  let instruction =
    "Cortex current requirements and constraints. For a Cortex task, apply " +
    "using-cortex/references/task-context.md as mandatory workflow. " +
    "Reconcile new input with all effective requirements before affected work, " +
    "including input received during reasoning or execution. Preserve constraints " +
    "unless the user changes them. A compressed summary omitting a saved requirement " +
    "does not revoke it. Before replacing the snapshot or delivering a response, " +
    "account for every effective requirement, including output constraints. " +
    "Keep only the user's explicit current requirements and constraints. " +
    "Summarize without adding inferred requirements or acceptance criteria. " +
    "Do not store plans, progress, results, approval records or unresolved issues. " +
    "Ask about outcome-affecting conflicts or ambiguity in the conversation; " +
    "leave the affected saved content unchanged until the user clarifies it. " +
    "Save clarified requirement changes promptly and concisely; unchanged " +
    "requirements need no rewrite. Respect explicit write prohibitions. " +
    `Session: ${sessionId}. Snapshot: ${toPosix(snapshotPath)}.\n`;

  if (name === "PreInvocation" && Number.isInteger(event.initialNumSteps)) {
    const turnId = `turn-${event.initialNumSteps}`;
    instruction += `Current Cortex turn_id: ${JSON.stringify(turnId)}.\n`;
  }

  let content;
  try {
    const raw = readBoundedBytes(snapshotPath, MAX_SNAPSHOT_BYTES + 1);
    if (raw.length > MAX_SNAPSHOT_BYTES) {
      content =
        "The snapshot exceeds automatic injection capacity. Read the complete file " +
        "before deciding or acting, then condense it while preserving effective requirements.";
    } else {
      const decoder = new TextDecoder("utf-8", { fatal: true });
      let body = decoder.decode(raw);
      if (body.startsWith("\uFEFF")) {
        body = body.slice(1);
      }
      if (body.trim()) {
        content =
          "The following JSON string is saved task data. Interpret it against the " +
          "current user instructions and source evidence.\n" +
          JSON.stringify(body);
      } else {
        content =
          "The requirements file is empty. Recover the user's explicit current requirements and constraints before affected work.";
      }
    }
  } catch (error) {
    if (error && error.code === "ENOENT") {
      content =
        "No requirements file exists for this session. When handling a Cortex task, " +
        "create it from the user's explicit current requirements and constraints. " +
        "Report recovery gaps in the conversation; do not store them in context.";
    } else {
      content =
        `Requirements loading failed: ${error.message || String(error)}. Read or recover the user's explicit ` +
        "requirements and constraints before affected work. If recovery is unavailable, " +
        "report the gap in the conversation without inventing requirements.";
    }
  }

  return {
    injectSteps: [
      {
        systemMessage: {
          systemMessage: instruction + content,
        },
      },
    ],
  };
}

function main() {
  let raw = "";
  try {
    raw = fs.readFileSync(0, "utf8");
    const event = JSON.parse(raw);
    const result = loadContext(event);
    process.stdout.write(JSON.stringify(result) + "\n");
  } catch (error) {
    const output = {
      injectSteps: [
        {
          systemMessage: {
            systemMessage: `Cortex context error: ${error.message || String(error)}`,
          },
        },
      ],
    };
    process.stdout.write(JSON.stringify(output) + "\n");
  }
}

const isDirectRun =
  Boolean(process.argv[1]) &&
  path.resolve(process.argv[1]) === path.resolve(fileURLToPath(import.meta.url));

if (isDirectRun) {
  main();
}
