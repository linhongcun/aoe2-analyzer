/** 零依赖搜索文本归一化与拼音前缀匹配（切断叶模块对 search-py.json 的静态依赖，issue 2624）。 */

/** 归一化：不分大小写、忽略所有空白（「Fast Castle」=「fastcastle」） */
export const norm = (s: string) => s.toLowerCase().replace(/\s+/g, '');

/** issue 123 拼音只认前缀，ü 写 v 和写 u 都算 */
export const pyMatch = (it: { py?: string; pyi?: string }, q: string) => {
  if (!/^[a-z]+$/.test(q)) return false;
  const u = q.replace(/v/g, 'u');
  return [it.py, it.pyi].some((p) => !!p && p.replace(/v/g, 'u').startsWith(u));
};
