/** 单位 PK 的 URL 状态：?a=<单位id>.<文明>.<时代>.<科技>&b=...&m=1|n|r&na=&nb=&bud=（兼容历史 5 段旧链 .<团队> 并静默忽略，issue 1773）
 *  科技字段：'f' = 满科技，'c' = 当前时代满科技，'' = 无科技，否则为以 '-' 分隔的科技 id */
export type TechSpec = 'f' | 'c' | number[];
export interface SideSpec {
  uid: number;
  civ: string;
  age: number;
  /** URL 里是否写了时代；未写时等资源按单位最早可用时代取价（issue 24） */
  ageSet?: boolean;
  techs: TechSpec;
}
/** 'w' = 等资源里的「加权性价比」（issue 2017，预算参数 bud）；'t' = 等资源里的「等采集时间」（issue 88，预算参数 vil / min，默认 10/10 不写进 URL） */
export type Mode = '1' | 'n' | 'r' | 'w' | 't';

const list = (s: string) =>
  s
    .split('-')
    .filter(Boolean)
    .map(Number)
    .filter((x) => Number.isFinite(x));

export function parseSide(s: string | null, def: SideSpec): SideSpec {
  if (!s) return def;
  const [u, civ, age, t] = s.split('.');
  const uid = Number(u);
  if (!Number.isFinite(uid) || !uid) return def;
  return {
    uid,
    civ: civ ?? '',
    age: Math.min(4, Math.max(1, Number(age) || 4)),
    ageSet: !!Number(age),
    techs: t === 'f' || t === 'c' ? t : list(t ?? ''),
  };
}
export const fmtSide = (s: SideSpec) => [s.uid, s.civ, s.ageSet === false ? '' : s.age, Array.isArray(s.techs) ? s.techs.join('-') : s.techs].join('.');

/** 比较链接须完整且可验证；兼容新 4 段与合法历史 5 段旧链（静默忽略第 5 段），非法格式/超界整数或非 4/5 段一律拒绝。 */
export function parseUpgradeSide(raw: string | null, allowPreset = true): SideSpec | null {
  if (raw === null) return null;
  const parts = raw.split('.');
  if (parts.length !== 4 && parts.length !== 5) return null;
  const [uid, civ, age, techs, legacyTeam] = parts as [string, string, string, string, string | undefined];
  const ids = /^(?:[1-9]\d*(?:-[1-9]\d*)*)?$/;
  const legacyTeams = /^(?:\d+(?:-\d+)*)?$/;
  if (!/^[1-9]\d*$/.test(uid) || !/^[A-Za-z]+$/.test(civ) || !/^[1-4]$/.test(age)) return null;
  if (legacyTeam !== undefined && !legacyTeams.test(legacyTeam)) return null;
  if (!ids.test(techs) && !(allowPreset && (techs === 'f' || techs === 'c'))) return null;
  // 此处不复用旧 list 的有限数过滤：溢出 ID 必须拒绝，不能被丢弃成空方案。
  const strictIds = (value: string) => (value === '' ? [] : value.split('-').map(Number));
  if (legacyTeam !== undefined && !strictIds(legacyTeam).every(Number.isSafeInteger)) return null;
  const parsedTechs = techs === 'f' || techs === 'c' ? techs : strictIds(techs);
  const result: SideSpec = { uid: +uid, civ, age: +age, ageSet: true, techs: parsedTechs };
  return Number.isSafeInteger(result.uid) && (Array.isArray(result.techs) ? result.techs.every(Number.isSafeInteger) : true) ? result : null;
}
