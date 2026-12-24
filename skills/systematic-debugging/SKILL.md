---
name: systematic-debugging
description: Diagnose observed bugs, test/build failures, regressions, panics, or runtime errors and prove their root causes before proposing or applying fixes.
---

# Systematic Debugging

Prove the root cause before changing code—never stack speculative fixes.

## Diagnosis Rules

1. **Read-only diagnosis first**: Do not edit subject files, add speculative guards, or patch symptoms before the root cause is confirmed. Keep diagnostic commands within user-authorized or active-plan scope.
2. **Trace the failing chain**: Record observed vs. expected behavior and reproduction steps, then trace `entry → preconditions → state transitions → first invariant/contract violation` using native tools (`read_file`, search, or `gopls` for Go). Compare with a known-working path when available.
3. **One hypothesis at a time**: State a specific hypothesis and its predicted observation, check the smallest discriminating evidence, and record rejected hypotheses cleanly.
4. **Never mask broken invariants with defensive checks**:
   - Do **not** treat a nil-pointer panic or invalid internal value as a request for a nil check. Trace why the value became nil and why upstream initialization or ownership allowed it, then fix the invariant at its source.
   - Add defensive checks at the read site only when the nil/invalid state stems from a proven untrusted external boundary, an explicit external API contract, or a legitimate optional/lookup-miss/lifecycle-reset state.
5. **Prove reachability**: A plausible local bug or cleanup method is not a root cause unless the failing path actually reaches it. Separate **confirmed root cause**, **inferred cause**, and **unresolved/external runtime gaps**.

## Fix Handoff

- Do not propose fixes for inferred or unresolved causes—state the exact missing code path or runtime evidence needed.
- Once the root cause is confirmed:
  - If an active approved plan already covers this file/contract/validation scope, apply the proven fix directly and rerun failed + affected checks.
  - Otherwise, present one concise fix proposal for single confirmation directly under `rules/AGENTS.md` (for a trivial localized fix), or hand off to `design-and-plan` (for multi-file or behavior-changing fixes).
