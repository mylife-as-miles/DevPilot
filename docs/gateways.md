# Gateway accounts

A gateway account runs Claude Code or Codex through an endpoint you run or use, instead of the
agent's own sign-in. You give the gateway's address and, where it asks for one, a key you are
allowed to use. The one exception is a ChatGPT plan, which you add by signing in on OpenAI's own page
([below](#chatgpt-plan)).

## What it supports

- **Gateways:** CLIProxyAPI (with API keys), LiteLLM, OpenRouter, Ollama, LM Studio, and any
  server that speaks one of the protocols below. Several gateways side by side.
- **Protocols:** Anthropic Messages (`/v1/messages`, for Claude Code), OpenAI Responses
  (`/v1/responses`, for Codex) and Chat Completions (`/v1/chat/completions`, for OpenCode).
  Devpilot finds out which ones a gateway speaks by sending each an empty request, which costs
  nothing; you can choose them by hand.
- **Models:** read from the gateway's own listing (`/v1/models`, plus Ollama's `/api/show`,
  LM Studio's `/api/v0/models` and LiteLLM's `/model/info` where they answer), with what is known of
  each: tools, vision, reasoning, context. Only models that can use tools are offered to an agent;
  you can turn any of them off, and a model the listing lacks can be typed in.
- **Keys:** kept in the operating system's credential store (Electron's `safeStorage`: DPAPI on
  Windows, the Keychain on macOS, the Secret Service on Linux). Where there is no store, keys stay in
  memory until Devpilot closes and nothing is written. A key is used only after you confirm you may
  use it with Devpilot. Several keys of one gateway are used in turn: a key that is told to wait
  (429) rests, a refused key (401, 403) is set aside, and the same request goes on with the next key.
- **Where it runs:** on this computer, on your network (plain http only after you confirm it), on
  your tailnet (Tailscale's 100.64.0.0/10, fd7a:115c:a1e0::/48 and `*.ts.net` names), or on the
  internet over https only.
- **Who pays:** each gateway says it: a subscription, billed per use, your own hardware, or not sure.
  **Subscription Only** (Settings › Gateways) keeps anything automatic off a separately billed
  source: no credits at a limit, and no chat title, delegated task or move on a gateway billed per
  use or of unknown billing. A chat on a gateway account never moves to another account or another
  source by itself; at a limit it waits for you.
- **Never silent:** the model menu lists the gateway's models by their own names. When a gateway
  answers with a different model than the one asked for, Devpilot says so once.

## How it works

The agent never sees your key. Each agent process talks to a relay inside Devpilot on 127.0.0.1
(a random port, `/g/<gateway>/v1/...`) with a token made for this run; the relay checks the token,
the path, the model, and that the request comes from this computer and no web page, puts your key
in, and passes the answer through as it streams.

- Claude Code: `ANTHROPIC_BASE_URL` and `ANTHROPIC_AUTH_TOKEN` point at the relay; its model
  aliases point at the gateway's models; nonessential traffic is off.
- Codex: a model provider of its own (`-c model_provider=...`, `wire_api="responses"`) for that
  account's process only.
- OpenCode: a provider per gateway you turn on for it, merged over your own inline config.

Every other account is untouched: an account without a gateway starts exactly as before. Your
Claude Code and Codex subscriptions keep signing in through their own official flows.

## What it does not do

Devpilot does not log in to a Claude or Gemini subscription for a gateway, and does not pool
sign-ins. Anthropic's terms do not allow a consumer plan's OAuth token to be used in another tool, so
Claude Code's own sign-in stays Claude Code's. Run CLIProxyAPI with API keys you are allowed to use.

## Next: a gateway Devpilot runs

`server/services/gateway/sources.ts` holds where a gateway comes from. Today every gateway is
`external` (you run it). A `managed` source would start and stop a CLIProxyAPI binary you installed,
on 127.0.0.1, and hand its address to the same code; nothing else changes.

## ChatGPT plan

**Sign in with ChatGPT** (Settings › Gateways) adds a ChatGPT plan: Codex then runs on the plan you
sign in with, through OpenAI's own programme for "open-source and locally hosted apps". Devpilot is
open source (MIT) and runs on your computer, which is the case that programme is written for. This is
separate from Codex's own "Sign in with ChatGPT", which is unchanged and needs none of this.

1. Devpilot opens OpenAI's sign-in page in your browser. You sign in and allow plan usage there;
   Devpilot never sees your password.
2. The page returns to Devpilot on 127.0.0.1. Devpilot reads the models your plan lists.
3. **Add account** beside Codex makes a Codex account that runs on the plan. Claude Code and OpenCode
   cannot use it.

What you should know:

- **Who pays:** your plan. OpenAI shows the usage at
  [chatgpt.com/settings/usage](https://chatgpt.com/settings/usage), where you can also cap what
  Devpilot may use in a week. Devpilot cannot read those figures, so the account shows "Limits in
  ChatGPT", and it says so when OpenAI answers that a limit is reached. It then waits for you: it
  never goes on with another account or a billed key.
- **Where the sign-in is kept:** in the operating system's credential store, or in memory until
  Devpilot closes where there is none. Codex never gets the token: the relay puts it on each request
  and renews it (OpenAI's tokens last an hour).
- **Leaving:** Sign out revokes the sign-in at OpenAI. You can also disconnect Devpilot in ChatGPT;
  Devpilot then asks you to sign in again.
- **Which plans:** OpenAI's pages disagree (Plus and Pro in the quickstart; Go, Plus, Pro and Business
  in the help article). If yours is not eligible, OpenAI says so on its page or in its answer.
- **How far it is tested:** against a stand-in for OpenAI's sign-in server and API that follows the
  documentation as read on 25 Dec 2026. It has not yet been run with a real ChatGPT plan.

Sources:
[Sign in with ChatGPT](https://developers.openai.com/siwc),
[open-source overview](https://developers.openai.com/siwc/token-sharing-open-source),
[quickstart](https://developers.openai.com/siwc/quickstart),
[UI guidelines](https://developers.openai.com/siwc/ui-ux-guidelines),
[Using your ChatGPT plan in other apps and sites](https://help.openai.com/en/articles/20001542-using-your-chatgpt-plan-in-other-apps-and-sites),
[community thread on eligibility](https://community.openai.com/t/sign-in-with-chatgpt-are-free-closed-source-local-apps-eligible/1423994),
[Using Codex with your ChatGPT plan](https://help.openai.com/en/articles/11369540-using-codex-with-your-chatgpt-plan),
[Anthropic: legal and compliance](https://code.claude.com/docs/en/legal-and-compliance).
