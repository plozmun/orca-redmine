# Design

## Context

See `proposal.md` for the motivation. The plugin already has a single tracker for `agent.status.changed` (`AgentRunTracker` in `src/followups.ts`), one notification branch in the worker, and a state-to-label/tone map in the detail. Orca's host API did not change: `agents.list` and `agent.status.changed` already carry `waiting`.

## Goals / Non-Goals

**Goals:**

- One definition of "the agent needs the person" shared by the tracker and the notification setting.
- No duplicate notification while an agent alternates between `blocked` and `waiting`.
- No new follow-up kind, storage shape, capability, hook or manifest field.

**Non-Goals:**

- Changing how `done` follow-ups, working time, resume, or workspace removal work.
- Treating `waiting` as a finish.
- Adopting Orca's inline SVG panel icons or `mcpServers` (deferred; would raise the engine floor).

## Decisions

- **Normalize `waiting` to `blocked` inside the tracker.** `AgentRunTracker.observe` keeps its normalized last state, so `working → waiting` reports once and `waiting → blocked` reports nothing. Rename the transition to `needsInput` in `AgentTransition` and `shouldNotify` so the internal vocabulary matches the documented meaning; `done` stays separate. Alternative: add a `waiting` transition and handle it in both call sites; rejected because it duplicates the notification branch and invites drift.
- **Leave the `done` path untouched.** `waiting` never records a follow-up and never clears the working clock. An agent that waits and later finishes still reports its working time from the last `working` start.
- **Keep two labels, one tone.** The detail keeps `Needs input` for `blocked`, and gives `waiting` its own clearer label, "Waiting for you" / "Esperando tu respuesta"; both use the warning tone. The host distinguishes the two states and users may care which one appeared.
- **Documentation, not code, for the CA change.** Orca 1.4.280 forwards TLS trust variables to plugin workers; the plugin already relies on Node's default trust store. No new setting or insecure TLS switch is added.

## Risks / Trade-offs

- [An agent reports `waiting` for something other than the person] → Orca documents both states as "needs a person"; if that changes, the tracker remains the single place to adjust.
- [A noisy agent oscillates `working → waiting`] → the tracker reports again only after a real `working` start, as it already does for `blocked`.
- [Engine floor stays 1.4.260, where `waiting` was already a valid state] → no compatibility problem; only the documentation clarified its meaning.
