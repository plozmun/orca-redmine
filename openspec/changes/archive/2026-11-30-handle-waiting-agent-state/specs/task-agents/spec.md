# Spec Delta

## ADDED Requirements

### Requirement: Waiting is a request for the person
The task detail SHALL present an agent whose state is `waiting` as needing the person, with the same warning tone as `blocked`, and SHALL keep its own label. It SHALL NOT present `waiting` as a neutral or idle state.

#### Scenario: Agent waiting on folder trust
- **GIVEN** the detail of #4077 lists a Codex agent "Working" in `4077-checkout`
- **WHEN** that agent changes to `waiting` while it waits on folder trust
- **THEN** its row shows the "Waiting for you" label with the warning tone, without reopening the task
