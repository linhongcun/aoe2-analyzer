/**
 * 分层 JSON 序列化辅助（与 scripts/py_build_common.py 的 dumps_hybrid_json / format_json 字节级对齐）。
 * - 第一层（纯单行紧凑）：机器派生与快照夹具，最小字节体积。
 * - 第二层（混合紧凑）：保留 indent=2 对象层级行级 diff，仅折叠短纯标量数组与扁平标量叶子对象。
 */

const isScalar = (value) =>
  value === null || typeof value === 'boolean' || typeof value === 'number' || typeof value === 'string';

export function formatCompactJson(value, { trailingNewline = true } = {}) {
  return JSON.stringify(value) + (trailingNewline ? '\n' : '');
}

export function formatHybridJson(
  value,
  { sortKeys = false, maxWidth = 100, maxLeafKeys = 6, trailingNewline = true } = {},
) {
  const fmt = (node, level) => {
    if (isScalar(node)) return JSON.stringify(node);
    if (Array.isArray(node)) {
      if (node.length === 0) return '[]';
      if (node.every(isScalar)) {
        const items = node.map((item) => JSON.stringify(item));
        const single = `[${items.join(', ')}]`;
        if (single.length <= maxWidth) return single;
        const pad = ' '.repeat(level + 2);
        const lines = [];
        let cur = pad + items[0];
        for (let i = 1; i < items.length; i += 1) {
          const item = items[i];
          if (cur.length + 2 + item.length <= maxWidth) {
            cur += `, ${item}`;
          } else {
            lines.push(`${cur},`);
            cur = pad + item;
          }
        }
        lines.push(cur);
        return `[\n${lines.join('\n')}\n${' '.repeat(level)}]`;
      }
      const pad = ' '.repeat(level + 2);
      const parts = node.map((item) => `${pad}${fmt(item, level + 2)}`);
      return `[\n${parts.join(',\n')}\n${' '.repeat(level)}]`;
    }
    if (node && typeof node === 'object') {
      const entries = Object.entries(node).filter(([, val]) => val !== undefined);
      if (entries.length === 0) return '{}';
      if (sortKeys) entries.sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
      if (level > 0 && entries.length <= maxLeafKeys && entries.every(([, val]) => isScalar(val))) {
        const single = `{${entries.map(([k, val]) => `${JSON.stringify(k)}: ${JSON.stringify(val)}`).join(', ')}}`;
        if (single.length <= maxWidth) return single;
      }
      const pad = ' '.repeat(level + 2);
      const parts = entries.map(([k, val]) => `${pad}${JSON.stringify(k)}: ${fmt(val, level + 2)}`);
      return `{\n${parts.join(',\n')}\n${' '.repeat(level)}}`;
    }
    return JSON.stringify(node);
  };
  return fmt(value, 0) + (trailingNewline ? '\n' : '');
}
