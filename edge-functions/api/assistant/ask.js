// EdgeOne 边缘函数：/api/assistant/ask -> 小诺 Worker GET /api/ask（公开在途查询）
// 白名单即文件清单：只有 ask/all/visit 三个文件，管理接口
// （capacity/access/access-device）不建路由、不代理，admin 继续直连 workers.dev。
// 纪律：不转发 Authorization/Cookie；q 长度上限；回源 5 秒超时，失败 502 JSON
// （widget 显示加载失败，库存查询不受影响）；60 秒边缘缓存省额度（在途每日更新）。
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

export async function onRequestGet({ request }) {
  const url = new URL(request.url);
  const q = url.searchParams.get("q") || "";
  if (q.length > 200) return deny(400, "query too long");
  const type = url.searchParams.get("type") || "";
  if (type.length > 32) return deny(400, "bad type");
  const qs = new URLSearchParams();
  if (q) qs.set("q", q);
  if (type) qs.set("type", type);
  let upstream;
  try {
    upstream = await fetch(ORIGIN + "/api/ask?" + qs.toString(), {
      method: "GET",
      headers: { accept: "application/json" },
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
      "cache-control": "public, max-age=60, s-maxage=60",
      "x-content-type-options": "nosniff",
    },
  });
}
