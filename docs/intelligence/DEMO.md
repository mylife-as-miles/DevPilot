# Demonstrate persistent cross-agent memory

## Deterministic replay

From the repository root, install dependencies and run the two reproducible checks.

```sh
pnpm install --frozen-lockfile
pnpm intelligence:smoke
pnpm intelligence:demo
```

The demo copies the checkout fixture into a temporary folder. Three independent Node processes use the production tool dispatcher and a real RelateDB store. The Claude fixture saves an API compatibility decision. The Codex fixture reopens the store, receives the decision for a new task and saves a discount rule. The final Claude fixture retrieves the discount rule. Each retrieval prints provenance and context bytes. The disabled comparison yields zero memory context. This replay measures available context and persistence. Live model correctness, token savings and repeated investigation require a signed-in comparison.

## Desktop walkthrough

1. Copy `scripts/intelligence-fixture/checkout.ts` into a scratch project folder and open a Claude Code session there. Use a write-capable mode such as Ask.
2. In **Context → Project memory**, select **Enable project memory**. Ask Claude to keep both total and currency in the checkout response for an older client. Ask it to record the architectural decision through its project memory tool and cite `checkout.ts`.
3. Open the memory and inspect the session, agent, timestamp and affected file. Quit and restart Devpilot.
4. Start a fresh Codex conversation in the same folder and choose Ask before the first turn to expose mutation tools. Ask it to add discounts to `checkout.ts` while preserving the existing checkout contract. The Context panel shows the memories delivered, which you can inspect. Ask Codex to save the rule that discounts are rounded before application.
5. Open a separate Claude Code conversation and ask where discounts are rounded. Have it use `search_project_memory` and inspect the Codex evidence.
6. Disable memory in the project's settings and repeat the same query in a separate session. Compare the indicator and the constraints each agent mentions. Use the same model, instructions and acceptance checks for a live token or task comparison.

New Codex threads receive dynamic tools at creation. Older threads keep their original tool list and can receive automatic context when their next task is eligible.
