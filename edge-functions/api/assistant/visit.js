// EdgeOne 边缘函数：/api/assistant/visit -> 小诺 Worker POST /api/visit
// 访问信标：只回自己设备的拉黑标记。转发 Authorization（Worker 服务端验
// Firebase token 做账号归因）与 User-Agent，不转发 Cookie；body ≤1KB 且须为 JSON。
// 真实 IP/地区：经代理后 Worker 看到的是 EdgeOne 出口，故从 context.request.eo
// 取客户端 IP/GEO，以 x-xn-* 头转发；Worker 仅在共享密钥头匹配其环境变量
// ASSISTANT_PROXY_SECRET 时采信（防直连 workers.dev 伪造）。密钥配在
// EdgeOne 环境变量与 Worker secret，不进仓库；未配密钥时不发可信头，
// 访问记录退化为 EdgeOne 出口 IP（功能不中断，上线后需大陆设备验证一条记录）。
const ORIGIN = "https://noble-assistant.noble-kyson.workers.dev";

function deny(status, error) {
  return new Response(JSON.stringify({ ok: false, error }), {
    status,
    headers: {
      "content-type": "application/json; charset=utf-8",
      "cache-control": "no-store",
      "x-content-type-options": "nosniff",
    },
  });
}

export async function onRequestPost(context) {
  const { request } = context;
  const text = await request.text();
  if (text.length > 1024) return deny(413, "body too large");
  try { JSON.parse(text); } catch { return deny(400, "bad json"); }

  const headers = new Headers();
  headers.set("accept", "application/json");
  headers.set("content-type", "application/json");
  const ua = request.headers.get("user-agent");
  if (ua) headers.set("user-agent", ua.slice(0, 300));
  const auth = request.headers.get("authorization");
  if (auth && auth.startsWith("Bearer ") && auth.length < 4096) {
    headers.set("authorization", auth);
  }
  const secret = context.env?.ASSISTANT_PROXY_SECRET || "";
  const eo = request.eo || {};
  const clientIp = trustedIp(request);
  if (secret && clientIp) {
    headers.set("x-xn-proxy-secret", secret);
    headers.set("x-xn-client-ip", clientIp);
    const region = [eo.geo?.countryName, eo.geo?.regionName, eo.geo?.cityName]
      .filter(Boolean).join(" · ").slice(0, 80);
    if (region && /^[ -~]+$/.test(region)) headers.set("x-xn-client-region", region);
  }

  let upstream;
  try {
    upstream = await fetch(ORIGIN + "/api/visit", {
      method: "POST",
      headers,
      body: text,
      redirect: "error",
      ...(typeof AbortSignal !== "undefined" && typeof AbortSignal.timeout === "function" ? {signal: AbortSignal.timeout(5000)} : {}),
    });
  } catch {
    return deny(502, "assistant unavailable");
  }
  return new Response(upstream.body, {
    status: upstream.status,
    headers: {
      "content-type": upstream.headers.get("content-type") || "application/json; charset=utf-8",
      "cache-control": "no-store",
      "x-content-type-options": "nosniff",
    },
  });
}

function trustedIp(request) {
  const ip = String(request.eo?.clientIp || "").trim();
  return /^[a-fA-F0-9.:]{3,45}$/.test(ip) ? ip : "";
}
// Connectivity check only. Never return IPs, credentials or create access records.
export function onRequestGet({ request, env }) {
  const ok = !!trustedIp(request) && !!env?.ASSISTANT_PROXY_SECRET;
  return new Response(null,{status:ok?204:503,headers:{"cache-control":"no-store"}});
}
