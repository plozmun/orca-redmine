# Tasks

## 1. Tracker and notification

- [x] 1.1 Normalize `waiting` to the needs-input transition in `AgentRunTracker` (`src/followups.ts`), rename the transition to `needsInput`, and verify with tests in `src/followups.test.ts`: `waiting` reports once, `blocked → waiting` and `waiting → blocked` do not report twice, `waiting` records no hours and does not replace `done`.
- [x] 1.2 Make the worker notification branch use `needsInput` (`src/worker.ts`), extend `agentEvent` in `src/worker.test.ts` with `waiting`, and verify that `doneAndBlocked` notifies for `waiting`, records no follow-up, and that `done` alone still does not notify.
- [x] 1.3 Update the notification tests in `src/followups.test.ts` for `needsInput` and keep the `done`/`off` matrix, verified by `orca plugin test .`.

## 2. Task detail and strings

- [x] 2.1 Show `waiting` with the warning tone in the task detail (`src/panel.tsx`), change `agentRow.waiting` to "Waiting for you" / "Esperando tu respuesta", and verify with a `src/panel.test.tsx` fixture that renders the waiting label and warning state.
- [x] 2.2 Remove the unused `launch.doneBranch` and `comment.title` keys from `src/i18n/en.ts` and `src/i18n/es.ts`, verified by the i18n key-parity test and a search that reports no references.

## 3. Documentation and housekeeping

- [x] 3.1 Update README Features, Permissions and hook notes for `waiting`; add the corporate/self-signed CA note (`NODE_EXTRA_CA_CERTS`, `NODE_USE_SYSTEM_CA`, `SSL_CERT_FILE`, `SSL_CERT_DIR`, Orca 1.4.280+) where the Redmine connection is described, and correct the stale `orca plugin types` note. Verified by reading the rendered Markdown and checking the documented variables against Orca 1.4.283's plugin authoring reference.
- [x] 3.2 Move the orphaned `refreshStatusBar` JSDoc in `src/worker.ts` above the function, and record "checked 1.4.283, still reserved" in the Gate tasks of `adopt-task-sources`, `adopt-host-connections` and `add-sidebar-task-card`; verified by `git diff`.
- [x] 3.3 Run `orca plugin validate .`, `orca plugin test .` and `orca plugin check .`; all green, plus `openspec validate handle-waiting-agent-state --strict`.

## Workflow follow-up

- Review the diff and archive the change with `openspec archive handle-waiting-agent-state` once the maintainer approves.
- Keep the release version and `engines.orca` unchanged: no manifest, capability or minimum-version change.
