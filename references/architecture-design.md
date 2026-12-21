# Architecture Design

Cortex's single source of architecture guidance. Apply it proportionally to the requested scope—these principles exist to keep code clear, maintainable, and grounded in reality, not to create ceremony or block sound engineering judgment.

## Unified Decision Order

Evaluate every design, modification, test, and review in this order:

1. **Business & Contract** — What observable behavior, invariants, and external/caller contracts must hold?
2. **Responsibility & Lifecycle** — Who owns the state, lifecycle, and business rules? If a requirement changes lifecycle, effective scope, or state ownership, re-evaluate whether the existing abstraction still holds before deciding where to edit.
3. **Smallest Sufficient Design** — Choose the simplest structure that satisfies (1) and (2). Smallest means minimal unnecessary complexity, not fewest lines edited: reorganizing ownership when the domain model changed is part of meeting the requirement.
4. **Scenario-Aligned Verification** — Verify real reachable business scenarios and applicable contracts, not artificial parameter permutations.

## Core Design Principles

- **Cohesive Ownership (SRP / Separation)**: Group behavior by cohesive responsibility and reason to change. Keep transport, business policy, persistence, and configuration distinguishable with explicit owners, without forcing extra layers or files where responsibilities are already clear.
- **Real Extension Points Only (OCP / DIP / ISP)**: Introduce an interface or extension seam only when requirements establish an actual variation, isolation, or replacement need, shaped narrowly around the consumer's real needs. Prefer concrete types by default.
- **Contract Fidelity (LSP / Least Surprise)**: Substitutable implementations and changed APIs must preserve accepted inputs, result meaning, error semantics, side effects, and lifecycle. Do not silently alter contracts or hide failures behind misleading defaults.
- **Low Structural Coupling (Law of Demeter / Modularity)**: Depend on a direct collaborator's contract rather than reaching deep into its internal layout. Define clear ownership of mutable state, concurrency, and resources.
- **Clarity, Simplicity & Parsimony (Unix)**: Prefer direct, inspectable control flow over cleverness or speculative generalization. Reuse existing repository patterns when their semantics genuinely match.

## Concrete Anti-Patterns & Boundaries

### 1. Avoid Over-Engineering & Unnecessary Indirection
- Do not invent wrappers, factories, adapters, strategy interfaces, caches, or generic helpers without a current, confirmed responsibility.
- Delegating unchanged arguments is valid only when that boundary owns validation, normalization, permissions, error translation, resource management, or isolation.
- Do not delete an existing thin wrapper solely because it looks thin—trace its callers and contract first.

### 2. Avoid Stacking `if/else` in Generic Flows
- When adding a type, mode, or scenario branch inside a generic orchestration flow, verify whether it belongs to orchestration or to a concrete business owner.
- Move scenario-specific business rules, lifecycle rules, and state transitions back to their actual owner instead of piling special-case `if/else` patches into shared entry points.
- **Boundary**: Reasonable conditional branches inside the true owner are completely fine; multiple scenarios do not automatically justify introducing a strategy interface.

### 3. Avoid Unreachable Defensive Programming
- Validate untrusted or external inputs at true boundaries (API, RPC, config, persistence, CLI, user input) rather than repeating checks deep inside internal logic.
- Every new defensive guard or early return requires a **reachable input source** or an **applicable public/external contract**.
- Do **not** add null checks, fallback defaults, or defensive branches for states already excluded by proven initialization, constructors, invariants, or call chains.
- Do **not** add guards to production code merely to accommodate incomplete test fixtures that skip normal initialization.
- Trace unclear invariants before removing existing checks; an unproven assumption is not proof that a check is redundant.

### 4. Go Contract Placement
- Prefer concrete types when no consumer abstraction is needed; define narrow interfaces at the consumer when isolation or replacement is actually required.
