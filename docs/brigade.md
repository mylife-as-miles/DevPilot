# Coordinate development with Brigade

In the desktop app, start in a project chat on a named branch in a trusted Git repository. Use Git 2.38 or newer. Open **Brigade** from the tree icon beside the workflow menu or type `/brigade`. This chat is the coordinator. A worker can open the same board and return to the coordinator.

![Worker chat with a passed check and review findings beside another waiting for input](brigade.png)

## Split and delegate work

To get help dividing a project, type `/brigade Add session expiry without changing the API` in the coordinator chat. **Plan units** prepares a planning prompt. Review the draft before sending it to the current agent. The draft asks for planning only. Your agent’s current permissions and usage settings still apply.

![Coordinator project goal before drafting a planning request](brigade-plan.png)

After the reply, reopen **Plan units**. Up to four valid suggestions from the latest completed answer appear as editable units. Choose **Edit unit**, inspect the scope and assignment, choose a model and start one worker if you approve. Malformed plans, conflicting paths and requests with extra permissions, shell command fields or model settings are ignored. A suggestion never triggers a provider or tool call by itself.

Create one **New unit** per independent assignment. For example, one worker can change the session store and its tests while another updates the API documentation. Enter a name, an acceptance criterion and an agent and model available on this computer. **Start worker** authorizes that provider turn. Provider charges and account limits apply.

- Each worker starts from the committed checkout in its own Git worktree. Local uncommitted files and ignored dependency directories stay behind. Set up dependencies in a worker only after reviewing and approving the required steps.
- Optional comma-separated file and directory reservations are relative to the repository root. Overlapping reservations are rejected across active units in that checkout. Out-of-scope changes fail verification. Empty scope reserves nothing. A path reservation and Git worktree do not sandbox a local process.
- Each initial assignment uses the Rigorous workflow. Project intelligence, Relate access and handover follow the existing project settings. No plugin installation is needed.
- Select **Respond in chat** or **Open chat** to answer questions, approve changes, stop the worker and send further messages. A worker starts in an approval-seeking mode even when its coordinator skips prompts.
- A worker retains its chat, lane, verification records and queue position after restart. A running verification becomes interrupted. Recovery never repeats a shell command or purchases a review.

![Demo worker waiting for approval of a change in its isolated chat](brigade-chat.png)

The existing Relate integration recognizes Git worktrees registered with their shared repository. Project identity stays shared while the worktree and branch retain their own scope. If project capture is enabled, normal worker turns can record observed edits, in-turn test outcomes and failures. The board keeps its verification results in the local session and worker timeline. It never copies a raw report or private transcript into shared project memory.

## Review and land

1. After the worker stops, inspect its changes. Enter a **trusted local test command** and choose **Run check**. It runs once in the worker folder with your shell privileges. This uses the existing bounded check runner. Exit code zero records a pass. Select a check that exercises the change. A zero exit code alone cannot prove coverage.
2. Choose **Review** and confirm one read-only review, or opt into a single review after the worker’s first successful turn when creating it. Claude Code implementation goes to Codex and Codex implementation goes to Claude Code. This sends the assignment, follow-ups and the full proposed text diff to the reviewer. The automatic review waits until the project’s own checks have looked at the work and anything they sent back is fixed. An interrupted turn, archiving the worker or restarting the app consumes the automatic option. Another review requires a new confirmation.
3. Review findings appear in the worker chat. Address them there. A new turn clears the old checks and queue position. Missing credentials, mixed implementation providers, incomplete answers, binary diffs and text diffs over 48,000 bytes cannot pass. Split large units. OpenCode has no cross-family reviewer here. Demo uses a scripted review and cannot authorize landing.
4. Choose **Queue** when both gates pass for the same worktree contents, worker commit and target commit. The queue is first-in, first-out per local checkout, across coordinators. Choose **Withdraw** to remove a worker. Only the first worker can **Land locally** after confirmation. Landing stages and commits remaining verified edits, then fast-forwards the local target branch. It never pushes or merges a hosted pull request.
5. After the target advances, update remaining lanes from the target branch under your supervision and resolve conflicts in each worker. Run fresh checks and reviews before landing. If a check edits files, review the changes and run it again. A moved target, changed worktree or commit-hook mutation invalidates the previous approval and removes the affected worker from the queue. A temporary conflict in the destination checkout preserves its place if the verified revisions still match. To abandon work, use the lane’s existing discard action after saving anything you need.

## Delegate between computers

Use a private folder shared by the two computers. DevPilot and Cordlia use the same link format. The app authenticates records with a shared key. The contents are readable by anyone with access to the folder. Use a private network or an encrypted share with access restricted to the two parties. Keep the key outside the shared folder and outside project repositories.

Set these environment variables in each desktop process before starting the app. The two names are examples.

| Variable | Computer A | Computer B |
| --- | --- | --- |
| `BRIGADE_LINK_DIR` | Absolute path to the private share | Same share at its local absolute path |
| `BRIGADE_MACHINE` | `studio` | `laptop` |
| `BRIGADE_PEER` | `laptop` | `studio` |
| `BRIGADE_KEY_FILE` | Absolute path to a private local key file | Private local file containing the same key |

Use at least 32 random characters generated by a password manager. Transfer the key separately and restrict both local files to their owner. Use one receiver per machine name. Prefer a shared filesystem with exclusive file creation. Concurrent offline replicas cannot arbitrate approvals. The inbox supports up to 200 requests. Archive closed records together outside the share before reaching that limit.

1. On A, open **Linked computers**, enter the task and optional role or preferred model, then send. Keep secrets out of every message.
2. On B, open the intended local project and **Linked computers**. Read the request, select a local provider and model and approve usage before starting work. The sender cannot choose a filesystem path, run a shell command or approve a provider on the recipient’s behalf.
3. Use the worker chat on B. Share status and a written report explicitly. The board refreshes every ten seconds while the linked view is visible. The link exchanges requests, receipts, status, reports and stop requests. Files, transcripts, live approvals and Git changes stay local. Use your usual source-control process to transfer code.
4. **Sent** changes to **Awaiting approval** when B receives the request. If a send times out, retry the unchanged brief in the same form. Before approval, B can choose **Confirm cancellation** for a withdrawn request. After approval, B can interrupt the worker and share a **Stopped** report. Wait for that receipt before treating the work as stopped.
5. Resolve queued messages and wait for background work, checks and reviews to finish before sharing a final report. If the original coordinator was deleted after landing or discarding a worker, open another coordinator in the original project folder to send the report.

## When dispatch is blocked

DevPilot checks the coordinator again after claiming a linked request and after opening the worktree. A new stop, a different project, or a removed or archived coordinator cancels the launch. Changing the worker’s provider or model before dispatch also cancels it. If a worker chat already exists, inspect its worktree and notice before retrying. A previous stop does not block a new, explicitly approved assignment.

The worker must still own the assignment when an automatic review comes due. Discarding the work cancels that review.

## Verify without using a paid provider

Run `pnpm exec vitest run tests/brigade.test.ts tests/brigade-link.test.ts tests/brigade-plan.test.ts tests/lanes.test.ts --maxWorkers=1`. The tests use temporary Git repositories, Demo and a deterministic reviewer. They exercise real lane creation and landing, verification failures, interrupted work, restart recovery and the private link. They do not evaluate a live provider’s review quality.

### Optional dispatch proof

With Bend 2.0.41 and Lean 4.34.0 on PATH, run `pnpm verify:bend` at the repository root. The independent kernel checks the laws in `shared/verification/bend`. The script then compares the compiled model with TypeScript for every combination of cancellation, prerequisites, ownership and approval. The proof covers the decision on those four inputs. The tests above exercise how the application collects them. Neither tool is needed to run DevPilot.
