import { civByEn } from '../../data';
import { DEFAULT_PRODUCTION, PRODUCTION_LIMIT } from '../../domain/productionCatalog';
import { parseSaxonControlledParam } from '../../domain/frontlineRoute';
import { productionMode } from '../../domain/productionMode';
import { TRAIN_TOTAL_DEFAULT_AGE, emptyTrainTotal, type TrainTotalConfig, type TrainTotalRow } from '../../domain/trainTotal';
import { asSearchParams, parsePosInt } from '../../shared/utils/queryCodec';

export { encodeTrainTotal } from '../../domain/trainTotal';

const KNOWN = new Set(['mode', 'civ', 'age', 'techs', 'units', 'stc', 'v']);
const LEGACY = ['rows', 'walk', 'farm', 'building'];
const VALID_AGES = new Set(['1', '2', '3', '4']);

export function trainTotalHrefFrom(search: string): string {
  const kind = productionMode(search).kind;
  if (kind === 'compare' || kind === 'error') return '/production?mode=train-total';
  const params = new URLSearchParams(search), civ = params.get('civ'), age = params.get('age'), stc = params.get('stc');
  const next = new URLSearchParams({
    mode: 'train-total',
    civ: civ && civByEn(civ) ? civ : DEFAULT_PRODUCTION.civ,
    age: age != null && VALID_AGES.has(age) ? age : String(TRAIN_TOTAL_DEFAULT_AGE),
  });
  if ((civ === 'Saxons' || !civ) && stc && /^[1-4]$/.test(stc)) next.set('stc', stc);
  return '/production?' + next.toString();
}

export function legacyHrefFromTotal(search: string): string {
  const params = new URLSearchParams(search), query = new URLSearchParams();
  const civ = params.get('civ'), age = params.get('age'), stc = params.get('stc');
  if (civ && civByEn(civ)) query.set('civ', civ);
  if (age != null && VALID_AGES.has(age)) query.set('age', age);
  if (civ === 'Saxons' && stc && /^[1-4]$/.test(stc)) query.set('stc', stc);
  const text = query.toString();
  return text ? '/production?' + text : '/production';
}

export function decodeTrainTotal(search: string): { config: TrainTotalConfig; warnings: string[] } {
  const params = asSearchParams(search), warnings: string[] = [], config = emptyTrainTotal();
  const civ = params.get('civ');
  if (civ) config.civ = civ;
  if (params.has('age')) {
    const raw = params.get('age') ?? '';
    if (VALID_AGES.has(raw)) config.age = Number(raw);
    else { config.age = null; config.ageRaw = raw; }
  }
  const rawTechs = params.get('techs');
  if (rawTechs) {
    const ids: number[] = [];
    for (const part of rawTechs.split(',')) {
      const id = parsePosInt(part);
      if (id === null) warnings.push(`科技参数「${part}」无法识别，已忽略。`);
      else if (!ids.includes(id)) ids.push(id);
    }
    config.techs = ids;
  }
  const rawUnits = params.get('units');
  if (rawUnits) {
    const rows: TrainTotalRow[] = [];
    let overflow = false;
    for (const token of rawUnits.split(',')) {
      if (!token) continue;
      const colon = token.indexOf(':'), idPart = colon < 0 ? '' : token.slice(0, colon);
      if (colon < 0 || (idPart !== '0' && parsePosInt(idPart) === null)) { warnings.push(`单位参数「${token}」无法识别，已忽略。`); continue; }
      if (rows.length >= PRODUCTION_LIMIT) { overflow = true; continue; }
      rows.push({ unit: Number(idPart), qty: token.slice(colon + 1) });
    }
    if (overflow) warnings.push('训练行超过 12 条，多出来的已忽略。');
    config.rows = rows;
  }
  if (params.has('stc')) {
    const stcValues = params.getAll('stc');
    if (stcValues.length > 1) warnings.push('链接中的已控数量参数重复，已忽略。');
    else {
      const parsed = parseSaxonControlledParam(stcValues[0]!);
      if (parsed.error) warnings.push(parsed.error);
      else if (config.civ !== 'Saxons' && parsed.value > 0) warnings.push('已控数量仅适用于撒克逊人，已忽略。');
      else if (parsed.value > 0) config.saxonTcCastles = parsed.value;
    }
  }
  const leftover = [...params.keys()].filter((k) => !KNOWN.has(k));
  const legacy = leftover.filter((k) => LEGACY.includes(k)), other = leftover.filter((k) => !LEGACY.includes(k));
  if (legacy.length) warnings.push(`地址里误带了 ${legacy.map((k) => `${k}=${params.get(k) ?? ''}`).join('、')}。这些键不属于训练总价，已忽略，没有当成训练数量。`);
  if (other.length) warnings.push(`地址里还有未使用的参数 ${other.join('、')}，已忽略。`);
  return { config, warnings: [...new Set(warnings)] };
}
