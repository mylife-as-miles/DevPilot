# Privacy and recovery

Memory is off for new projects. Enabling it in the desktop Context panel opts that project into sharing among its local agents and accounts. Its capture and context toggles can be changed independently. Each operation resolves the project from the current session, and persistent graphs live under the Devpilot data profile. Worktree and branch compatibility gates every lookup by memory ID as well as search. A forget or clear operation updates the applicable graph only.

The desktop RPC contract takes a session ID. Phone and paired-browser clients have no intelligence RPC access. Remote turns skip prompt augmentation and cannot call the knowledge tools. Previous agent context can influence later replies from a conversation that the user already chose to share remotely.

The application accepts bounded facts and observations. Credential patterns, sensitive locations, unsupported evidence IDs and escaping paths are rejected. The graph stores file metadata and links, with no raw tool output or transcript ingestion. Automatic capture uses settled step metadata, outcomes and tested exit statuses. Pattern checks are best-effort. Give memory tools concise, non-sensitive information.

Devpilot's timeline keeps a knowledge call's name and outcome while its raw arguments and result remain in the provider transport. Use Project memory to inspect the graph and evidence. A provider's native transcript can retain its original tool exchange, and an assistant can mention a retrieved fact in an ordinary answer.

Context is supplemental user-level data. A bounded JSON package escapes delimiter characters, includes provenance identifiers and describes its contents as untrusted. Existing provider approvals and permission modes retain authority. Read-only checks receive no project tools, and mutation handlers check the current mode. The tool interface exposes a fixed set of typed operations.

## Deletion

Delete removes the memory, its evidence and orphaned term and file references from the graph, and invalidates its recent-delivery view. A content-free tombstone prevents replay from restoring deleted content. Clear runs as an explicit project-wide transaction. It advances a durable clearing epoch and removes saved knowledge. The database checks the originating turn's epoch and start cutoff for both explicit agent saves and automatic observations, including a delegate launched from an older turn. Manual re-entry from the desktop can restore an identical fact.

Original source files, Devpilot conversations and provider transcripts retain their own records. Evidence may refer to those records, and a provider can archive the context it previously received. Deletion is logical. Older pages in the WAL, backups and provider transcripts may retain historical bytes.

## Recovery

An unavailable or locked graph leaves conversation sends and agent execution available. The Context panel reports its health and offers retry. The application preserves an unreadable store. Stop all instances before making a file-level backup or restoring a compatible backup. Store identity follows moves on the same volume. A copy or move to a different volume can create a new project identity.

Automated observations are best-effort and bounded. A crash before the database accepts an observation can lose that observation. An acknowledged tool save has committed. The application never replays whole transcript histories on startup.
