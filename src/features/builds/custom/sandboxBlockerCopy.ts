/** 排查诊断行展示层本地化：把资源英文键与秒缩写译为中文，保留原因、建议与原数值精度。 */
const RES_KEY_ZH: Readonly<Record<string, string>> = {
  food: '食物',
  wood: '木材',
  gold: '黄金',
  stone: '石料',
};

export function localizeBlockerText(text: string): string {
  return text
    .replace(/(\d+(?:\.\d+)?)s(?![a-zA-Z])/gu, '$1 秒')
    .replace(/(?<![a-zA-Z])(food|wood|gold|stone)(?![a-zA-Z])/giu, (key) => RES_KEY_ZH[key.toLowerCase()] ?? key)
    .replace(/(\d+(?:\.\d+)?\s*秒)\s*处缺\s*(食物|木材|黄金|石料)/gu, '$1时$2差')
    .replace(/（等待\s*(\d+(?:\.\d+)?\s*秒)）/gu, '（等 $1）');
}
