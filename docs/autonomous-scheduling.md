# Autonomous Scheduling

Open **Brigade → Backlog** in a local Git project and turn on **Autonomous Scheduling**. The default is off. In supervised mode the scheduler prepares eligible jobs. Each worker launch still requires a separate decision. Opening a project, enabling the queue or importing a file cannot start an agent.

![Brigade backlog showing an isolated worker and a dependent job waiting for landing](screenshots/autonomous-scheduling.png)

## Try two skills

Choose **Add a skill**, then load or paste one Markdown file at a time. Review the text before adding it. Keep untrusted instructions out of worker requests.

```markdown
---
name: regression-review
schedule: backlog.ready
priority: 90
paths: src
criteria: Report the affected tests and any API changes.
---
Check the implementation against the existing public API.
```

Add the second job after the first so its dependency already exists.

```markdown
---
name: release-notes
schedule: change.saved
priority: 30
after: regression-review
paths: docs
criteria: Link the evidence for each claim.
---
Summarize the landed API changes for the release notes.
```

Choose **Review launch** for the first job. Pick the provider, model and optional reviewer, then confirm in the normal worker form. Each worker keeps its own worktree and approval requests. The second job can become ready only after a matching event and the first job's successful local landing. A worker reply or a passing test alone cannot complete a dependency.

## Scheduling rules

- `backlog.ready` is eligible immediately. `change.saved` is signaled by a successful team turn reporting edits or a local landing. `checks.passed` is signaled when an approved Brigade check passes. These are project events. Use `after` to bind work to specific predecessors.
- The queue records events for waiting jobs while enabled, including when the panel is closed. Closing the application pauses event collection. There is no external daemon, scan for repository instructions, issue tracker import or arbitrary script execution.
- Each import is a single job. Use a unique name with up to 80 letters, digits, underscores or hyphens. A project holds up to 250 entries, including history. Repeated events do not create another job.
- The supported front matter is one field per line. Include a name, schedule and criteria (or a description). The plain body holds the assignment. Use exact event names. Prose schedules, executable fields and slash commands are rejected.
- Priority ranges from 0 to 100 and defaults to 0. Higher priorities come first, with names breaking ties. Use commas for multiple paths or dependency names. File paths are relative to the repository. A directory covers its children. Missing scope reserves the whole project.
- The default limit is two. You can choose between one and four. Existing workers and ready jobs reserve capacity. These limits govern scheduler offers. Manual team controls retain their own limits.
- The worker receives the declared paths. Brigade still verifies its scope, checks and independent review against the same revision before landing.

## Recovery and rollback

Jobs persist in the local profile file `autonomous-scheduling.sqlite`, keyed by repository root. A transactional claim precedes launch. Reopening a window checks the existing worker. A missing worker after an interrupted launch blocks the claim to prevent a duplicate. Inspect the original chat and checkout before creating replacement work. After you discard a worker lane, you can choose **Requeue** for its job. A fresh approval is required. A discarded lane cannot release a dependent job.

To pause, turn scheduling off. This invalidates pending launch forms and leaves the queue in place. Workers already approved continue under the team's stop controls. No automatic merge, retry spend or extra provider account is enabled. The scheduler itself needs no GPU, Go installation or external database.
