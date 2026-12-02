/** 开局流程路径：按文明构造 /builds 查询。 */
export function buildsPath(civ?: string): string {
  const trimmed = civ?.trim();
  const params = new URLSearchParams();
  if (trimmed) params.set('civ', trimmed);
  return '/builds' + (params.size ? `?${params}` : '');
}
