export const CIVS_MENU_GLOBE_ENTRY = 'civsMenuGlobeEntry';

/** 只把主导航带来的一次性文明菜单标记识别为新全球浏览；浏览器前进/后退与页内无 state 的 replace 不触发。 */
export function readCivsMenuGlobeFreshKey(state: unknown, key: string, navigationType: string): string | undefined {
  if (navigationType !== 'PUSH' && navigationType !== 'REPLACE') return undefined;
  if (!state || typeof state !== 'object') return undefined;
  return (state as Record<string, unknown>)[CIVS_MENU_GLOBE_ENTRY] === true ? key : undefined;
}
