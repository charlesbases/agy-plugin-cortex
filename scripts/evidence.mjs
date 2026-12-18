#!/usr/bin/env node
/**
 * Save source code evidence receipts by investigation batch, manage implementation
 * acceptance checklists (acceptance.md), and enforce Cortex checkpoints via
 * Antigravity lifecycle hooks (SessionStart, PreInvocation, PreToolUse, Stop).
 */

import crypto from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

const OBLIGATIONS = {
  behavior: ["entry", "flow", "boundary"],
  defect: ["entry", "preconditions", "failure_path"],
  root_cause: ["entry", "failure_path", "symptom"],
  necessity: ["current_contract", "caller", "alternatives"],
};
const STATUSES = new Set(["confirmed", "refuted", "inferred", "unresolved"]);
const RESULT_STATUSES = new Set(["passed", "failed", "not_run", "insufficient"]);
const ISSUE_STATUSES = new Set(["fixed", "unverified", "open"]);
const UNIT_BYTES = 4096;
const BATCH_BYTES = 16384;
const MAX_INPUT_BYTES = 131072;
const PATCH_TOOLS = new Set([
  "edit_file",
  "write_file",
  "replace_file_content",
  "multi_replace_file_content",
  "write_to_file",
]);
const SESSION_ID_RE = /^[A-Za-z0-9_-]+$/;
const CHECKLIST_ID_RE = /^[FCV][1-9][0-9]*$/;
const SHA256_RE = /^[0-9a-f]{64}$/;
const IS_WIN = process.platform === "win32";
const SLEEP_BUF = new Int32Array(new SharedArrayBuffer(4));

export class EvidenceError extends Error {
  constructor(message) {
    super(message);
    this.name = "EvidenceError";
  }
}

function isPlainObject(value) {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

function requireText(value, name) {
  if (typeof value !== "string" || !value.trim()) {
    throw new EvidenceError(`${name} must be a non-empty string`);
  }
  return value;
}

function requireList(value, name) {
  if (!Array.isArray(value)) {
    throw new EvidenceError(`${name} must be a list`);
  }
  return value;
}

function toPosix(filePath) {
  return filePath.replace(/\\/g, "/");
}

function sha256Buffer(buf) {
  return crypto.createHash("sha256").update(buf).digest("hex");
}

function sha256Text(text) {
  return crypto.createHash("sha256").update(text, "utf8").digest("hex");
}

function canonicalJson(value) {
  if (value === null || typeof value !== "object") {
    return JSON.stringify(value);
  }
  if (Array.isArray(value)) {
    return "[" + value.map(canonicalJson).join(",") + "]";
  }
  const keys = Object.keys(value).sort();
  return "{" + keys.map((k) => JSON.stringify(k) + ":" + canonicalJson(value[k])).join(",") + "}";
}

function shellQuote(arg) {
  if (/^[A-Za-z0-9_./:-]+$/.test(arg)) {
    return arg;
  }
  return `'${arg.replace(/'/g, "'\"'\"'")}'`;
}

function resolveSafe(filePath) {
  const abs = path.resolve(filePath);
  try {
    return fs.realpathSync(abs);
  } catch {
    return abs;
  }
}

function samePath(a, b) {
  const pa = resolveSafe(a);
  const pb = resolveSafe(b);
  return IS_WIN ? pa.toLowerCase() === pb.toLowerCase() : pa === pb;
}

function sleepMs(ms) {
  Atomics.wait(SLEEP_BUF, 0, 0, ms);
}

function loadInput() {
  const raw = fs.readFileSync(0);
  if (raw.length > MAX_INPUT_BYTES) {
    throw new EvidenceError("Input exceeds 128 KiB");
  }
  const text = new TextDecoder("utf-8", { fatal: true }).decode(raw);
  let value;
  try {
    value = JSON.parse(text);
  } catch (err) {
    throw new EvidenceError(`Invalid JSON input: ${err.message}`);
  }
  if (!isPlainObject(value)) {
    throw new EvidenceError("Input must be a JSON object");
  }
  return value;
}

function defaultHomeDir() {
  const home = process.env.HOME || os.homedir();
  if (!home || !path.isAbsolute(home)) {
    throw new EvidenceError("The user home directory must be absolute");
  }
  return home;
}

export function databasePath(dataDir, sessionId) {
  requireText(sessionId, "session_id");
  const key = sha256Text(sessionId);
  return path.join(path.resolve(dataDir), "evidence", `${key}.json`);
}

function validateStoredState(state) {
  if (!isPlainObject(state) || state.schema_version !== 1) {
    throw new EvidenceError("Unsupported evidence state schema");
  }
  if (!isPlainObject(state.receipts)) {
    throw new EvidenceError("Invalid persisted receipts");
  }
  for (const field of ["active", "hook_seen"]) {
    if (typeof state[field] !== "boolean") {
      throw new EvidenceError(`Invalid persisted ${field}`);
    }
  }
  requireText(state.workspace, "stored workspace");
  if (!path.isAbsolute(state.workspace) || typeof state.scope !== "string") {
    throw new EvidenceError("Invalid persisted workspace/scope");
  }
  if (!("checkpoint" in state) || (state.checkpoint !== null && !isPlainObject(state.checkpoint))) {
    throw new EvidenceError("Invalid persisted checkpoint");
  }
  if (!("continued_turn" in state) || (state.continued_turn !== null && typeof state.continued_turn !== "string")) {
    throw new EvidenceError("Invalid persisted continuation");
  }
  if ("current_turn" in state && state.current_turn !== null && typeof state.current_turn !== "string") {
    throw new EvidenceError("Invalid persisted current_turn");
  }
  if ("delivery" in state && state.delivery !== undefined) {
    const delivery = state.delivery;
    if (!isPlainObject(delivery)) {
      throw new EvidenceError("Invalid pending delivery");
    }
    requireText(delivery.turn_id, "stored delivery turn_id");
    if (delivery.source_turn !== undefined && delivery.source_turn !== null) {
      requireText(delivery.source_turn, "stored source turn_id");
    }
    if ("report" in delivery && delivery.report !== undefined) {
      requireText(delivery.report, "stored delivery report");
    }
  }
  for (const [receiptId, receipt] of Object.entries(state.receipts)) {
    if (!isPlainObject(receipt) || receipt.id !== receiptId) {
      throw new EvidenceError("Invalid persisted receipt identity");
    }
    const rPath = requireText(receipt.path, "stored receipt path");
    const digest = requireText(receipt.sha256, "stored receipt hash");
    if (!path.isAbsolute(rPath) || !SHA256_RE.test(digest)) {
      throw new EvidenceError("Invalid persisted receipt path/hash");
    }
    const { start, end } = receipt;
    if (!Number.isInteger(start) || !Number.isInteger(end) || start < 1 || end < start) {
      throw new EvidenceError("Invalid persisted receipt range");
    }
  }
}

function acquireLock(storePath, timeoutMs = 5000) {
  fs.mkdirSync(path.dirname(storePath), { recursive: true });
  const lockPath = `${storePath}.lock`;
  const deadline = Date.now() + timeoutMs;
  while (true) {
    try {
      const fd = fs.openSync(lockPath, "wx");
      fs.writeSync(fd, `${process.pid}\n`);
      fs.closeSync(fd);
      return lockPath;
    } catch (err) {
      if (err && err.code === "EEXIST") {
        try {
          const stat = fs.statSync(lockPath);
          if (Date.now() - stat.mtimeMs > 30000) {
            fs.unlinkSync(lockPath);
            continue;
          }
        } catch {
          continue;
        }
        if (Date.now() >= deadline) {
          throw new EvidenceError("Timed out waiting for evidence store lock");
        }
        sleepMs(10);
        continue;
      }
      throw err;
    }
  }
}

function releaseLock(lockPath) {
  try {
    fs.unlinkSync(lockPath);
  } catch {
    // Ignore if already removed
  }
}

function atomicWriteBytes(targetPath, buffer) {
  const dir = path.dirname(targetPath);
  fs.mkdirSync(dir, { recursive: true });
  const tmpName = `.tmp-${process.pid}-${Date.now()}-${crypto.randomBytes(6).toString("hex")}`;
  const tmpPath = path.join(dir, tmpName);
  try {
    fs.writeFileSync(tmpPath, buffer);
    fs.renameSync(tmpPath, targetPath);
  } finally {
    try {
      if (fs.existsSync(tmpPath)) fs.unlinkSync(tmpPath);
    } catch {
      // Best-effort cleanup
    }
  }
}

function withStore(storePath, workspace, fn) {
  const lockPath = acquireLock(storePath);
  let state;
  try {
    if (fs.existsSync(storePath)) {
      let parsed;
      try {
        parsed = JSON.parse(fs.readFileSync(storePath, "utf8"));
      } catch (err) {
        throw new EvidenceError(`Corrupted evidence state: ${err.message}`);
      }
      validateStoredState(parsed);
      if (!samePath(workspace, parsed.workspace)) {
        throw new EvidenceError("Session workspace does not match stored evidence");
      }
      state = parsed;
    } else {
      state = {
        schema_version: 1,
        workspace: resolveSafe(workspace),
        scope: "",
        active: false,
        receipts: {},
        checkpoint: null,
        continued_turn: null,
        current_turn: null,
        hook_seen: false,
      };
    }
    let saveNeeded = true;
    try {
      const outcome = fn(state);
      atomicWriteBytes(storePath, Buffer.from(JSON.stringify(state), "utf8"));
      saveNeeded = false;
      return outcome;
    } catch (err) {
      if (saveNeeded && state) {
        try {
          atomicWriteBytes(storePath, Buffer.from(JSON.stringify(state), "utf8"));
        } catch {
          // Do not mask original error
        }
      }
      throw err;
    }
  } finally {
    releaseLock(lockPath);
  }
}

function splitLinesKeepEnds(text) {
  if (!text) return [];
  const matches = text.match(/[^\r\n]*(?:\r\n|\n|\r|$)/g);
  if (!matches) return [];
  if (matches.length > 0 && matches[matches.length - 1] === "") {
    matches.pop();
  }
  return matches;
}

function readBatch(state, doc) {
  if (!isPlainObject(doc)) {
    throw new EvidenceError("Read input must be an object");
  }
  const scope = requireText(doc.scope, "scope");
  const files = requireList(doc.files, "files");
  if (files.length === 0) {
    throw new EvidenceError("files must not be empty");
  }
  if (scope !== state.scope) {
    state.receipts = {};
  }
  state.scope = scope;
  state.active = true;
  state.checkpoint = null;
  if (!state.delivery) {
    state.continued_turn = null;
  }
  const output = [];
  let total = 0;
  for (const item of files) {
    if (!isPlainObject(item)) {
      throw new EvidenceError("Each file range must be an object");
    }
    const rawPath = requireText(item.path, "path");
    const candidate = path.isAbsolute(rawPath) ? rawPath : path.join(state.workspace, rawPath);
    let resolved;
    try {
      resolved = fs.realpathSync(candidate);
    } catch {
      throw new EvidenceError(`File not found: ${candidate}`);
    }
    const { start, end } = item;
    if (!Number.isInteger(start) || !Number.isInteger(end) || start < 1 || end < start) {
      throw new EvidenceError("start/end must be positive, ordered line numbers");
    }
    const raw = fs.readFileSync(resolved);
    let decoded;
    try {
      decoded = new TextDecoder("utf-8", { fatal: true }).decode(raw);
    } catch (err) {
      throw new EvidenceError(`Invalid UTF-8 in ${resolved}: ${err.message}`);
    }
    if (decoded.startsWith("\uFEFF")) {
      decoded = decoded.slice(1);
    }
    const lines = splitLinesKeepEnds(decoded);
    if (end > lines.length) {
      throw new EvidenceError(`Range exceeds file length: ${resolved}`);
    }
    const content = lines.slice(start - 1, end).join("");
    const size = Buffer.byteLength(content, "utf8");
    if (size > UNIT_BYTES || total + size > BATCH_BYTES) {
      throw new EvidenceError("Use ranges <= 4 KiB and batches <= 16 KiB");
    }
    total += size;
    const digest = sha256Buffer(raw);
    const identity = `${resolved}\0${start}\0${end}\0${digest}`;
    const receiptId = sha256Text(identity).slice(0, 24);
    const receipt = {
      id: receiptId,
      path: resolved,
      start,
      end,
      sha256: digest,
      read_at: Date.now() / 1000,
    };
    output.push({ ...receipt, content });
  }
  // Register receipts atomically only after the entire batch succeeds.
  for (const receipt of output) {
    const { content: _content, ...meta } = receipt;
    state.receipts[receipt.id] = meta;
  }
  return { scope, receipts: output, source_bytes: total };
}

function validateCheckpoint(state, doc) {
  if (!isPlainObject(doc)) {
    throw new EvidenceError("Checkpoint input must be an object");
  }
  const purpose = requireText(doc.purpose, "purpose");
  if (purpose !== "analysis" && purpose !== "change") {
    throw new EvidenceError("purpose must be analysis or change");
  }
  if ("plan_file" in doc) {
    requireText(doc.plan_file, "plan_file");
    requireText(doc.turn_id, "turn_id");
  }
  const claims = requireList(doc.claims, "claims");
  if (claims.length === 0) {
    throw new EvidenceError("claims must not be empty");
  }
  const errors = [];
  const statuses = {};
  const referenced = new Set();
  for (const claim of claims) {
    if (!isPlainObject(claim)) {
      throw new EvidenceError("Each claim must be an object");
    }
    const claimId = requireText(claim.id, "claim.id");
    requireText(claim.text, "claim.text");
    if (claimId in statuses) {
      throw new EvidenceError(`Duplicate claim id: ${claimId}`);
    }
    const kind = requireText(claim.kind, "claim.kind");
    const status = requireText(claim.status, "claim.status");
    if (!(kind in OBLIGATIONS) || !STATUSES.has(status)) {
      throw new EvidenceError(`Invalid claim kind/status: ${claimId}`);
    }
    statuses[claimId] = status;
    const gaps = requireList(claim.gaps, "claim.gaps");
    for (const gap of gaps) {
      requireText(gap, "gap");
    }
    const checks = claim.checks;
    const allowedChecks = new Set(OBLIGATIONS[kind]);
    if (!isPlainObject(checks) || Object.keys(checks).some((k) => !allowedChecks.has(k))) {
      throw new EvidenceError(`Invalid checks for ${claimId}`);
    }
    if ((status === "confirmed" || status === "refuted") && gaps.length > 0) {
      errors.push(`${claimId}: established claim still has evidence gaps`);
    }
    if ((status === "inferred" || status === "unresolved") && gaps.length === 0) {
      errors.push(`${claimId}: uncertain claim must identify its evidence gap`);
    }
    for (const obligation of OBLIGATIONS[kind]) {
      const check = checks[obligation];
      if (check === undefined || check === null) {
        if (status === "confirmed" || status === "refuted") {
          errors.push(`${claimId}: missing ${obligation}`);
        }
        continue;
      }
      if (!isPlainObject(check)) {
        throw new EvidenceError(`${claimId}.${obligation} must be an object`);
      }
      requireText(check.reason, "check.reason");
      const receiptIds = requireList(check.receipts, "check.receipts");
      if (receiptIds.length === 0) {
        errors.push(`${claimId}.${obligation}: no source receipts`);
      }
      for (const receiptId of receiptIds) {
        requireText(receiptId, "receipt id");
        referenced.add(receiptId);
      }
    }
  }
  const digests = new Map();
  for (const receiptId of [...referenced].sort()) {
    const receipt = state.receipts[receiptId];
    if (!receipt) {
      errors.push(`Unknown receipt: ${receiptId}`);
      continue;
    }
    const rPath = receipt.path;
    if (!digests.has(rPath)) {
      try {
        digests.set(rPath, sha256Buffer(fs.readFileSync(rPath)));
      } catch {
        digests.set(rPath, null);
      }
    }
    if (digests.get(rPath) !== receipt.sha256) {
      errors.push(`Stale receipt: ${receiptId} (${rPath})`);
    }
  }
  const constraints = requireList(doc.constraints ?? [], "constraints");
  for (const constraint of constraints) {
    if (!isPlainObject(constraint)) {
      throw new EvidenceError("Each constraint must be an object");
    }
    const name = requireText(constraint.name, "constraint.name");
    requireText(constraint.source, "constraint.source");
    if (!("expected" in constraint) || !("proposed" in constraint)) {
      throw new EvidenceError("Constraint requires expected and proposed values");
    }
    if (canonicalJson(constraint.expected) !== canonicalJson(constraint.proposed)) {
      errors.push(`Changed declared constraint: ${name}`);
    }
  }
  if (purpose === "change") {
    const basis = requireList(doc.basis ?? [], "basis");
    const requirement = doc.user_requirement ?? "";
    if (basis.length === 0 && !(typeof requirement === "string" && requirement.trim())) {
      errors.push("Change requires established basis or an explicit user requirement");
    }
    for (const claimId of basis) {
      if (typeof claimId !== "string" || statuses[claimId] !== "confirmed") {
        errors.push(`Change basis is not confirmed: ${claimId}`);
      }
    }
  }
  return {
    ok: errors.length === 0,
    purpose,
    claims: statuses,
    errors,
    meaning: "Structural evidence checks only; not proof of semantic correctness or approval.",
  };
}

function sourceCheckpoint(state) {
  if (!state.active) {
    return { ok: true, errors: [] };
  }
  if (!state.checkpoint) {
    return { ok: false, errors: ["No evidence checkpoint for the active investigation"] };
  }
  return validateCheckpoint(state, state.checkpoint);
}

export function sessionFile(sessionId, filename) {
  if (typeof sessionId !== "string" || !SESSION_ID_RE.test(sessionId)) {
    throw new EvidenceError("A valid host session_id is required");
  }
  const home = resolveSafe(defaultHomeDir());
  const sessionDir = path.join(home, ".sessions", sessionId);
  const target = path.join(sessionDir, filename);
  // Reject symlinks on the target file or its parent directories.
  if (fs.existsSync(target)) {
    const real = fs.realpathSync(target);
    if (!samePath(real, target)) {
      throw new EvidenceError(`Redirected session file: ${target}`);
    }
  } else if (fs.existsSync(sessionDir)) {
    const realDir = fs.realpathSync(sessionDir);
    if (!samePath(realDir, sessionDir)) {
      throw new EvidenceError(`Redirected session directory: ${sessionDir}`);
    }
  }
  return target;
}

function reportLabels(presentation) {
  const labels = {
    passed: "通过",
    failed: "失败",
    not_run: "未验证",
    insufficient: "证据不足",
    pending: "待验证",
    issue: "问题",
    fixed: "已修且复验通过",
    unverified: "已修待复验",
    open: "未解决",
    acceptance_passed: "验收通过",
    acceptance_incomplete: "验收未完成",
    not_delivered: "本轮未交付",
    method: "验证方法",
    result: "验证结果",
    fix: "修正",
    retest: "复验",
    previous_retest: "上次复验",
    observed: "首次观察",
  };
  if (presentation === undefined || presentation === null) {
    return labels;
  }
  if (presentation === "en") {
    const en = {};
    for (const key of Object.keys(labels)) {
      en[key] = key.replace(/_/g, " ");
    }
    return en;
  }
  if (!isPlainObject(presentation) || Object.keys(presentation).some((k) => !(k in labels))) {
    throw new EvidenceError("presentation must be en or a mapping of report labels");
  }
  const custom = {};
  for (const [key, value] of Object.entries(labels)) {
    custom[key] = requireText(presentation[key] ?? value, key).trim();
  }
  return custom;
}

function taskOutcome(task) {
  if (task.pause) return "not_delivered";
  const allPassed = Object.values(task.items).every((point) => point.status === "passed");
  return allPassed ? "passed" : "incomplete";
}

function statusLink(filePath, labels, outcome) {
  const key = outcome === "not_delivered" ? "not_delivered" : `acceptance_${outcome}`;
  let target = toPosix(filePath);
  if (/\s|[()]/.test(target)) {
    target = `<${target}>`;
  }
  return `[${labels[key]}](${target})`;
}

function renderChecklist(task) {
  const labels = reportLabels(task.presentation);
  const outcome = taskOutcome(task);
  const key = outcome === "not_delivered" ? "not_delivered" : `acceptance_${outcome}`;
  const lines = [`# ${task.title}`, "", labels[key], ""];
  if (task.pause) {
    lines.push(task.pause, "");
  }
  for (const [itemId, point] of Object.entries(task.items)) {
    const status = point.status ?? "pending";
    const mark = status === "passed" ? "x" : " ";
    lines.push(`- [${mark}] ${itemId}\u3000${point.criterion}`);
    lines.push(`  - ${labels.method}\u3000${point.method}`);
    let result = labels[status];
    if (point.evidence) {
      result += "\u3000" + point.evidence;
    }
    lines.push(`  - ${labels.result}\u3000${result}`);
    for (const [name, issue] of Object.entries(point.issues ?? {})) {
      lines.push(`  - ${labels.issue} [${labels[issue.status]}]\u3000${name}`);
      if (issue.observed) {
        lines.push(`    - ${labels.observed}\u3000${issue.observed}`);
      }
      if (issue.fix) {
        lines.push(`    - ${labels.fix}\u3000${issue.fix}`);
      }
      if (issue.retest) {
        const retestKey = issue.status === "fixed" ? "retest" : "previous_retest";
        lines.push(`    - ${labels[retestKey]}\u3000${issue.retest}`);
      }
      if (issue.status !== "fixed") {
        lines.push(`    - ${issue.reason}`);
      }
    }
  }
  const normalized = lines.map((line) => line.split(/\r?\n/).join(" ")).join("\n") + "\n";
  return Buffer.from(normalized, "utf8");
}

function publishChecklist(filePath, task) {
  const content = renderChecklist(task);
  const digest = sha256Buffer(content);
  let unchanged = false;
  try {
    unchanged = fs.readFileSync(filePath).equals(content);
  } catch {
    unchanged = false;
  }
  if (!unchanged) {
    atomicWriteBytes(filePath, content);
  }
  task.sha256 = digest;
}

function invalidatePoint(point) {
  delete point.status;
  delete point.evidence;
  for (const issue of Object.values(point.issues ?? {})) {
    if (issue.status === "fixed") {
      issue.status = "unverified";
      issue.reason = "Further changes require a new retest";
    }
  }
}

function invalidatePoints(task, affected) {
  for (const itemId of affected) {
    if (typeof itemId !== "string" || !(itemId in task.items)) {
      throw new EvidenceError(`Unknown affected checklist item: ${itemId}`);
    }
    invalidatePoint(task.items[itemId]);
  }
}

function checklistItems(rows, previous) {
  const items = {};
  for (const row of requireList(rows, "items")) {
    if (!isPlainObject(row)) {
      throw new EvidenceError("Each checklist item must be an object");
    }
    const itemId = requireText(row.id, "item.id");
    if (!CHECKLIST_ID_RE.test(itemId) || itemId in items) {
      throw new EvidenceError(`Invalid or duplicate checklist ID: ${itemId}`);
    }
    const point = {
      criterion: requireText(row.criterion, "item.criterion").trim(),
      method: requireText(row.method, "item.method").trim(),
    };
    const saved = structuredClone(previous[itemId] ?? {});
    if (saved.criterion !== point.criterion || saved.method !== point.method) {
      invalidatePoint(saved);
    }
    Object.assign(saved, point);
    items[itemId] = saved;
  }
  if (Object.keys(items).length === 0) {
    throw new EvidenceError("The authorized checklist must contain at least one item");
  }
  return items;
}

function beginDelivery(state, doc, acceptancePath) {
  const turnId = requireText(doc.turn_id, "turn_id");
  const taskId = requireText(doc.task, "task");
  const current = state.acceptance_task ?? null;
  const resume = current !== null && current.id === taskId;
  let outstanding = [];
  if (current && !resume) {
    if (doc.replaces !== current.id) {
      throw new EvidenceError(`Starting a different task requires replaces=${current.id}`);
    }
    outstanding = Object.entries(current.items)
      .filter(([, point]) => point.status !== "passed")
      .map(([key]) => key);
    if (outstanding.length === 0 && (current.pause || state.delivery)) {
      outstanding = ["delivery"];
    }
  } else if (!current && fs.existsSync(acceptancePath)) {
    outstanding = ["delivery"];
  }
  if (outstanding.length > 0) {
    const handoff = doc.handoff;
    const missing = outstanding.filter(
      (key) => !isPlainObject(handoff) || typeof handoff[key] !== "string" || !handoff[key].trim()
    );
    if (missing.length > 0) {
      throw new EvidenceError("Record the authorized handoff for: " + missing.join(", "));
    }
  }
  const task = resume ? structuredClone(current) : { id: taskId, items: {} };
  if ("items" in doc || !resume) {
    const title = requireText(doc.title, "title").trim();
    const items = checklistItems(doc.items, task.items);
    if (resume && (canonicalJson(items) !== canonicalJson(task.items) || title !== task.title)) {
      requireText(doc.revision, "authorized revision");
    }
    task.title = title;
    task.items = items;
  } else if ("title" in doc || "revision" in doc) {
    throw new EvidenceError("A revision requires the complete current items and title");
  }
  if ("presentation" in doc) {
    reportLabels(doc.presentation);
    task.presentation = doc.presentation;
  }
  let affected = requireList(doc.affected ?? [], "affected");
  invalidatePoints(task, affected);
  delete task.pause;
  publishChecklist(acceptancePath, task);
  state.acceptance_task = task;
  const previous = state.delivery ?? {};
  if (resume && previous.turn_id === turnId && !("affected" in doc) && !("revision" in doc)) {
    affected = previous.affected ?? [];
  }
  state.delivery = { turn_id: turnId, source_turn: turnId, task: taskId };
  if (resume && previous.needs_source_check) {
    state.delivery.needs_source_check = true;
  }
  if (affected.length > 0) {
    state.delivery.affected = affected;
  }
  return { ok: true, task: taskId, delivery_turn: turnId, path: toPosix(acceptancePath) };
}

function updateResults(task, doc) {
  const seen = new Set();
  const allowedResultKeys = new Set(["id", "status", "evidence"]);
  for (const row of requireList(doc.results ?? [], "results")) {
    if (!isPlainObject(row) || Object.keys(row).some((k) => !allowedResultKeys.has(k))) {
      throw new EvidenceError("A result accepts only id, status and evidence");
    }
    const itemId = requireText(row.id, "result.id");
    if (!(itemId in task.items) || seen.has(itemId)) {
      throw new EvidenceError(`Unknown or duplicate result ID: ${itemId}`);
    }
    seen.add(itemId);
    const status = requireText(row.status, "result.status");
    if (!RESULT_STATUSES.has(status)) {
      throw new EvidenceError(`Invalid status for ${itemId}: ${status}`);
    }
    const evidence = requireText(row.evidence, `${itemId}.evidence`).trim();
    task.items[itemId].status = status;
    task.items[itemId].evidence = evidence;
  }

  const named = new Set();
  for (const row of requireList(doc.issues ?? [], "issues")) {
    if (!isPlainObject(row)) {
      throw new EvidenceError("Each issue must be an object");
    }
    const itemId = requireText(row.id, "issue.id");
    const name = requireText(row.issue, "issue").trim();
    const pairKey = `${itemId}\0${name}`;
    if (!(itemId in task.items) || named.has(pairKey)) {
      throw new EvidenceError(`Unknown item or duplicate issue: ${itemId} / ${name}`);
    }
    named.add(pairKey);
    const status = requireText(row.status, "issue.status");
    if (!ISSUE_STATUSES.has(status)) {
      throw new EvidenceError(`Invalid issue status for ${itemId}: ${status}`);
    }
    const point = task.items[itemId];
    if (!point.issues) point.issues = {};
    if (!point.issues[name]) point.issues[name] = {};
    const issue = point.issues[name];
    issue.status = status;
    const reqKeys = status === "fixed" ? ["fix", "retest"] : ["reason"];
    for (const key of reqKeys) {
      issue[key] = requireText(row[key], `${itemId}.${name}.${key}`).trim();
    }
    if (status === "fixed") {
      delete issue.reason;
    }
    if (!("observed" in issue) && point.status === "failed") {
      issue.observed = point.evidence;
    }
  }

  for (const [itemId, point] of Object.entries(task.items)) {
    const unresolved = Object.values(point.issues ?? {}).some((issue) => issue.status !== "fixed");
    if (point.status === "failed" && !unresolved) {
      throw new EvidenceError(`${itemId}: failed result needs an open or unverified issue`);
    }
    if (point.status === "passed" && unresolved) {
      throw new EvidenceError(
        `${itemId}: unresolved issue needs a disposition and successful retest before passing`
      );
    }
  }
}

function submitCompletion(state, doc, acceptancePath) {
  const turnId = requireText(doc.turn_id, "turn_id");
  const delivery = state.delivery;
  if (!delivery || delivery.ended || delivery.turn_id !== turnId) {
    throw new EvidenceError("No pending implementation delivery for this turn");
  }
  delete delivery.report;
  const current = state.acceptance_task;
  if (!current || delivery.task !== current.id) {
    throw new EvidenceError("Recover the authorized checklist, run begin, and resubmit completion once");
  }
  if (doc.task !== current.id) {
    throw new EvidenceError("Completion must identify the registered task");
  }
  const source = sourceCheckpoint(state);
  if (!source.ok) {
    return { ok: false, errors: source.errors };
  }
  if (delivery.needs_source_check) {
    throw new EvidenceError("Submit the final source check after the last implementation write");
  }
  if (
    state.active &&
    ((delivery.source_turn !== null && delivery.source_turn !== undefined && delivery.source_turn !== turnId) ||
      (state.checkpoint?.turn_id !== null &&
        state.checkpoint?.turn_id !== undefined &&
        state.checkpoint.turn_id !== turnId))
  ) {
    throw new EvidenceError("Submit the final source evidence for the delivery turn");
  }
  const task = structuredClone(current);
  updateResults(task, doc);
  delete task.pause;
  if ("not_delivered" in doc) {
    task.pause = requireText(doc.not_delivered, "not_delivered").trim();
  }
  publishChecklist(acceptancePath, task);
  state.acceptance_task = task;
  const missing = Object.entries(task.items)
    .filter(([, item]) => !("status" in item))
    .map(([key]) => key);
  if (missing.length > 0 && !task.pause) {
    return { ok: false, missing, errors: ["Missing checklist results: " + missing.join(", ")] };
  }
  delete delivery.affected;
  const outcome = taskOutcome(task);
  const link = statusLink(acceptancePath, reportLabels(task.presentation), outcome);
  delivery.report = link;
  const exceptions = Object.entries(task.items)
    .filter(([, point]) => point.status !== "passed" || (point.issues && Object.keys(point.issues).length > 0))
    .map(([key]) => key);
  return {
    ok: true,
    acceptance: outcome,
    report: link,
    path: toPosix(acceptancePath),
    exceptions,
  };
}

function expandTabs(line, tabSize = 4) {
  let out = "";
  let col = 0;
  for (const ch of line) {
    if (ch === "\t") {
      const spaces = tabSize - (col % tabSize);
      out += " ".repeat(spaces);
      col += spaces;
    } else {
      out += ch;
      col += 1;
    }
  }
  return out;
}

export function visibleStatusLinks(message, links) {
  const found = new Set();
  let fence = null;
  const listIndents = [];
  for (const rawLine of message.split(/\r?\n/)) {
    const line = expandTabs(rawLine, 4);
    const bodyFull = line.replace(/^ +/, "");
    if (!bodyFull) continue;
    if (fence) {
      const closing = bodyFull.trimEnd();
      if (closing.startsWith(fence) && closing.replaceAll(fence[0], "") === "") {
        fence = null;
      }
      continue;
    }
    const indent = line.length - bodyFull.length;
    while (listIndents.length > 0 && indent < listIndents[listIndents.length - 1]) {
      listIndents.pop();
    }
    const baseIndent = listIndents.length > 0 ? listIndents[listIndents.length - 1] : 0;
    if (indent >= baseIndent + 4) {
      continue;
    }
    let body = bodyFull;
    const marker = /^(?:[-*+]|[0-9]{1,9}[.)]) +/.exec(body);
    if (marker) {
      listIndents.push(indent + marker[0].length);
      body = body.slice(marker[0].length);
    }
    const opening = /^(`{3,}|~{3,})/.exec(body);
    if (opening) {
      fence = opening[1];
      continue;
    }
    // Strip escaped markers, inline code spans, and image syntax before checking links.
    let prose = body.replace(/\\[\\[`!]/g, " ");
    prose = prose.replace(/(?<!`)(`+)(?!`).*?(?<!`)\1(?!`)/g, "");
    prose = prose.replaceAll("![", "");
    for (const link of links) {
      if (prose.includes(link)) {
        found.add(link);
      }
    }
  }
  return found;
}

function readLastAssistantMessage(event) {
  if (typeof event.last_assistant_message === "string" && event.last_assistant_message.trim()) {
    return event.last_assistant_message;
  }
  const transcriptPath = event.transcriptPath;
  if (typeof transcriptPath !== "string" || !transcriptPath.trim()) {
    return null;
  }
  let raw;
  try {
    raw = fs.readFileSync(transcriptPath, "utf8");
  } catch {
    return null;
  }
  const entries = [];
  for (const line of raw.split(/\r?\n/)) {
    if (!line.trim()) continue;
    try {
      entries.push(JSON.parse(line));
    } catch {
      // Ignore malformed trailing lines
    }
  }
  let targetEntry = null;
  for (let i = entries.length - 1; i >= 0; i -= 1) {
    const entry = entries[i];
    if (entry.type === "USER_INPUT") {
      break;
    }
    if (entry.type === "PLANNER_RESPONSE" && typeof entry.content === "string" && entry.content.trim()) {
      targetEntry = entry;
      break;
    }
  }
  if (!targetEntry) {
    return null;
  }
  if (Array.isArray(targetEntry.truncated_fields) && targetEntry.truncated_fields.includes("content")) {
    const fullPath = path.join(path.dirname(transcriptPath), "transcript_full.jsonl");
    try {
      const fullRaw = fs.readFileSync(fullPath, "utf8");
      for (const line of fullRaw.split(/\r?\n/)) {
        if (!line.trim()) continue;
        const fullEntry = JSON.parse(line);
        if (fullEntry.step_index === targetEntry.step_index && typeof fullEntry.content === "string") {
          return fullEntry.content;
        }
      }
    } catch {
      // Fall back to compact transcript content
    }
  }
  return targetEntry.content;
}

function deliveryErrors(state, event, sessionId) {
  const delivery = state.delivery;
  const task = state.acceptance_task;
  if (!task || delivery.task !== task.id) {
    return ["Recover the authorized checklist, run begin, and resubmit completion once"];
  }
  if (!delivery.report) {
    const missing = Object.entries(task.items)
      .filter(([, point]) => !("status" in point))
      .map(([key]) => key);
    const detail = missing.length > 0 ? missing.join(", ") : "submit fresh completion evidence";
    return ["Missing implementation acceptance report: " + detail];
  }
  const acceptancePath = sessionFile(sessionId, "acceptance.md");
  let digestMatches = false;
  try {
    digestMatches = sha256Buffer(fs.readFileSync(acceptancePath)) === task.sha256;
  } catch {
    digestMatches = false;
  }
  if (!digestMatches) {
    return ["acceptance.md is missing or has changed; reconcile and resubmit completion"];
  }
  const message = readLastAssistantMessage(event);
  if (typeof message !== "string" || !message.trim()) {
    return ["报告可见性未核实：宿主未提供本轮回复"];
  }
  const labels = reportLabels(task.presentation);
  const visible = ["passed", "incomplete", "not_delivered"].map((res) =>
    statusLink(acceptancePath, labels, res)
  );
  const found = visibleStatusLinks(message, visible);
  if (found.size !== 1 || !found.has(delivery.report)) {
    return ["Include only the current acceptance status link: " + delivery.report];
  }
  return [];
}

function resolveTurnId(state, event) {
  return event.turnId || event.turn_id || state.current_turn || null;
}

function stopResult(state, event, sessionId) {
  if (event.terminationReason && event.terminationReason !== "NO_TOOL_CALL") {
    return {};
  }
  const turnId = resolveTurnId(state, event);
  const delivery = state.delivery;
  const due = Boolean(delivery && !delivery.ended && (!turnId || delivery.turn_id === turnId));
  const checkSource =
    state.active &&
    (!delivery ||
      delivery.source_turn === null ||
      delivery.source_turn === undefined ||
      delivery.source_turn === turnId);
  const errors = checkSource ? sourceCheckpoint(state).errors : [];
  if (due) {
    errors.push(...deliveryErrors(state, event, sessionId));
  }
  if (errors.length === 0) {
    if (checkSource) {
      state.active = false;
    }
    if (due) {
      delete state.delivery;
    }
    return {};
  }
  const effectiveTurn = turnId || delivery?.turn_id || "unknown-turn";
  const reason = errors.join("; ");
  const continuationActive = Boolean(event.continuationActive || event.stop_hook_active);
  if (continuationActive || state.continued_turn === effectiveTurn) {
    if (due) {
      delivery.ended = true;
    }
    // End continuation cleanly on second failure to avoid infinite loops.
    return {};
  }
  state.continued_turn = effectiveTurn;
  let fullReason = `Cortex evidence checkpoint failed: ${reason}.`;
  if (!due) {
    fullReason += " Read the missing ranges or submit an analysis checkpoint with explicit gaps.";
  }
  fullReason += " This continuation does not grant permission to edit.";
  return { decision: "continue", reason: fullReason };
}

function extractWriteTargetPath(event) {
  const toolCall = event.toolCall;
  const toolName = toolCall?.name || event.tool_name;
  const args = toolCall?.args || event.tool_input;
  if (!PATCH_TOOLS.has(toolName) || !isPlainObject(args)) {
    return null;
  }
  const raw = args.Path ?? args.TargetFile ?? args.file_path ?? args.path;
  if (typeof raw !== "string" || !raw.trim()) {
    return null;
  }
  return raw;
}

function writesOnly(event, expectedPath, workspace) {
  const filename = extractWriteTargetPath(event);
  if (!filename) return false;
  try {
    const base = event.cwd || workspace;
    if (!base || !path.isAbsolute(base)) return false;
    const actual = path.isAbsolute(filename) ? filename : path.join(base, filename);
    const target = path.isAbsolute(expectedPath) ? expectedPath : path.join(base, expectedPath);
    return samePath(actual, target);
  } catch {
    return false;
  }
}

function isContextOnlyWrite(event, sessionId, workspace) {
  if (typeof sessionId !== "string" || !SESSION_ID_RE.test(sessionId)) {
    return false;
  }
  try {
    return writesOnly(event, sessionFile(sessionId, "context.md"), workspace);
  } catch {
    return false;
  }
}

function checkWrite(state, event, sessionId, workspace) {
  const checkpoint = state.checkpoint;
  const source = sourceCheckpoint(state);
  let reason = source.errors.join("; ");
  const delivery = state.delivery;
  const turnId = resolveTurnId(state, event);
  if (state.active && !reason) {
    if (checkpoint.purpose !== "change") {
      reason = "Run a change checkpoint before writing";
    } else if (
      checkpoint.plan_file &&
      checkpoint.turn_id === turnId &&
      writesOnly(event, checkpoint.plan_file, workspace)
    ) {
      return {};
    }
  }
  if (!reason && (state.active || delivery)) {
    const task = state.acceptance_task;
    if (!task || !delivery || delivery.ended || delivery.task !== task.id) {
      reason = "The controller must run begin with the authorized checklist before implementation";
    } else if (turnId && delivery.turn_id !== turnId && !event.agent_id) {
      reason = "The controller must run begin with its current turn_id before a new or resumed write";
    } else {
      const affected = delivery.affected ?? Object.keys(task.items);
      if (affected.some((key) => "status" in task.items[key])) {
        const updated = structuredClone(task);
        invalidatePoints(updated, affected);
        publishChecklist(sessionFile(sessionId, "acceptance.md"), updated);
        state.acceptance_task = updated;
      }
      delete delivery.report;
      if (state.active) {
        delivery.needs_source_check = true;
      }
    }
  }
  if (!reason) {
    return {};
  }
  return { decision: "deny", reason: `Cortex evidence: ${reason}` };
}

function resolveWorkspace(event) {
  if (typeof event.cwd === "string" && event.cwd.trim()) {
    return event.cwd;
  }
  if (Array.isArray(event.workspacePaths) && typeof event.workspacePaths[0] === "string" && event.workspacePaths[0].trim()) {
    return event.workspacePaths[0];
  }
  return process.cwd();
}

export function handleHook(event, dataDir) {
  const name = event.hookEventName || event.hook_event_name;
  if (!["SessionStart", "PreInvocation", "PreToolUse", "Stop"].includes(name)) {
    return {};
  }
  if (name === "PreInvocation" && event.invocationNum !== 0) {
    return {};
  }
  if (name === "PreToolUse") {
    const toolName = event.toolCall?.name || event.tool_name;
    if (!PATCH_TOOLS.has(toolName)) {
      return {};
    }
  }
  const sessionId = requireText(event.conversationId || event.session_id, "conversationId");
  const workspace = requireText(resolveWorkspace(event), "cwd");

  if (name === "PreToolUse" && isContextOnlyWrite(event, sessionId, workspace)) {
    return {};
  }

  const storePath = databasePath(dataDir, sessionId);
  if (name !== "SessionStart" && !fs.existsSync(storePath)) {
    return {};
  }

  return withStore(storePath, workspace, (state) => {
    if (name === "SessionStart") {
      state.hook_seen = true;
      const script = toPosix(path.resolve(fileURLToPath(import.meta.url)));
      const command = [
        toPosix(process.execPath),
        script,
        "--data-dir",
        toPosix(path.resolve(dataDir)),
        "--session-id",
        sessionId,
        "--workspace",
        toPosix(state.workspace),
      ]
        .map(shellQuote)
        .join(" ");
      return {
        injectSteps: [
          {
            systemMessage: {
              systemMessage:
                "Cortex lightweight evidence is available. For repository conclusions, " +
                "follow code-tracing/references/evidence-contract.md. Batch necessary " +
                `ranges with: ${command} read. Check claims with: ${command} check. ` +
                "Commands accept JSON on stdin. Include the current Cortex turn_id on source reads/checks " +
                "when available. Reuse fresh receipts. For an approved implementation, before " +
                `writing, the controller registers the authorized checklist with: ${command} begin. ` +
                "See the implementation delivery contract. At delivery submit check(purpose=completion) " +
                "and include its short acceptance.md status link and key findings in your reply. " +
                "No per-command monitoring; only registered investigations are checked. " +
                `Registered scope: ${state.scope || "(none)"}. ` +
                `Pending investigation: ${state.active}.`,
            },
          },
        ],
      };
    }
    if (name === "PreInvocation") {
      if (Number.isInteger(event.initialNumSteps)) {
        state.current_turn = `turn-${event.initialNumSteps}`;
      }
      return {};
    }
    if (name === "Stop") {
      return stopResult(state, event, sessionId);
    }
    return checkWrite(state, event, sessionId, workspace);
  });
}

export function runCli(args, doc = null) {
  const storePath = databasePath(args.dataDir, args.sessionId);
  return withStore(storePath, args.workspace, (state) => {
    const delivery = state.delivery;
    let document = doc;
    if (document === null) {
      try {
        document = loadInput();
      } catch (err) {
        if (args.command !== "begin") {
          state.active = true;
          state.checkpoint = null;
          if (delivery) {
            delete delivery.report;
            delivery.source_turn = null;
          }
        }
        throw err;
      }
    }
    let result;
    if (args.command === "begin") {
      result = beginDelivery(state, document, sessionFile(args.sessionId, "acceptance.md"));
    } else if (args.command === "check" && document.purpose === "completion") {
      result = submitCompletion(state, document, sessionFile(args.sessionId, "acceptance.md"));
    } else {
      state.active = true;
      state.checkpoint = null;
      if (delivery) {
        delete delivery.report;
        delivery.source_turn = null;
        if ("turn_id" in document) {
          delivery.source_turn = requireText(document.turn_id, "turn_id");
        }
      }
      if (args.command === "read") {
        result = readBatch(state, document);
      } else {
        result = validateCheckpoint(state, document);
        state.checkpoint = document;
        if (
          result.ok &&
          delivery &&
          (document.turn_id === undefined || document.turn_id === null || document.turn_id === delivery.turn_id)
        ) {
          delete delivery.needs_source_check;
        }
        result.hook_observed = state.hook_seen;
      }
    }
    return { result, status: result.ok === false ? 1 : 0 };
  });
}

function parseArgs(argv) {
  const args = {
    command: null,
    dataDir: process.env.PLUGIN_DATA || null,
    sessionId: process.env.ANTIGRAVITY_CONVERSATION_ID || null,
    workspace: process.cwd(),
  };
  for (let i = 0; i < argv.length; i += 1) {
    const token = argv[i];
    if (token === "--help" || token === "-h") {
      process.stdout.write(
        "Usage: evidence.mjs <read|check|begin|hook> [--data-dir DIR] [--session-id ID] [--workspace DIR]\n"
      );
      process.exit(0);
    } else if (token === "--data-dir") {
      args.dataDir = argv[++i];
    } else if (token === "--session-id") {
      args.sessionId = argv[++i];
    } else if (token === "--workspace") {
      args.workspace = argv[++i];
    } else if (!token.startsWith("-") && !args.command) {
      args.command = token;
    } else {
      throw new EvidenceError(`Unknown argument: ${token}`);
    }
  }
  if (!["read", "check", "begin", "hook"].includes(args.command)) {
    throw new EvidenceError("Command must be one of: read, check, begin, hook");
  }
  return args;
}

function main() {
  let args;
  try {
    args = parseArgs(process.argv.slice(2));
  } catch (err) {
    process.stdout.write(JSON.stringify({ ok: false, error: `Cortex evidence error: ${err.message}` }) + "\n");
    process.exit(1);
  }
  let event = {};
  try {
    let dataDir = args.dataDir;
    if (!dataDir && args.command === "hook") {
      dataDir = path.join(defaultHomeDir(), ".gemini", "config", "plugin-data", "cortex");
    }
    if (!dataDir) {
      throw new EvidenceError("Use --data-dir from SessionStart, or set PLUGIN_DATA");
    }
    if (args.command === "hook") {
      event = loadInput();
      const result = handleHook(event, dataDir);
      process.stdout.write(JSON.stringify(result) + "\n");
      process.exit(0);
    } else {
      const { result, status } = runCli({ ...args, dataDir });
      process.stdout.write(JSON.stringify(result) + "\n");
      process.exit(status);
    }
  } catch (err) {
    const message = `Cortex evidence error: ${err.message || String(err)}`;
    if (args.command === "hook") {
      const eventName = event.hookEventName || event.hook_event_name;
      if (eventName === "Stop") {
        process.stdout.write("{}\n");
        process.exit(0);
      }
      if (eventName === "PreToolUse") {
        process.stdout.write(JSON.stringify({ decision: "deny", reason: message }) + "\n");
        process.exit(0);
      }
      if (eventName === "SessionStart" || eventName === "PreInvocation") {
        process.stdout.write(
          JSON.stringify({ injectSteps: [{ systemMessage: { systemMessage: message } }] }) + "\n"
        );
        process.exit(0);
      }
      process.stderr.write(message + "\n");
      process.exit(1);
    }
    process.stdout.write(JSON.stringify({ ok: false, error: message }) + "\n");
    process.exit(1);
  }
}

const isDirectRun =
  Boolean(process.argv[1]) &&
  path.resolve(process.argv[1]) === path.resolve(fileURLToPath(import.meta.url));

if (isDirectRun) {
  main();
}
