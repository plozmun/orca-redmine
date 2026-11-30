# Spec Delta

## MODIFIED Requirements

### Requirement: Optional notification
With setting `agentNotification` set to `done` or `doneAndBlocked`, the plugin SHALL show a desktop notification naming the task number and subject when a follow-up is recorded, and with `doneAndBlocked` also when the main agent on a linked task becomes `blocked` or `waiting`. The default SHALL be `off`. Notifications SHALL NOT include the task description or comments.

#### Scenario: Default is off
- **GIVEN** the setting has its default value
- **WHEN** an agent on a linked task finishes
- **THEN** the follow-up is recorded and no notification is shown

#### Scenario: Blocked agent
- **GIVEN** `agentNotification` is `doneAndBlocked`
- **WHEN** the main agent on #4077 becomes blocked
- **THEN** a notification says the agent on #4077 needs input, and no follow-up is recorded

#### Scenario: Waiting agent
- **GIVEN** `agentNotification` is `doneAndBlocked`
- **WHEN** the main agent on #4077 becomes waiting, as a Codex agent does while it waits on folder trust
- **THEN** a notification says the agent on #4077 needs input, and no follow-up is recorded
