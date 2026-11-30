# Tailwind MCP

Netlify-hosted MCP server for the Tailwind Public API (https://api-docs.tailwind.ai).
One server, up to 4 Tailwind logins (SLC, CMP, TM, CWK). Every tool takes a `login` argument.

Deploys automatically from GitHub (`main`) to Netlify project `academy-tailwind-mcp`.

## Env vars (Netlify > Project configuration > Environment variables)

| Var | Value |
|---|---|
| TAILWIND_KEY_1 to _4 | API key (`tw_pk_...`) from Tailwind > Settings > Integrations > Tailwind API, one per login |
| TAILWIND_LABEL_1 to _4 | Short name for that login (what Claude picks from) |

After changing env vars, redeploy (Deploys > Trigger deploy > Clear cache and deploy site).
No MCP_SHARED_SECRET: it breaks Claude connector registration.

## Tools

- tailwind_list_logins
- tailwind_list_accounts, tailwind_list_boards, tailwind_list_posts, tailwind_get_post
- tailwind_create_post, tailwind_update_post, tailwind_delete_post (WRITE)
- tailwind_account_analytics, tailwind_top_pins, tailwind_usage
- tailwind_request: any `/v1/...` endpoint, any method (full API)

## Limits

Per API key: 5,000 requests/day, 10/sec.

## Verify

- GET https://academy-tailwind-mcp.netlify.app/mcp shows tools, logins, env all true.
- Connector URL: https://academy-tailwind-mcp.netlify.app/mcp (no OAuth fields).
