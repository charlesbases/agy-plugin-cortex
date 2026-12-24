---
name: requesting-code-review
description: Perform an evidence-based read-only code review of a working-tree diff, commit, pull request, merge request, or Git range for defects, regressions, architecture issues, and production risks.
---

# Requesting Code Review

Read-only, evidence-based review focused on real defects, regressions, and architectural decay—not style nitpicks.

## Scope & Review Process

1. **Confirm exact scope**:
   - Working tree: inspect `git status --short`, staged diff, and unstaged diff separately.
   - Commit / PR / range: inspect `git diff --stat <base> <head>` and `git diff --name-status <base> <head>` first, then relevant hunks. Ask if the range is unclear.
   - Skip line-by-line review of generated files, lock files, and vendored code unless directly risky.
2. **Verify against code & architecture**:
   - Read changed code and directly relevant callers/callees/invariants using native tools.
   - Apply the architecture and anti-defensive rules in `rules/AGENTS.md` to architecture-relevant changes: check the **Architecture vs. Readability** boundary (including unwired abstractions), **Trust Boundaries & Single-Point Invariants** (respecting the Safety Valve), **scenario `if/else` stacking in generic flows**, broken invariants/contracts, unintended regressions, and **invalid or stale boundary unit tests in scope**.
   - Do not modify target files, run Git mutation commands, or run tests outside confirmed review scope.
   - When invoked as a controller with a fresh subagent available, you may delegate read-only review via `invoke_subagent` and re-verify cited findings before reporting.

## Finding Classification & Output

Present all findings in one response, ordered by severity:

1. **Formal Finding** — Proven reachable path causing incorrect behavior, regression, security/data risk, or concrete maintainability/architecture breakdown. Include file & line, trigger path, impact, evidence, and a concrete fix (pseudocode only when non-trivial). Never promote unproven speculation or style preferences to formal findings.
2. **Open Question** — Required behavior, ownership, contract, or reachability cannot be proven from available requirements and source. State the exact missing evidence or decision (do not invent a fix).
3. **Residual Risk** — Validation or runtime coverage is incomplete, though incorrect behavior is not proven.

State clearly when no formal finding is proven, including reviewed scope and remaining risk. Keep summaries concise and avoid pasting large diffs or logs.
