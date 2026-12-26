/** issue 2613：攻城拆建筑 URL 严格解析状态机、规范化、编解码与地址同步判定（无 core.ts 静态边）。 */
import { DAT } from './datEffects';
import { minSiegeAttackerAge } from './siegeCatalog';
import { buildTechById, firstEffectiveSiegeTechAge, normalizeSiegeTechs, siegeArmorTechs, siegeAttackerTechs } from './siegeTechs';
import {
  defaultSiegeTargetAge,
  parseSiegeBudgetInput,
  parseSiegeCountInput,
  SIEGE_BUDGET_MAX,
  SIEGE_BUDGET_MIN,
  SIEGE_DEFAULT_BUDGET,
  SIEGE_DEFAULT_BUILDING_ID,
  SIEGE_DEFAULT_N,
  SIEGE_DEFAULT_UNIT_ID,
  SIEGE_MAX_COUNT,
  SIEGE_UNIT_DEFAULT_AGE,
  type DecodedSiegeConfig,
  type SiegeAgeAdjustment,
  type SiegeCanonical,
  type SiegeCatalog,
  type SiegeConfig,
  type SiegeDecodeWithTrim,
  type SiegeTargetAge,
  type SiegeUnitParamIssue,
} from './siegeTypes';

interface RawSiegeInputs {
  unit: number;
  unitIssue: SiegeUnitParamIssue;
  n: number;
  invalidCountRaw: string | null;
  bldg: number;
  civ: string;
  dciv: string;
  rawArmor: readonly number[];
  rawTechs: readonly number[];
  bage: number | null;
  aage: number | null;
  budget: number | null;
}

function normalizeSiegeInputs(raw: RawSiegeInputs, catalog: SiegeCatalog, options: { explicitAage: boolean }): SiegeDecodeWithTrim {
  const target = catalog.buildings.find((b) => b.id === raw.bldg) ?? catalog.buildings.find((b) => b.id === SIEGE_DEFAULT_BUILDING_ID)!;
  const civ = DAT.civs[raw.civ]?.dat ? raw.civ : '';
  const dciv = DAT.civs[raw.dciv]?.dat ? raw.dciv : '';
  const knownUnit = catalog.units.find((u) => u.id === raw.unit);
  const resolvedUnit = raw.unitIssue === 'ok' && knownUnit ? knownUnit : catalog.units.find((u) => u.id === SIEGE_DEFAULT_UNIT_ID);
  const resolvedUnitId = resolvedUnit ? resolvedUnit.id : SIEGE_DEFAULT_UNIT_ID;
  const minAage: SiegeTargetAge = resolvedUnit ? minSiegeAttackerAge(resolvedUnit, civ) : 3;
  const defaultBage: SiegeTargetAge = resolvedUnit ? defaultSiegeTargetAge(resolvedUnit) : 3;
  const bage: SiegeTargetAge = raw.bage !== null && Number.isInteger(raw.bage) && raw.bage >= 1 && raw.bage <= 4 ? (raw.bage as SiegeTargetAge) : defaultBage;
  const budget =
    raw.budget !== null && Number.isSafeInteger(raw.budget) && raw.budget >= SIEGE_BUDGET_MIN && raw.budget <= SIEGE_BUDGET_MAX
      ? raw.budget
      : SIEGE_DEFAULT_BUDGET;

  const techCtx = catalog.techs ? { techs: catalog.techs, trees: catalog.trees } : undefined;
  const techById = catalog.techs ? buildTechById(catalog.techs) : null;
  let aage: SiegeTargetAge;
  let aageAdjusted: SiegeAgeAdjustment | null = null;
  if (options.explicitAage) {
    if (raw.aage !== null && Number.isInteger(raw.aage) && raw.aage >= 1 && raw.aage <= 4) {
      if (raw.aage < minAage) {
        aage = minAage;
        aageAdjusted = { from: raw.aage as SiegeTargetAge, to: minAage };
      } else {
        aage = raw.aage as SiegeTargetAge;
      }
    } else {
      aage = minAage;
    }
  } else if (resolvedUnit && techCtx && techById) {
    const validAnyAge = normalizeSiegeTechs(raw.rawTechs, siegeAttackerTechs(resolvedUnit, civ, techCtx), techById);
    const inferred = validAnyAge.reduce<number>(
      (maxAge, id) => Math.max(maxAge, firstEffectiveSiegeTechAge(resolvedUnit, civ, id, techCtx) ?? minAage),
      minAage,
    );
    aage = Math.max(minAage, Math.min(4, inferred)) as SiegeTargetAge;
  } else {
    aage = minAage;
  }

  let techs: number[] = [];
  if (resolvedUnit && techCtx && techById) {
    techs = normalizeSiegeTechs(raw.rawTechs, siegeAttackerTechs(resolvedUnit, civ, techCtx, aage), techById);
  }
  const keptTechs = new Set(techs);
  const trimmedTechs = [...new Set(raw.rawTechs.filter((id) => !keptTechs.has(id)))].sort((a, b) => a - b);

  const allowedArmor = siegeArmorTechs(target, dciv, techCtx).map((t) => t.id);
  const armor = [...new Set(raw.rawArmor.filter((id) => allowedArmor.includes(id)))].sort((a, b) => a - b);
  const keptArmor = new Set(armor);
  const trimmedArmor = [...new Set(raw.rawArmor.filter((id) => !keptArmor.has(id)))].sort((a, b) => a - b);

  const resolvedN = Number.isInteger(raw.n) && raw.n > 0 ? Math.min(SIEGE_MAX_COUNT, raw.n) : SIEGE_DEFAULT_N;
  return {
    config: { unit: resolvedUnitId, n: resolvedN, bldg: target.id, civ, dciv, armor, techs, aage, bage, budget },
    trimmedTechs,
    trimmedArmor,
    unitIssue: raw.unitIssue,
    aageAdjusted,
    invalidCountRaw: raw.invalidCountRaw,
  };
}

/** 内存规范化：保留调用方显式指定的 aage，彻底避免 aage=4 切回 aage=3 时经 URL 反推回弹。 */
export function normalizeSiegeConfig(config: SiegeConfig, catalog: SiegeCatalog): SiegeDecodeWithTrim {
  const exists = catalog.units.some((u) => u.id === config.unit);
  return normalizeSiegeInputs(
    {
      unit: exists ? config.unit : SIEGE_DEFAULT_UNIT_ID,
      unitIssue: exists ? 'ok' : 'unknown-id',
      n: config.n,
      invalidCountRaw: null,
      bldg: config.bldg,
      civ: config.civ,
      dciv: config.dciv ?? '',
      rawArmor: config.armor,
      rawTechs: config.techs,
      bage: config.bage,
      aage: config.aage ?? null,
      budget: config.budget ?? SIEGE_DEFAULT_BUDGET,
    },
    catalog,
    { explicitAage: config.aage !== undefined },
  );
}

const parseIdList = (raw: string | null) =>
  (raw ?? '')
    .split(',')
    .map((part) => part.trim())
    .filter((part) => /^\d+$/.test(part))
    .map(Number);

export function decodeSiegeWithTrim(search: string, catalog: SiegeCatalog): SiegeDecodeWithTrim {
  const params = new URLSearchParams(search);
  const rawUnit = params.get('unit');
  let unit = SIEGE_DEFAULT_UNIT_ID;
  let unitIssue: SiegeUnitParamIssue = 'omitted';
  if (rawUnit !== null) {
    if (!/^[1-9]\d*$/.test(rawUnit) || !Number.isSafeInteger(Number(rawUnit))) {
      unitIssue = 'invalid-format';
    } else {
      const parsedUnit = Number(rawUnit);
      if (catalog.units.some((u) => u.id === parsedUnit)) {
        unit = parsedUnit;
        unitIssue = 'ok';
      } else {
        unitIssue = 'unknown-id';
      }
    }
  }

  // issue 2613：原始 n 串严禁先 trim()，仅走一次严格正整数 1..40 解析。
  const hasN = params.has('n');
  const rawN = params.get('n') ?? '';
  const parsedN = hasN ? parseSiegeCountInput(rawN) : null;
  const invalidCountRaw = hasN && parsedN === null ? rawN : null;
  const n = parsedN !== null ? parsedN : /^\d+$/.test(rawN) && Number(rawN) > 0 ? Math.min(SIEGE_MAX_COUNT, Number(rawN)) : SIEGE_DEFAULT_N;

  const bageRaw = params.get('bage') ?? '';
  const aageRaw = params.get('aage') ?? '';
  return normalizeSiegeInputs(
    {
      unit,
      unitIssue,
      n,
      invalidCountRaw,
      bldg: Number(params.get('bldg')),
      civ: params.get('civ') ?? '',
      dciv: params.get('dciv') ?? '',
      rawArmor: parseIdList(params.get('armor')),
      rawTechs: parseIdList(params.get('techs')),
      bage: /^[1-4]$/.test(bageRaw) ? Number(bageRaw) : null,
      aage: /^[1-4]$/.test(aageRaw) ? Number(aageRaw) : null,
      budget: parseSiegeBudgetInput(params.get('budget') ?? ''),
    },
    catalog,
    { explicitAage: params.has('aage') },
  );
}

export function decodeSiege(search: string, catalog: SiegeCatalog): DecodedSiegeConfig {
  return decodeSiegeWithTrim(search, catalog).config;
}

export function encodeSiege(config: SiegeConfig, defaultBage?: SiegeTargetAge, defaultAage?: SiegeTargetAge): string {
  const params = new URLSearchParams({ unit: String(config.unit), n: String(config.n), bldg: String(config.bldg) });
  if (config.civ) params.set('civ', config.civ);
  if (config.dciv) params.set('dciv', config.dciv);
  if (config.armor.length) params.set('armor', [...new Set(config.armor)].sort((a, b) => a - b).join(','));
  if (config.techs.length) params.set('techs', [...new Set(config.techs)].sort((a, b) => a - b).join(','));
  // 未传 defaultAage 时保留显式 aage（如地图破墙深链），避免静态默认表误省略提前解锁时代。
  if (config.aage !== undefined && (defaultAage === undefined || config.aage !== defaultAage)) {
    params.set('aage', String(config.aage));
  }
  const baseBage = defaultBage ?? SIEGE_UNIT_DEFAULT_AGE[config.unit];
  if (baseBage === undefined || config.bage !== baseBage) params.set('bage', String(config.bage));
  if (config.budget !== undefined && config.budget !== SIEGE_DEFAULT_BUDGET) params.set('budget', String(config.budget));
  return params.toString();
}

export function decideSiegeCanonical(liveHash: string, canonicalSearch: string): SiegeCanonical {
  const raw = liveHash.startsWith('#') ? liveHash.slice(1) : liveHash;
  const q = raw.indexOf('?');
  const rawPath = q >= 0 ? raw.slice(0, q) : raw;
  const rawSearch = q >= 0 ? raw.slice(q) : '';
  let decodedPath = rawPath;
  try {
    decodedPath = decodeURIComponent(rawPath);
  } catch {
    // 不完整的百分号编码保持原样，避免一次坏地址打断默认参数同步。
  }
  const path = decodedPath.replace(/\/+$/, '') || '/';
  if (path !== '/siege') return { kind: 'ignore' };
  return rawSearch === canonicalSearch ? { kind: 'keep' } : { kind: 'replace' };
}
