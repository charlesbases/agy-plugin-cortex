---
name: design-and-plan
description: Design multi-file or behavior-changing engineering work under Cortex architecture principles, present one complete proposal with acceptance criteria for single confirmation, execute, and deliver acceptance.md. Don't use for trivial single-file edits, read-only code review, or unproven failure diagnosis.
---

# Design, Plan, Execute & Accept

Use for multi-file changes, behavior changes, feature additions, refactors, or whenever a task evolves into architectural/structural work. Keep ceremony proportional—trivial single-file edits stay under `rules/AGENTS.md` without loading this full workflow.

## 1. Reconcile & Design

1. Read `<Artifact Directory>/scratch/context.md` (create/update in place if explicit user requirements changed) so no prior constraint is dropped and no superseded requirement lingers.
2. Trace relevant code chains with native tools (`read_file`, search, or `gopls` via MCP/CLI for exact Go symbols) before designing. Ask the user only for genuine intent, business tradeoffs, or unavailable runtime/external facts.
3. Evaluate in the unified order defined in `rules/AGENTS.md`:
   - **Business & Contract**: What observable outcome and existing consumer contracts must hold?
   - **Responsibility & Lifecycle**: If lifecycle, effective scope, or state ownership changed, re-evaluate whether the existing abstraction still holds before choosing where to edit; keep scenario-specific logic with its real owner instead of stacking `if/else` in generic flows.
   - **Smallest Sufficient Design**: Apply the Architecture vs. Readability, Trust Boundary, and Safety Valve rules in `rules/AGENTS.md`—prune speculative abstractions and proven-unreachable internal guards while keeping confirmed extension seams, ownership fixes, and legitimate optional/unproven runtime guards.
   - **Scenario-Aligned Verification**: Match checks and tests to real reachable business scenarios and untrusted external boundaries (see Unit Test Selection below).
4. When revising an implemented feature, explicitly note what obsolete logic or redundant logs are removed, what shared consumers stay intact, and how historical data (if reachable) is handled.

## 2. One Proposal, One Confirmation

Present **one** self-contained proposal (combining design decisions and implementation plan—never serial design confirmation then plan confirmation) and **always wait for explicit user confirmation (e.g., `y`) before editing repository files**. Answering clarification questions or selecting a design direction updates proposal input and does not authorize edits.

1. **Design & Impact**: Key decisions, why ownership/lifecycle fits, preserved behavior, and notable tradeoffs. For multi-file or SDK/API designs, briefly state **trust boundaries and upstream invariants**. When introducing a new registration or configuration API, include a 3–5 line **call-site usage snippet** to verify flat readability before coding.
2. **Call Chain & Key Pseudocode**:
   - Output a concise Mermaid `sequenceDiagram` or `flowchart` when the change involves concurrency/locking, asynchronous flow, multi-hop cross-module interaction, or a non-trivial state machine; otherwise use a brief call-chain block.
   - Prefer concise key pseudocode (conditions, state transitions, error paths) over long prose explanations—no vague placeholders like "handle edge cases".
3. **Acceptance Checklist (`F` / `C` / `V`)**: Concrete observable items with verification methods covering Functions (`F1..`), preserved Constraints/existing behavior (`C1..`), and Verification (`V1..`).
4. **Unit Test Selection** (when applicable): Select strictly in order:
   **real business scenario or untrusted external boundary → input & state source → independent expected result → matching existing test → exact execution selector**.
   - Prefer existing targeted tests; do not run full-repo suites unless requested. Do not add new unit tests merely for code edits or coverage targets (add them only for an explicit request, uncovered new/changed behavior or contract, or defect regression), report coverage gaps honestly when no relevant test exists, and never mutate existing test expectations merely to make a run pass.
   - For multi-module or core-mechanism changes, verify the primary wired end-to-end call chain (not only isolated component tests).
   - Calling a changed method or containing a boundary assertion does not by itself justify a test. Follow the unit-test exclusions in `rules/AGENTS.md` (no internal caller precondition-misuse tests, proven-excluded states, redundant equivalent invalid inputs, or stdlib/third-party tests).
   - Constructing realistic reachable precondition state or approved fixtures is allowed (unit tests need not replay full upstream end-to-end workflows).

If the user objects, narrows scope, or changes direction, pause affected work, re-read the affected code path, and present one updated proposal before continuing.

## 3. Execute

After confirmation, implement directly without extra intermediate confirmations:

1. Stay within the approved scope and preserve unrelated user changes. Do not run Git mutation commands unless requested.
2. Follow the always-on code quality, Go formatting, and 3-point Diff Pruning Gate in `rules/AGENTS.md`.
3. If validation fails with an unproven cause, switch to `systematic-debugging` to prove the root cause first. In-scope fixes resume execution; fixes changing design/contracts/scope return to step 2 for one revised confirmation.

## 4. Functional Acceptance & Delivery

Before delivering final results:

1. Re-read the final diff (including `*_test.go`) in its upstream/downstream call-chain context and reconcile it against every effective requirement in `<Artifact Directory>/scratch/context.md` (not just the latest message), existing consumer behavior, the 3-point Diff Pruning Gate in `rules/AGENTS.md` (including confirming added abstractions are wired and superseded logic/logs are removed), and generic-flow ownership.
2. Run scoped validation after the final edit: execute exact selected tests and verify target cases actually ran (a command matching 0 tests is not a pass), plus the Go lint check from `rules/AGENTS.md` when Go files changed and `golangci-lint` is available.
3. Write or update `<Artifact Directory>/scratch/acceptance.md` directly (replacing the prior completed task when starting a new distinct delivery; if the previous task had unfinished items, note their disposition in the conversation):
   - Header: `# <Task Title>`, overall status (`验收通过` / `验收通过（含环境受限项）` / `验收未完成`), and each `F`/`C`/`V` item (`- [x]` only when verified passing with fresh post-edit evidence; otherwise `- [ ]` with observed status `失败` / `未验证` / `证据不足` and reason).
   - Use `验收通过（含环境受限项）` only when every requirement and locally runnable check passed and remaining `- [ ]` items are solely objective external-environment gaps; use `验收未完成` for any unfinished requirement, failed check, or runnable check skipped.
   - For any item that failed initially and was fixed, record first observation, fix, and retest result under that item.
4. In the final reply, include a clickable status link (`[验收通过](file:///...)`, `[验收通过（含环境受限项）](file:///...)`, or `[验收未完成](file:///...)`), concise key results, and the disposition/retest/gap for any failed, repaired, or unverified item. If `acceptance.md` cannot be written, output the checklist and status inline without emitting a broken file link.
