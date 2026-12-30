# Verified Coding

Choose **Verified Coding** in the desktop workflow menu for a single coding request in a local project. Use a normal coding session outside plan and read-only modes. The workflow also accepts an explicit command.

```text
/poteto-mode verified Preserve the refund rules when changing the eligibility function.
```

## Try the example

1. Put Bend 2.0.41 and Lean 4.34.0 on the desktop application's PATH. Bend builds its independent kernel the first time it is needed. Other workflows work without either tool.
2. Open a copy of the [refund example](verified-coding) as a project. Read [LAWS.bend](verified-coding/LAWS.bend) before submitting. Its three rules reject duplicate and excessive refunds while allowing a valid refund.
3. Send the request above. The agent may change [Refund.bend](verified-coding/Refund.bend) and [PROOF.bend](verified-coding/PROOF.bend). DevPilot records the original law file before dispatch. Start a fresh request if you deliberately change the rules.
4. Expand the result on your message to see the proof status, project checks, number of commands, and identifiers for the original laws and the checked files. For a direct check, run `bend PROOF.bend --verdict` from the example folder. Change the first branch of `canRefund` to return `True{}` and run it again. The duplicate-refund rule will fail.

## What counts as evidence

Sending this workflow authorizes a local check of the proof. DevPilot copies only the referenced Bend sources into a temporary directory and asks the independent kernel for its verdict. It never runs the program being proved. Missing tools, missing proofs, changed laws or changing inputs cannot give a passing proof. Stopping, restarting or replacing a pending turn cannot turn an unfinished check into a pass.

[Project checks](checks.md) retain their existing settings, triggers and approvals. A combined pass needs both the proof and successful project checks for that turn. A passing proof can appear beside **project checks unverified** when no applicable command ran, the checks combined edits from multiple turns, or work is still running in the background. Finish that work and run a separate verified turn to collect fresh evidence. There is no automatic merge or extra paid reviewer.

A proof establishes only the stated Bend properties. The laws in this example say nothing about currency conversion, payment storage or the correctness of an implementation in another language. Review the laws and their connection to the actual code, and keep running the project's tests.

In this desktop example, an approved command checks the public function signature. It still passes after the implementation starts allowing duplicate refunds. Bend catches the change because it violates the original law.

![The same project check passes for both versions, while the second Bend proof fails](screenshots/verified-coding.png)

## Supported proof files

Use a regular UTF-8 `LAWS.bend` with at least one top-level law, and a `PROOF.bend` importing it directly. Use `import Base` and local sibling imports such as `import ./Refund.bend as Refund`. Put each import on its own line. Use simple ASCII filenames. Remote imports, directory traversal, symbolic and hard links, and device files are refused. The check reads at most 32 files, 256 KiB each and 1 MiB in total.

For development, `pnpm verify:bend` checks DevPilot's own scheduling and acceptance rules. Run the optional real-toolchain test with `DEVPILOT_TEST_BEND` set to `1` and `pnpm exec vitest run tests/verification-project.test.ts`.
