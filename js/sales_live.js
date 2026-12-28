// sales.html 实时数据层（纯逻辑，可单测；DOM 渲染留在 sales.html）
// 数据源：主界面 public_inventory.js 的实时 rev 机制（/api/inventory），
// 不再读 /api/sales 旧快照。字段映射与旧 sales_publish.project() 完全一致，
// 业务员看到的字段/口径不变：stock<=0 且无留货的行不显示、留货明细
// 「客户(数量)」以「、」连接、留货合计保留 4 位小数。
// 红线：取数失败/版本倒退/数据不完整 -> 清空旧数据，绝不显示过期库存。

function num(v) {
  const n = Number(v ?? 0);
  if (!Number.isFinite(n)) throw Error("库存字段异常");
  return n;
}

export function projectSalesItems(rows) {
  if (!Array.isArray(rows)) throw Error("库存读取不完整");
  const items = [];
  for (const i of rows) {
    const stock = num(i?.stock);
    const list = i?.reservedList ?? [];
    if (!Array.isArray(list)) throw Error("留货格式异常");
    const qty = (r) => num(r?.qty ?? r?.quantity);
    const reserved = Number.isFinite(Number(i?.reserved)) ? Number(i.reserved) : Math.round(list.reduce((s, r) => s + qty(r), 0) * 10000) / 10000;
    if (stock <= 0 && reserved <= 0) continue;
    const code = String(i?.code ?? "").trim();
    if (!code) throw Error("有库存记录缺少编号");
    items.push({
      code,
      spec: String(i?.spec ?? ""),
      color: String(i?.color ?? ""),
      warehouse: String(i?.warehouse ?? ""),
      stock,
      reserved,
      reserveDetail: list
        .filter((r) => qty(r) > 0)
        .map((r) => (r.customer || "未填客户") + "(" + qty(r) + ")")
        .join("、"),
      piecesPerBox: num(i?.piecesPerBox),
      boxWeight: num(i?.boxWeight),
      packaging: String(i?.packaging ?? ""),
    });
  }
  if (!items.length) throw Error("库存为空，无法核实");
  return items.sort((a, b) => a.code.localeCompare(b.code, "zh-CN"));
}

// readState(force) -> Promise<{rev, items}>，即 public_inventory 新增的
// readInventoryState（见 public_inventory.patch.md）；clearCache 即其
// clearInventoryCache。注入式依赖便于本地模拟测试。
export function createSalesStore({ readState, clearCache }) {
  const state = {
    items: [],
    rev: null, // 已核实并正在显示的版本
    checkedAt: 0, // 上次成功核对时间（ms）
    loading: false,
    error: false,
  };
  let generation = 0; // 防并发刷新时旧响应覆盖新响应

  async function refresh(force = false) {
    if (state.loading) return state;
    state.loading = true;
    const gen = ++generation;
    try {
      const data = await readState(force);
      if (gen !== generation) return state;
      if (!data || !Number.isSafeInteger(data.rev) || data.rev < 0 || !Array.isArray(data.items)) {
        throw Error("库存版本异常");
      }
      if (state.rev !== null && data.rev < state.rev) throw Error("库存版本倒退");
      const items = projectSalesItems(data.items); // 映射失败同样整页清空
      state.items = items;
      state.rev = data.rev;
      state.checkedAt = Date.now();
      state.error = false;
    } catch {
      if (gen !== generation) return state;
      // 错误不显示旧值：清空显示数据 + 清 sessionStorage 缓存，
      // 下次刷新强制全量重读，不拿缓存冒充实时。
      state.items = [];
      state.checkedAt = 0;
      state.error = true;
      try { clearCache(); } catch { /* 缓存清理失败不掩盖主错误 */ }
    } finally {
      if (gen === generation) state.loading = false;
    }
    return state;
  }

  return { state, refresh };
}
