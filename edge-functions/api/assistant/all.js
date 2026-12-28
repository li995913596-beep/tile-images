// EdgeOne 边缘函数：/api/assistant/all -> 小诺 Worker GET /api/all（公开在途批次）
// 见 ask.js 头注：白名单代理，管理接口不进公共代理。
// 不转发任何请求头/参数；60 秒边缘缓存（在途每日更新，ETA 更新后大陆最多晚 1 分钟）。
const ORIGIN = "https://noble-assistant.noble-kyson.workers.dev";

export async function onRequestGet() {
  let upstream;
  try {
    upstream = await fetch(ORIGIN + "/api/all", {
      method: "GET",
      headers: { accept: "application/json" },
      redirect: "error",
      ...(typeof AbortSignal !== "undefined" && typeof AbortSignal.timeout === "function" ? {signal: AbortSignal.timeout(5000)} : {}),
    });
  } catch {
    return new Response(JSON.stringify({ ok: false, error: "assistant unavailable" }), {
      status: 502,
      headers: {
        "content-type": "application/json; charset=utf-8",
        "cache-control": "no-store",
        "x-content-type-options": "nosniff",
      },
    });
  }
  return new Response(upstream.body, {
    status: upstream.status,
    headers: {
      "content-type": upstream.headers.get("content-type") || "application/json; charset=utf-8",
      "cache-control": "public, max-age=60, s-maxage=60",
      "x-content-type-options": "nosniff",
    },
  });
}
