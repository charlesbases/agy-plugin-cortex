---
name: testing
description: Draft business test points in the TP-NNN report format and execute their approved test scheme. Use only when the user explicitly invokes /testing.
disable-model-invocation: true
---

# Testing

Triggered **only** when the user explicitly invokes `/testing`. Routine requests to verify or check behavior do not activate this workflow.

## 1. Test-Point Design

1. Reconcile explicit requirements (`<Artifact Directory>/scratch/context.md`), design input, and changed code paths.
2. Derive test points from **real reachable business behaviors and untrusted external boundary contracts** under `rules/AGENTS.md`.
   - Do **not** interpret "as detailed as possible" as enumerating every method's full parameter value domain, testing proven-excluded states or internal caller `nil` misuse, or verifying stdlib/third-party behavior.
   - Preparing realistic reachable precondition data or fixtures is allowed.
3. Produce one test point per independently verifiable behavior, reachable threshold/boundary, untrusted external boundary contract case, or regression risk in scope, with concrete steps and observable expected results (initial `测试结果`: `未执行`).
4. Present the draft report, report file path (user-specified path, or default `<Artifact Directory>/scratch/testing-report.md` unless a repo path is explicitly confirmed; if writing files is prohibited, note that the final report will be output inline), and each point's execution mapping (existing targeted test, approved manual check, or explicitly justified new test) for **one confirmation**—inside the `design-and-plan` proposal when paired with implementation, or as a standalone concise testing proposal when testing existing code. Do not create unit tests merely to make every report point automated; mark genuinely untestable items as `无法实施：<客观原因>`.

## 2. Execution & Failure Loop

After proposal confirmation and covered implementation tasks finish:

1. Write the test-point report file (or output inline if file writing is prohibited) and execute each mapped check in scope.
2. Update `测试结果` strictly from fresh post-edit evidence:
   - `通过` (and check `[x]` in `测试点目录`) **only** after observing the expected result.
   - `失败` (keep `[ ]`) when validation fails — immediately invoke `systematic-debugging` to prove the root cause. Apply the proven fix directly **only** when the active confirmed proposal already covers modifying those files and contracts; otherwise present one concise fix proposal for confirmation before editing repository files, then rerun failed + affected points. Never alter an expected result merely to make a test pass.
   - `无法实施：<客观原因>` (keep `[ ]`) when confirmed scope cannot provide a valid method.
3. Never mark a point `通过` based on source reading, compilation, or an unrelated test.

## 3. Required Report Format

Use this exact Markdown structure (do not add extra fields such as test type, preconditions, commands, or summaries inside the report):

```md
# <功能名称> 测试报告

## 测试点目录

- [ ] TP-001：<测试点名称>
- [ ] TP-002：<测试点名称>

## 测试点详情

### TP-001：<测试点名称>

**操作步骤**

1. <操作一>
2. <操作二>

**预期结果**

<可验证的业务结果>

**测试结果**

未执行
```

- Keep stable `TP-NNN` IDs (do not renumber when points are edited/added/removed).
- Keep exact detail section order: `操作步骤` → `预期结果` → `测试结果`.
- Allowed values for `测试结果`: `通过`、`失败`、`未执行`、`无法实施：<客观原因>`.
- Check `[x]` in `测试点目录` if and only if its matching `测试结果` is `通过`.
