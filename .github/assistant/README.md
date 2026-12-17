# Owner setup for the IndexScope Worker

The public dashboard continues to run locally. The private workspace opens separately with Cloudflare Access. No API credentials go into the repository.

1. Revoke any previously exposed chatbot key in Anthropic. Leave the weekly news key alone. Confirm the replacement is a Cloudflare **Secret** named ANTHROPIC_API_KEY.
2. In Cloudflare **Storage & databases → D1 SQL Database**, create a free empty database named **indexscope-budget**. In **Workers & Pages → indexscope-ai → Bindings → Add binding → D1 database**, set the variable name to **BUDGET** and select that database. No manual tables needed.
3. Under **Access** confirm All traffic and find **Application values → AUD tag**. Copy that tag into the Worker’s **Settings → Variables and Secrets** as **ACCESS_AUD**. Add **OWNER_EMAIL** as a Secret with the single email you use to sign in to Cloudflare Access. Do not use a domain. Keep the existing authentication policy. This version pins the original Worker hostname and Access team, so check both before use.
4. Open [worker.mjs](worker.mjs) and use Copy raw file. In the Cloudflare Worker's **Edit code** replace the entire Hello World file with the copied module. Deploy and visit the Worker while signed in. Check that the private chat shows the expected market date. Signed-out visits should redirect to Access. Chat stays off until step 5.
5. Once rotation and authentication checks are complete, set **CHAT_ENABLED** to **yes** as a Text variable and deploy. This enables paid usage. Send one test question and inspect the evidence. Set it to **no** to stop. Never send credentials, verification codes or Access tokens in chat.

[Private workspace](https://indexscope-ai.717william.workers.dev/) · [Dashboard with Claude shortcut](https://717williamc.github.io/indexscope-v2/?claude=1). Public chat remains free. The dashboard iframe accepts only research requests from the exact Worker parent. Generated strategies are downloaded as validated JSON and imported manually into Strategy Library. No trading or automatic saving of drafts.

## Cost and privacy

At the checked [standard prices](https://platform.claude.com/docs/en/about-claude/pricing) for Claude Haiku 4.5 of $1 per million input and $5 per million output tokens, each limited request (16,000 serialized bytes maximum and 950 output tokens, plain text only) has a conservative five-cent allowance. D1 atomically reserves a slot before each call. 200 slots per UTC calendar month, normally 100 questions. Failed provider calls also consume slots. This is a usage guard, not an Anthropic invoice ceiling. No automatic retries. Recheck pricing before changes. Do not delete, restore or switch the database mid-month. For a separate provider-enforced ceiling use a dedicated Anthropic workspace with a $10 spend limit if supported. Avoid an organization-wide change that could interrupt weekly news. Taxes, external use of the key and other keys are outside this guard.

Only monthly counters are written by the Worker. The browser keeps up to 60 message entries locally by default. Turn off local history or clear chat on shared devices. Questions, the last six context excerpts and limited query results go to Anthropic. Provider and infrastructure retention policies apply. Answers can contain mistakes. Inspect the expandable evidence for actual scope, filters, timing and unsupported constraints.

## Verification

From this directory run node test.mjs then node check.cjs with Node 24, Playwright and Chromium. Tests use generated signing keys, in-memory SQLite and intercepted responses. No provider spend. The local render.json test artifact must not be committed.

## Owner dashboard

Ask IndexScope → Claude opens /?dashboard=1 on the authenticated Worker. Bookmark that address for direct access. The Worker root remains standalone. Deploy this revision of worker.mjs manually after Pages updates. No new bindings. The current route and selected view accompany questions. The dashboard stays in a separate-origin frame, with source and origin checks. Private chat stays in the owner window. Browser storage for dashboard preferences and custom strategies may be partitioned. Use JSON export/import if needed. Archived pages and external links may leave the integrated view.
