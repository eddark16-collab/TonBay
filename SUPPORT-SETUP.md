# GemBay Support v1 — staged setup
Separate bot, separate webhook, no trading or gift-transfer commands. Do not reuse the marketplace token.
1. Create GemBay Support using @BotFather /newbot. Confirm the actual username.
2. Set production-only Vercel secrets GEMBAY_SUPPORT_BOT_TOKEN, GEMBAY_SUPPORT_WEBHOOK_SECRET (random 32+ characters, A-Z a-z 0-9 _ -), GEMBAY_SUPPORT_ADMIN_ID (numeric operator ID). Never commit or paste tokens into chat.
3. Review and apply db/support-v1.sql to staging first; verify anon/authenticated cannot access tickets, service_role can, duplicate updates do not create duplicates. Apply to production only after review.
4. Deploy reviewed code; register the new bot webhook at https://tonbay.vercel.app/api/support-webhook with its own secret_token and allowed_updates ["message","callback_query"]. Verify getMe before setWebhook; do not alter the primary bot webhook.
5. Operator starts the support bot; test /start, category, ticket, screenshot, /queue, /ticket UUID, /reply UUID message, /close UUID, My Support Tickets. Test unauthorized admin command and invalid webhook secret.
6. Only after verification add the confirmed support username to Settings and main bot menu.
Limitations: initial ticket + latest answer only, no multi-message thread, AI, transaction lookups or in-app admin UI yet. Screenshot file IDs stay private. Define retention/deletion policy before public launch.
