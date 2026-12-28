// /api/sales 实时版（替换旧 Firestore 快照版）
// 旧版读 Firestore salesSnapshot/current（停在 2026-12-25）+ 90 秒缓存，
// 后台再发布也不更新。本版与 /api/inventory 同源同法：EdgeOne 回源正式
// Worker /read+/version 读 D1 实时库存，服务端投影成业务员字段
// （与旧 sales_publish.project 口径一致），失败 503、绝不回退旧快照。
// sales.html 新版已直接走 /api/inventory 实时机制，本接口保留给旧书签/
// 旧页面/其他调用方，网址不变、拿到的是实时数据。
// 注意字段语义：version/updatedAt 是本次核对时间（非后台发布时间），
// rev 是正式库版本号；?rev= 与当前一致时回 {rev, unchanged:true}。
// 客户名 reserveDetail 与现行习惯一致保留（P0-03 权限档位确认后在此一处裁剪）。
const upstream = "https://noble-inventory-live.noble-kyson.workers.dev";

function reply(data, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      "Cache-Control": "private, no-store, max-age=0",
      "X-Content-Type-Options": "nosniff",
      "Access-Control-Allow-Origin": "https://kysonlovee.xyz",
    },
  });
}

async function readPage(n, after) {
  const response = await fetch(upstream + "/read", {
    method: "POST",
    redirect: "error",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ c: "inventory", n, after }),
    ...(typeof AbortSignal !== "undefined" && typeof AbortSignal.timeout === "function" ? {signal: AbortSignal.timeout(10000)} : {}),
  });
  if (!response.ok) throw Error("inventory unavailable");
  const page = await response.json();
  if (!Number.isSafeInteger(page.rev) || page.rev < 0 || typeof page.more !== "boolean" ||
      !Array.isArray(page.rows) || page.rows.length > n || (!page.rows.length && page.more)) {
    throw Error("bad page");
  }
  for (const row of page.rows) {
    if (row.c !== "inventory" || !row.k || !row.d || row.d.hidden ||
        !Array.isArray(row.d.reservedList)) throw Error("bad row");
  }
  return page;
}

function num(v) {
  const n = Number(v ?? 0);
  if (!Number.isFinite(n)) throw Error("bad number");
  return n;
}

function project(d) {
  const stock = num(d.stock);
  const list = d.reservedList;
  const qty = (r) => num(r?.qty ?? r?.quantity);
  const reserved = d.reserved != null ? num(d.reserved) : Math.round(list.reduce((s, r) => s + qty(r), 0) * 10000) / 10000;
  if (stock <= 0 && reserved <= 0) return null;
  const code = String(d.code ?? "").trim();
  if (!code) throw Error("missing code");
  return {
    code,
    spec: String(d.spec ?? ""),
    color: String(d.color ?? ""),
    warehouse: String(d.warehouse ?? ""),
    stock,
    reserved,
    reserveDetail: "",
    piecesPerBox: num(d.piecesPerBox),
    boxWeight: num(d.boxWeight),
    packaging: String(d.packaging ?? ""),
  };
}

export async function onRequestGet({ request }) {
  try {
    const rev = new URL(request.url).searchParams.get("rev");
    if (rev !== null && /^(0|[1-9][0-9]{0,15})$/.test(rev)) {
      const r = await fetch(upstream + "/version", {
        method: "POST", redirect: "error",
        headers: { "Content-Type": "application/json" }, body: "{}",
        ...(typeof AbortSignal !== "undefined" && typeof AbortSignal.timeout === "function" ? {signal: AbortSignal.timeout(5000)} : {}),
      });
      if (!r.ok) throw Error("no version");
      const current = await r.json();
      if (current.phase !== "live") throw Error("not live");
      if (String(current.rev) === rev) return reply({ rev: current.rev, unchanged: true });
    }
    let after, version;
    const items = [];
    for (let i = 0; i < 30; i++) {
      const page = await readPage(750, after);
      if (version !== undefined && version !== page.rev) throw Error("stock changed during read");
      version = page.rev;
      for (const { d } of page.rows) {
        const item = project(d);
        if (item) items.push(item);
      }
      if (!page.more) {
        if (!items.length) throw Error("empty");
        items.sort((a, b) => a.code.localeCompare(b.code, "zh-CN"));
        const now = new Date().toISOString();
        return reply({ rev: version, version: now, updatedAt: now, count: items.length, items });
      }
      const k = page.rows[page.rows.length - 1].k;
      if (k === after?.k) throw Error("bad cursor");
      after = { k };
    }
    throw Error("too many pages");
  } catch {
    return reply({ error: "库存暂时无法核实，请重试" }, 503);
  }
}
