# Proposal

## Why

Orca 1.4.282/1.4.283 documented that `blocked` and `waiting` both mean an agent needs a person (`agents.list` and `agent.status.changed`; the clarification shipped with the Codex "Trust this folder?" fix). The plugin only reacts to `blocked`, so an agent that reports `waiting` never sends the "needs input" notification and its row looks neutral in the task detail. Codex already reports `waiting` while it waits on folder trust.

## What Changes

- Treat `waiting` as "needs input" in the agent run tracker: report the transition once, whether caused by `blocked` or `waiting`, and do not report it again when an agent alternates between the two.
- Keep the existing meaning of `done`: `waiting` is not a finish and records no follow-up. The working-time clock is unchanged.
- With `agentNotification = doneAndBlocked`, notify when the main agent enters `waiting` as well as `blocked`.
- In the task detail, show a `waiting` agent with the warning tone and a clearer "Waiting for you" label (it is waiting for the person).
- Document corporate/self-signed CAs: Orca 1.4.280+ forwards `NODE_EXTRA_CA_CERTS`, `NODE_USE_SYSTEM_CA`, `SSL_CERT_FILE` and `SSL_CERT_DIR` to plugin workers, so the Redmine connection can trust a private CA.
- Correct the stale README/AGENTS note about `orca plugin types` (it works on 1.4.283; `npx tsc` still needs TypeScript installed).
- Housekeeping: remove two unused i18n keys, move an orphaned JSDoc block in the worker, and record in the blocked OpenSpec gates that 1.4.283 still reserves `taskSources`, `connections` and `sidebarCards`.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `task-followups`: the optional notification also fires when the main agent becomes `waiting`; no follow-up is recorded for it.
- `task-agents`: an agent in `waiting` is shown as needing the person, not as neutral.

## Impact

- `src/followups.ts` (`AgentRunTracker`), `src/worker.ts` (notification branch), `src/panel.tsx` (agent row tone), `src/i18n/en.ts` and `src/i18n/es.ts` (label wording), tests in `src/followups.test.ts` and `src/worker.test.ts`.
- README (Features and the Redmine connection/CLI notes) and AGENTS' note on `orca plugin types`.
- OpenSpec task notes only for the three blocked changes.
- No manifest, capability, hook or engine change: no re-approval and no new minimum Orca version.
