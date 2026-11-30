# Tailwind MCP

Netlify-hosted MCP server for the Tailwind Public API (https://api-docs.tailwind.ai).
One server, any number of Tailwind logins (SLC, CMP, TM, CWK). Every tool takes a `login` argument.

Deploys automatically from GitHub (`main`) to Netlify project `academy-tailwind-mcp`.

## Env vars (Netlify > Project configuration > Environment variables)

One var per Tailwind login. The part before `_TAILWIND_API` is the label Claude uses.
(`TAILWIND_API_<LABEL>` also works.)

- SLC_TAILWIND_API
- CMP_TAILWIND_API
- TM_TAILWIND_API
- CWK_TAILWIND_API

Value = API key (`tw_pk_...`) from Tailwind > Settings > Integrations > Tailwind API.
Add a login later by adding another <LABEL>_TAILWIND_API and redeploying. No code change.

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

- GET https://academy-tailwind-mcp.netlify.app/mcp shows tools, all 4 logins.
- Connector URL: https://academy-tailwind-mcp.netlify.app/mcp (no OAuth fields).
