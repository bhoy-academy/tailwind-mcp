// ============================================================================
// Tailwind MCP server (Netlify serverless function, zero dependencies)
// Speaks the MCP "Streamable HTTP" transport: POST JSON-RPC to this path.
// ============================================================================

// ---------------------------- CONFIG ----------------------------------------
const SERVER_INFO = { name: "tailwind-mcp", version: "1.0.0" };
const API_BASE = "https://api-v1.tailwind.ai";

// One env var per Tailwind login: <LABEL>_TAILWIND_API (or TAILWIND_API_<LABEL>)
// = API key (tw_pk_...). e.g. SLC_TAILWIND_API. The label is what Claude picks from.
// Key comes from Tailwind > Settings > Integrations > Tailwind API.
const LOGIN_VAR = /^(?:TAILWIND_API_(.+)|(.+)_TAILWIND_API)$/;
// ----------------------------------------------------------------------------

const PROTOCOL_VERSION = "2024-11-05";

function env(key: string): string | undefined {
  // @ts-ignore Netlify global exists at runtime
  const fromNetlify = (globalThis as any).Netlify?.env?.get?.(key);
  const v = fromNetlify ?? (globalThis as any).process?.env?.[key];
  return typeof v === "string" ? v.trim() : v;
}

type Login = { label: string; key: string };
function allEnv(): Record<string, string> {
  // @ts-ignore Netlify global exists at runtime
  const n = (globalThis as any).Netlify?.env?.toObject?.() || {};
  return { ...((globalThis as any).process?.env || {}), ...n };
}
function logins(): Login[] {
  return Object.entries(allEnv())
    .filter(([k, v]) => LOGIN_VAR.test(k) && v && String(v).trim())
    .map(([k, v]) => { const m = k.match(LOGIN_VAR)!; return { label: m[1] || m[2], key: String(v).trim() }; })
    .sort((a, b) => a.label.localeCompare(b.label));
}
function pickLogin(name?: string): Login | { error: string } {
  const all = logins();
  if (!all.length) return { error: "No <LABEL>_TAILWIND_API env vars are set." };
  if (!name) {
    if (all.length === 1) return all[0];
    return { error: `Specify login. Options: ${all.map((l) => l.label).join(", ")}` };
  }
  const q = String(name).trim().toLowerCase();
  const hit = all.find((l) => l.label.toLowerCase() === q);
  return hit || { error: `Unknown login "${name}". Options: ${all.map((l) => l.label).join(", ")}` };
}

async function api(loginName: string | undefined, method: string, path: string,
                   query?: Record<string, any>, body?: any) {
  const login = pickLogin(loginName);
  if ("error" in login) return { error: login.error };
  if (!path.startsWith("/")) path = "/" + path;
  if (!/^\/(v1\/|health)/.test(path)) return { error: "path must start with /v1/" };
  const url = new URL(API_BASE + path);
  if (query) for (const [k, v] of Object.entries(query)) {
    if (v === undefined || v === null || v === "") continue;
    if (Array.isArray(v)) v.forEach((x) => url.searchParams.append(k, String(x)));
    else url.searchParams.set(k, String(v));
  }
  const headers: Record<string, string> = {
    Authorization: `Bearer ${login.key}`,
    Accept: "application/json",
  };
  const init: RequestInit = { method: method.toUpperCase(), headers };
  if (body !== undefined && body !== null && !["GET", "DELETE"].includes(init.method!)) {
    headers["Content-Type"] = "application/json";
    init.body = typeof body === "string" ? body : JSON.stringify(body);
  }
  let res: Response;
  try { res = await fetch(url.toString(), init); }
  catch (e: any) { return { login: login.label, error: `network error: ${e?.message || e}` }; }
  const raw = await res.text();
  let data: any; try { data = JSON.parse(raw); } catch { data = raw; }
  const rate = {
    remaining: res.headers.get("x-ratelimit-remaining"),
    limit: res.headers.get("x-ratelimit-limit"),
  };
  if (!res.ok) return { login: login.label, httpStatus: res.status, error: data, rate };
  return { login: login.label, data, rate };
}

// ------------------------------ TOOLS ---------------------------------------
function loginProp() {
  const labels = logins().map((l) => l.label);
  return {
    type: "string",
    description: `Which Tailwind login to use. Options: ${labels.join(", ") || "(none configured)"}`,
    ...(labels.length ? { enum: labels } : {}),
  };
}
const queryProp = { type: "object", description: "Optional query string params (see api-docs.tailwind.ai), e.g. {\"status\":\"queued\"}.", additionalProperties: true };
const bodyProp = { type: "object", description: "JSON request body (see api-docs.tailwind.ai).", additionalProperties: true };
const acct = { type: "string", description: "Tailwind accountId (from tailwind_list_accounts)." };

type Tool = { def: () => any; run: (a: any) => Promise<any> };
function tool(name: string, description: string, props: Record<string, any>, required: string[],
              run: (a: any) => Promise<any>): Tool {
  return {
    def: () => ({
      name, description,
      inputSchema: { type: "object", properties: { login: loginProp(), ...props }, required: ["login", ...required] },
    }),
    run,
  };
}

const TOOLS: Record<string, Tool> = {
  tailwind_list_logins: {
    def: () => ({
      name: "tailwind_list_logins",
      description: "List the Tailwind logins this server holds keys for. Call first if unsure which login to use.",
      inputSchema: { type: "object", properties: {} },
    }),
    run: async () => ({ logins: logins().map((l) => l.label) }),
  },
  tailwind_list_accounts: tool("tailwind_list_accounts",
    "List Pinterest accounts (accountIds) connected under a Tailwind login.", {}, [],
    (a) => api(a.login, "GET", "/v1/accounts")),
  tailwind_list_boards: tool("tailwind_list_boards",
    "List Pinterest boards for an account.", { accountId: acct, query: queryProp }, ["accountId"],
    (a) => api(a.login, "GET", `/v1/accounts/${a.accountId}/boards`, a.query)),
  tailwind_list_posts: tool("tailwind_list_posts",
    "List Tailwind posts for an account. Common query: {status: 'queued'|'published'|'draft'}.",
    { accountId: acct, query: queryProp }, ["accountId"],
    (a) => api(a.login, "GET", `/v1/accounts/${a.accountId}/posts`, a.query)),
  tailwind_get_post: tool("tailwind_get_post", "Get one post.",
    { accountId: acct, postId: { type: "string" } }, ["accountId", "postId"],
    (a) => api(a.login, "GET", `/v1/accounts/${a.accountId}/posts/${a.postId}`)),
  tailwind_create_post: tool("tailwind_create_post",
    "WRITE. Create (and optionally schedule) a Pin. Body fields per docs, e.g. mediaUrl, title, description, url, boardId, sendAt.",
    { accountId: acct, body: bodyProp }, ["accountId", "body"],
    (a) => api(a.login, "POST", `/v1/accounts/${a.accountId}/posts`, undefined, a.body)),
  tailwind_update_post: tool("tailwind_update_post",
    "WRITE. Update or reschedule a post.",
    { accountId: acct, postId: { type: "string" }, body: bodyProp }, ["accountId", "postId", "body"],
    (a) => api(a.login, "PATCH", `/v1/accounts/${a.accountId}/posts/${a.postId}`, undefined, a.body)),
  tailwind_delete_post: tool("tailwind_delete_post",
    "WRITE. Delete a post. Confirm with the user first.",
    { accountId: acct, postId: { type: "string" } }, ["accountId", "postId"],
    (a) => api(a.login, "DELETE", `/v1/accounts/${a.accountId}/posts/${a.postId}`)),
  tailwind_account_analytics: tool("tailwind_account_analytics",
    "Account-level Pinterest analytics.", { accountId: acct, query: queryProp }, ["accountId"],
    (a) => api(a.login, "GET", `/v1/accounts/${a.accountId}/analytics`, a.query)),
  tailwind_top_pins: tool("tailwind_top_pins",
    "Top-performing Pins for an account.", { accountId: acct, query: queryProp }, ["accountId"],
    (a) => api(a.login, "GET", `/v1/accounts/${a.accountId}/top-pins`, a.query)),
  tailwind_usage: tool("tailwind_usage",
    "Credit and post usage for an account.", { accountId: acct }, ["accountId"],
    (a) => api(a.login, "GET", `/v1/accounts/${a.accountId}/usage`)),
  tailwind_request: tool("tailwind_request",
    "Call ANY Tailwind Public API endpoint (full API: timeslots, pin spacing, board sections, board lists, " +
    "bulk post-batches, generations, keywords, feeds, Turbo, designs, media uploads, group boards). " +
    "Paths start with /v1/ (reference: https://api-docs.tailwind.ai/rest-api/). " +
    "Non-GET methods change data in Tailwind: confirm with the user before calling them.",
    {
      method: { type: "string", enum: ["GET", "POST", "PATCH", "PUT", "DELETE"] },
      path: { type: "string", description: "e.g. /v1/accounts/123/timeslots" },
      query: queryProp, body: bodyProp,
    }, ["method", "path"],
    (a) => api(a.login, a.method, a.path, a.query, a.body)),
};
// ----------------------------------------------------------------------------

function rpcResult(id: any, result: any) { return { jsonrpc: "2.0", id, result }; }
function rpcError(id: any, code: number, message: string) {
  return { jsonrpc: "2.0", id, error: { code, message } };
}

async function handleRpc(msg: any) {
  const { id, method, params } = msg || {};
  switch (method) {
    case "initialize":
      return rpcResult(id, {
        protocolVersion: PROTOCOL_VERSION,
        capabilities: { tools: {} },
        serverInfo: SERVER_INFO,
      });
    case "ping":
      return rpcResult(id, {});
    case "tools/list":
      return rpcResult(id, { tools: Object.values(TOOLS).map((t) => t.def()) });
    case "tools/call": {
      const tool = TOOLS[params?.name];
      if (!tool) return rpcError(id, -32602, `Unknown tool: ${params?.name}`);
      try {
        const out = await tool.run(params?.arguments || {});
        return rpcResult(id, {
          content: [{ type: "text", text: JSON.stringify(out, null, 2) }],
          isError: !!(out && out.error),
        });
      } catch (e: any) {
        return rpcResult(id, { content: [{ type: "text", text: `Tool error: ${e?.message || e}` }], isError: true });
      }
    }
    default:
      if (id === undefined || id === null) return null; // notification
      return rpcError(id, -32601, `Method not found: ${method}`);
  }
}

// Gate: if MCP_PATH_TOKEN is set, POSTs must carry the token in the URL —
// /mcp/<token> (or ?token=<token>). Use this rather than MCP_SHARED_SECRET for
// Claude: its connector dialog takes a URL but cannot send custom headers.
function pathTokenOk(req: Request, context?: any): boolean {
  const required = env("MCP_PATH_TOKEN")?.trim();
  if (!required) return true;
  if (context?.params?.token && context.params.token === required) return true;
  try {
    const u = new URL(req.url);
    if (u.pathname.replace(/\/+$/, "").endsWith(`/${required}`)) return true;
    if (u.searchParams.get("token") === required) return true;
  } catch { /* fall through */ }
  return false;
}

export default async (req: Request, context?: any) => {
  if (req.method === "GET") {
    const envStatus: Record<string, boolean> = {};
    const loginLabels = logins().map((l) => l.label);
    envStatus["MCP_PATH_TOKEN"] = !!env("MCP_PATH_TOKEN");
    envStatus["MCP_SHARED_SECRET"] = !!env("MCP_SHARED_SECRET");
    return new Response(JSON.stringify({
      server: SERVER_INFO,
      status: "ok",
      transport: "streamable-http (POST JSON-RPC to this path)",
      tools: Object.keys(TOOLS),
      logins: loginLabels,
      env: envStatus,
      // Keep this block: when a gate 401s, it distinguishes a code/routing bug
      // from a mismatched env-var value in one request. A secret showing `true`
      // above only means it is PRESENT, not that it is the right string.
      diagnostics: {
        observedPathname: (() => { try { return new URL(req.url).pathname; } catch { return null; } })(),
        routeParams: context?.params ?? null,
        pathTokenCheckWouldPass: pathTokenOk(req, context),
      },
    }, null, 2), { headers: { "content-type": "application/json" } });
  }
  if (req.method !== "POST") return new Response("Method Not Allowed", { status: 405 });

  if (!pathTokenOk(req, context)) {
    return new Response(JSON.stringify(rpcError(null, -32001, "Unauthorized")),
      { status: 401, headers: { "content-type": "application/json" } });
  }

  const secret = env("MCP_SHARED_SECRET");
  if (secret) {
    const auth = req.headers.get("authorization") || "";
    if (auth !== `Bearer ${secret}`) {
      return new Response(JSON.stringify(rpcError(null, -32001, "Unauthorized")),
        { status: 401, headers: { "content-type": "application/json" } });
    }
  }

  let body: any;
  try { body = await req.json(); } catch {
    return new Response(JSON.stringify(rpcError(null, -32700, "Parse error")),
      { status: 400, headers: { "content-type": "application/json" } });
  }

  if (Array.isArray(body)) {
    const responses = (await Promise.all(body.map(handleRpc))).filter((r) => r !== null);
    return new Response(JSON.stringify(responses), { headers: { "content-type": "application/json" } });
  }
  const response = await handleRpc(body);
  if (response === null) return new Response(null, { status: 202 });
  return new Response(JSON.stringify(response), { headers: { "content-type": "application/json" } });
};

export const config = { path: ["/mcp", "/mcp/:token"] };
