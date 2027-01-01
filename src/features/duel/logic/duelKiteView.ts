import { civByEn } from '../../../data';
import { contactFight, contactFighterError, type ArmyRow, type ContactSummary } from '../../../domain/contactFight';
import { isKiteEligible, type KiteSummary } from '../../../domain/contactKite';
import { DUEL_NUMERIC_BOUNDS, type DuelEnvState, type DuelKite } from '../../../domain/duelParams';
import { unitRelicBonus } from '../../../domain/effects';
import type { Mode, SideSpec } from '../../../domain/duelState';
import { encodeMixedDuel, mixedDataVersion, type MixedSideInput } from '../../../domain/mixedDuelParams';
import { MIXED_RULE } from '../../../domain/mixedFight';
import type { SimContext } from '../../../domain/simulator';
import type { Unit } from '../../../domain/types';
import { DATA_SOURCES } from '../../../shared/utils/dataInfo';
import { isUnavail, resolve, type Resolved, type SideState } from './duelSide';
import { clampHeroCountForMixed } from './duelHeroPolicy';
import { singleDuelHasModeledSplash } from './friendlyFireView';
import type { MixedSideView } from './mixedDuel';

const PRESET_ZH = { f: '满科技', c: '当前时代满科技' } as const;

export const techFieldInvalid = (raw: string | null) => {
  if (raw === null) return false;
  const field = raw.split('.')[3] ?? '';
  if (field === '' || field === 'f' || field === 'c') return false;
  return !/^[1-9]\d*(?:-[1-9]\d*)*$/.test(field);
};

export const rawUid = (raw: string | null) => {
  if (raw === null) return null;
  const uid = Number(raw.split('.')[0]);
  return Number.isSafeInteger(uid) && uid > 0 ? uid : null;
};

const clampMixedQty = (unit: Pick<Unit, 'trainLimit'>, value: number) => String(clampHeroCountForMixed(unit, Math.max(1, Math.floor(value) || 10)));
const budgetMixedQty = (unit: Pick<Unit, 'trainLimit'>, value: number | null) =>
  value !== null && Number.isFinite(value) && Math.floor(value) >= 1 ? String(clampHeroCountForMixed(unit, Math.floor(value))) : '';

export function buildEnterMixedParams(
  a: Resolved,
  b: Resolved,
  mode: Mode,
  counts: { na: number; nb: number; cntA: number | null; cntB: number | null },
  kite: DuelKite,
  seed?: number,
  friendlyFireOff?: boolean,
  env?: DuelEnvState,
): URLSearchParams {
  const side = (s: Resolved, qty: string, kOn: boolean): MixedSideInput => ({
    civ: s.civ,
    age: String(s.age),
    techs: [...s.sel].map(String),
    rows: [{ uid: String(s.u.id), qty }],
    ...(kOn ? { kite: true } : {}),
    ...(s.relics > 0 ? { relics: String(s.relics) } : {}),
  });
  const eq = mode === 'r' || mode === 'w' || mode === 't';
  const keepFfOff = Boolean(friendlyFireOff && mode !== '1' && singleDuelHasModeledSplash(a, b));
  const elevation = env && (env.elevation === 'a' || env.elevation === 'b') ? env.elevation : undefined;
  const terrain = env && mode !== '1' && env.terrain === 'chokepoint' ? 'chokepoint' : undefined;
  const staggered =
    env && mode !== '1' && (env.staggered === 'a' || env.staggered === 'b' || env.staggered === 'ab') ? env.staggered : undefined;
  return encodeMixedDuel({
    rule: MIXED_RULE,
    data: mixedDataVersion(DATA_SOURCES),
    a: side(a, eq ? budgetMixedQty(a.owner, counts.cntA) : clampMixedQty(a.owner, counts.na), kite.a),
    b: side(b, eq ? budgetMixedQty(b.owner, counts.cntB) : clampMixedQty(b.owner, counts.nb), kite.b),
    ...(seed !== undefined ? { seed } : {}),
    ...(keepFfOff ? { friendlyFire: false as const } : {}),
    ...(elevation ? { elevation } : {}),
    ...(terrain ? { terrain } : {}),
    ...(staggered ? { staggered } : {}),
  });
}

const DEFAULT_MIXED_A: SideSpec = { uid: 569, civ: 'Franks', age: 4, techs: 'f' };
const DEFAULT_MIXED_B: SideSpec = { uid: 359, civ: 'Japanese', age: 4, techs: 'f' };

/** issue 1682：与默认 #/duel 点击「混编」Tab 完全同源地动态派生默认双方与帝王满科技混编参数。 */
export function buildDefaultMixedDuelParams(ctx: SimContext, byId: Record<number, Unit>): URLSearchParams | null {
  const a = resolve(ctx, byId, DEFAULT_MIXED_A, DEFAULT_MIXED_A.uid);
  const b = resolve(ctx, byId, DEFAULT_MIXED_B, DEFAULT_MIXED_B.uid);
  if (isUnavail(a) || isUnavail(b)) return null;
  return buildEnterMixedParams(a, b, '1', { na: DUEL_NUMERIC_BOUNDS.na.def, nb: DUEL_NUMERIC_BOUNDS.nb.def, cntA: 1, cntB: 1 }, { a: false, b: false });
}

export const formatBreakEvenSide = (s: Resolved, kite = false) => {
  const rb = s.relics > 0 ? unitRelicBonus(s.civ, s.u) : null;
  const relicNote = rb && s.age >= rb.minAge ? ` · 驻守 ${s.relics} 件圣物` : '';
  return (
    `${civByEn(s.civ)?.zh ?? s.civ} ${s.u.zh}` +
    (Array.isArray(s.spec.techs) ? (s.spec.techs.length ? ` · 自选科技 ${s.sel.size} 项` : ' · 无科技') : ` · ${PRESET_ZH[s.spec.techs]}`) +
    relicNote +
    (kite ? ' · 边走边射' : '')
  );
};

/** Round 4 P2-1 空安全：仅在 A/B 均非空时计算单兵与 1v1 远程开关资格（不附带 !hasUpgrade）。 */
export function resolveDuelKiteEligibility(mode: Mode, a: SideState | null, b: SideState | null): DuelKite | undefined {
  if (!a || !b) return undefined;
  const oneContactOk = mode !== '1' || (!isUnavail(a) && !isUnavail(b) && contactFighterError(a.F) === null && contactFighterError(b.F) === null);
  return {
    a: oneContactOk && !isUnavail(a) && isKiteEligible(a.F),
    b: oneContactOk && !isUnavail(b) && isKiteEligible(b.F),
  };
}

/** 混编侧是否存在至少一行符合拉扯准入的有效远程单位。 */
export function mixedSideCanKite(view: MixedSideView): boolean {
  return view.rows.some((row) => Boolean(row.resolved && isKiteEligible(row.resolved.F)));
}

function isValidMixedFieldRow(view: MixedSideView, index: number): boolean {
  const row = view.rows[index];
  if (!row?.resolved) return false;
  const unitSuffix = `-unit-${index}`;
  const qtySuffix = `-qty-${index}`;
  return !view.errors.some((e) => e.field.endsWith(unitSuffix) || e.field.endsWith(qtySuffix));
}

/** 混编侧全侧有效野战行中是否同时存在可拉扯远程与野战近战（不限表单行序先后）。 */
export function mixedSideHasMeleeFront(view: MixedSideView): boolean {
  let hasKiteRanged = false;
  let hasMelee = false;
  for (let i = 0; i < view.rows.length; i++) {
    if (!isValidMixedFieldRow(view, i)) continue;
    const fighter = view.rows[i]!.resolved!.F;
    if (isKiteEligible(fighter)) hasKiteRanged = true;
    else if (!fighter.ranged) hasMelee = true;
  }
  return hasKiteRanged && hasMelee;
}

/** 是否任一方启用了拉扯模式。 */
export function hasAnyKiteEnabled(kite: KiteSummary | undefined): boolean {
  return Boolean(kite && (kite.a.enabled || kite.b.enabled));
}

/** UI 展示层单次计算相对站桩的先手多出齐射轮次（仅活跃拉扯且存在先手齐射时执行，< 1ms）。 */
export function standingOpeningDelta(aRows: readonly ArmyRow[], bRows: readonly ArmyRow[], contact: ContactSummary): number {
  const kite = contact.kite;
  const opening = contact.firstStrike;
  if (!kite || !opening || opening.volleys <= 0) return 0;
  if (!kite.a.triggered && !kite.b.triggered) return 0;
  const baseline = contactFight(aRows, bRows, { recordReplay: false });
  if (baseline.status === 'error') return 0;
  const baseVolleys = baseline.contact.firstStrike?.side === opening.side ? baseline.contact.firstStrike.volleys : 0;
  return Math.max(0, opening.volleys - baseVolleys);
}
