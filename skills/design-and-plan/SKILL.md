---
name: design-and-plan
description: Design multi-file or behavior-changing engineering work under Cortex architecture principles, present one complete proposal with acceptance criteria for single confirmation, execute, and deliver acceptance.md. Don't use for trivial single-file edits, read-only code review, or unproven failure diagnosis.
---

# Design, Plan, Execute & Accept

Use for multi-file changes, behavior changes, feature additions, refactors, or whenever the user requests a design/plan. Keep ceremony proportional—trivial single-file edits can be handled directly under the always-on rules without loading this full workflow.

## 1. Reconcile & Design

1. Read `$HOME/.sessions/<session_id>/context.md` (create/update if explicit user requirements changed) so no prior constraint is dropped.
2. Read [Architecture Design](../../references/architecture-design.md) and trace relevant code chains with native tools (`read_file`, search, or `gopls` for exact Go symbols) before designing. Ask the user only for genuine intent, business tradeoffs, or unavailable runtime/external facts.
3. Evaluate in the unified order defined in [Architecture Design](../../references/architecture-design.md):
   - **Business & Contract**: What observable outcome and existing consumer contracts must hold?
   - **Responsibility & Lifecycle**: If lifecycle, effective scope, or state ownership changed, re-evaluate whether the existing abstraction still holds before choosing where to edit; keep scenario-specific logic with its real owner instead of stacking `if/else` in generic flows.
   - **Smallest Sufficient Design**: Prune speculative abstractions while keeping necessary ownership changes and reasonable owner-side conditionals; plan defensive guards only for reachable external boundaries or applicable contracts (never for states excluded by proven initialization/call chains).
   - **Scenario-Aligned Verification**: Match checks and tests to real reachable scenarios and contracts (see Unit Test Selection below).
4. When revising an implemented feature, explicitly note what obsolete logic is removed, what shared consumers stay intact, and how historical data (if reachable) is handled.

## 2. One Proposal, One Confirmation

Present **one** self-contained proposal (combining design decisions and implementation plan—never serial design confirmation then plan confirmation) and **always wait for explicit user confirmation (e.g., `y`) before editing repository files**. Answering clarification questions or selecting a design direction updates proposal input and does not authorize edits.

1. **Design & Impact**: Key decisions, why ownership/lifecycle fits, preserved behavior, and notable tradeoffs.
2. **Call Chain & Key Pseudocode**:
   - Output a concise Mermaid `sequenceDiagram` when modifying 2+ production files or changing a cross-package/external-service call; a Mermaid flowchart for non-trivial single-file control/state changes; or a brief call-chain block otherwise.
   - Show key file/function changes as focused pseudocode (conditions, state transitions, error paths)—no vague placeholders like "handle edge cases".
3. **Acceptance Checklist (`F` / `C` / `V`)**: Concrete observable items with verification methods covering Functions (`F1..`), preserved Constraints/existing behavior (`C1..`), and Verification (`V1..`).
4. **Unit Test Selection** (when applicable): Select strictly in order:
   **requirement scenario or applicable contract → input & state source → independent expected result → matching existing test → exact execution selector**.
   - Prefer existing targeted tests; do not run full-repo suites unless requested.
   - Calling a changed method or containing a boundary assertion does not by itself justify a test. Do not add tests for states excluded by proven initialization/call chains.
   - Constructing realistic reachable precondition state or approved fixtures is allowed (unit tests need not replay full end-to-end flows like login → game → settlement).

If the user objects, narrows scope, or changes direction, pause affected work, re-read the affected code path, and present one updated proposal before continuing.

## 3. Execute

After confirmation, implement directly without extra intermediate confirmations:

1. Stay within the approved scope and preserve unrelated user changes. Do not run Git mutation commands unless requested.
2. Follow the always-on code quality, Go formatting, and post-edit self-check rules in `rules/AGENTS.md`.
3. If validation fails with an unproven cause, switch to `systematic-debugging` to prove the root cause first. In-scope fixes resume execution; fixes changing design/contracts/scope return to step 2 for one revised confirmation.
4. **Optional Subagent Execution (SDD)**: Only when the user explicitly requests subagent-driven execution and the plan has 2+ independent tasks with non-overlapping file writes. Dispatch one task at a time via `invoke_subagent` (for clean per-task verification and review isolation) with a self-contained brief that explicitly states the listed file/task scope is already user-confirmed, plus constraints, acceptance criteria, and validation commands; inspect each result, run a read-only review via `requesting-code-review`, and store any optional progress notes outside the user's repo (`$HOME/.sessions/<session_id>/sdd/`).

## 4. Functional Acceptance & Delivery

Before delivering final results:

1. Re-read the final diff in its upstream/downstream call-chain context and reconcile it against every effective requirement in `context.md` (not just the latest message), existing consumer behavior, and code design quality (confirm the final implementation fits the real call-chain scenario with no over-engineering/unnecessary indirection, no unreachable defensive guards, and no scenario `if/else` leaking into generic flows).
2. Run scoped validation after the final edit: execute exact selected unit tests and verify target cases actually ran (a command matching 0 tests is not a pass), plus the Go lint check from `rules/AGENTS.md` when Go files changed and `golangci-lint` is available.
3. Write or update `$HOME/.sessions/<session_id>/acceptance.md` directly (replacing the prior completed task when starting a new distinct delivery; if the previous task had unfinished items, note their disposition in the conversation):
   - Header: `# <Task Title>`, overall status (`验收通过` / `验收未完成`), and each `F`/`C`/`V` item (`- [x]` only when verified passing with fresh post-edit evidence; otherwise `- [ ]` with observed status `失败` / `未验证` / `证据不足` and reason).
   - For any item that failed initially and was fixed, record first observation, fix, and retest result under that item.
4. In the final reply, include a clickable status link (`[验收通过](file:///...)` or `[验收未完成](file:///...)`), concise key results, and the disposition/retest/gap for any failed, repaired, or unverified item. If `$HOME/.sessions/<session_id>/acceptance.md` cannot be written (user prohibition or host non-workspace write policy), output the checklist and status inline and note the restriction without emitting a broken file link.
