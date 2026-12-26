# Patch Notes

Read ARCHITECTURE.md first.

## publik API
- Base URL: https://publikhq.com/api/v1 (OpenAI Chat Completions, Responses, Anthropic Messages)
- Models: publik-fast, publik-balanced, publik-smart or a vendor/model name from GET /models; never a bare model name
- Sign in with publik: the gate (host/publik.ts) runs before the first screen at the Publik address. server/publik.server.ts also sends usage telemetry. The sign-in runs inside the app (embed_url)
- Key: per-person `pk_` from POST /installs, kept encrypted on the server (server/people.ts), never sent to the browser
- App token: PUBLIK_APP_TOKEN on the server
- 402: show error.message; Get a plan shows plan_embed_url inside the app
- Never print or log a key
- Docs: https://publikhq.com/llms.txt, https://publikhq.com/developers, https://publikhq.com/skills/api.md
