import { civByEn } from '../../../data';
import { formatCombatNumber, type BreakpointCard, type BreakpointOutcome } from '../../../domain/dashboardCombatBreakpoints';
import { formatBdrPercent } from '../../../domain/damageCore';

const BREAKPOINT_AGE_LABEL: Readonly<Record<number, string>> = Object.freeze({ 2: '封建', 3: '城堡', 4: '帝王' });

export const BREAKPOINT_PK_NOTE = '期望出手对应单位 PK 的「击杀所需次数」。这是模型估算，单局实际出手可能不同。';
export const BREAKPOINT_SHARED_HINT = '近战必中，全命中（击）与期望出手（次）一致。';
export const BREAKPOINT_SPLIT_HINT = '期望出手与平均伤害均计入命中率。';

type BreakpointConclusionKey = 'crossed' | 'raised' | 'unchanged' | 'divergent' | 'unverified';
type HitDirection = 'fewer' | 'more' | 'unchanged' | 'unknown';

export interface TextSegment {
  readonly text: string;
  readonly numeric?: boolean;
}

export interface BreakpointMetricDisplay {
  readonly label: string;
  readonly displayLabel: string;
  readonly beforeText: string;
  readonly afterText: string;
  readonly displayBeforeText: string;
  readonly displayAfterText: string;
  readonly beforeNumeric: boolean;
  readonly afterNumeric: boolean;
  readonly beforeInfinite: boolean;
  readonly afterInfinite: boolean;
  readonly direction: HitDirection;
  readonly deltaSegments: readonly TextSegment[] | null;
  readonly deltaText: string | null;
  readonly shortDeltaSegments: readonly TextSegment[] | null;
  readonly shortDeltaText: string | null;
  readonly deltaTone: 'accent' | 'muted';
  readonly srText: string;
}

interface BreakpointDamageDisplay {
  readonly label: string;
  readonly displayLabel: string;
  readonly beforeText: string;
  readonly afterText: string;
  readonly displayBeforeText: string;
  readonly displayAfterText: string;
  readonly beforeNumeric: boolean;
  readonly afterNumeric: boolean;
  readonly srText: string;
}

interface BreakpointAccuracyDisplay {
  readonly changed: boolean;
  readonly beforeText: string;
  readonly afterText: string;
  readonly beforeNumeric: boolean;
  readonly afterNumeric: boolean;
  readonly srText: string;
}

export interface BreakpointAltComparison {
  readonly targetLabel: string;
  readonly hpText: string;
  readonly hpNumeric: boolean;
  readonly noteSegments: readonly TextSegment[];
  readonly beforeText: string;
  readonly afterText: string;
  readonly unit: string;
}

export interface BreakpointTechDisplay {
  readonly kind: 'none' | 'same' | 'changed' | 'unknown';
  readonly beforeText: string;
  readonly afterText: string;
}

export interface BreakpointDefenderHpDisplay {
  readonly changed: boolean;
  readonly beforeText: string;
  readonly afterText: string;
  readonly beforeNumeric: boolean;
  readonly afterNumeric: boolean;
}

export interface BreakpointCardViewModel {
  readonly shared: boolean;
  readonly eraZh: string;
  readonly conclusionKey: BreakpointConclusionKey;
  readonly conclusionText: string;
  readonly displayConclusionSegments: readonly TextSegment[];
  readonly displayConclusionText: string;
  readonly pairMeta: string;
  readonly attackerLabel: string;
  readonly defenderLabel: string;
  readonly titleSegments: readonly TextSegment[];
  readonly displayTitle: string;
  readonly controlNoteSegments: readonly TextSegment[];
  readonly controlNoteText: string;
  readonly metricHintText: string;
  readonly accuracy: BreakpointAccuracyDisplay;
  readonly fullHits: BreakpointMetricDisplay;
  readonly expectedHits: BreakpointMetricDisplay;
  readonly sharedHitsLabel: string;
  readonly sharedHitsUnit: string;
  readonly sharedHitsBefore: string;
  readonly sharedHitsAfter: string;
  readonly sharedHitsDeltaSegments: readonly TextSegment[] | null;
  readonly sharedHitsDeltaText: string | null;
  readonly damagePerHit: BreakpointDamageDisplay;
  readonly expectedDamage: BreakpointDamageDisplay;
  readonly sharedDamageLabel: string;
  readonly sharedDamageRowLabel: string;
  readonly altComparison: BreakpointAltComparison | null;
  readonly defenderHpText: string;
  readonly defenderHpNumeric: boolean;
  readonly defenderHpRange: BreakpointDefenderHpDisplay;
  readonly attackerArmorText: string;
  readonly attackerArmorNumeric: boolean;
  readonly defenderArmorText: string;
  readonly defenderArmorNumeric: boolean;
  readonly attackerTech: BreakpointTechDisplay;
  readonly defenderTech: BreakpointTechDisplay;
  readonly techSideLabel: string;
  readonly techCount: number;
  readonly actionsAriaLabel: string;
}

const isFiniteKnown = (value: unknown): value is number => typeof value === 'number' && Number.isFinite(value);
const seg = (text: string, numeric = false): TextSegment => (numeric ? { text, numeric: true } : { text });
const joinSegments = (segments: readonly TextSegment[]): string => segments.map((s) => s.text).join('');
const civZh = (en: string): string => civByEn(en)?.zh ?? en;

function queryRelicCount(href: string, param: 'ra' | 'rb'): number {
  const raw = new URLSearchParams(href.split('?')[1] ?? '').get(param);
  const parsed = raw ? Number(raw) : 0;
  return Number.isFinite(parsed) && parsed > 0 ? parsed : 0;
}

function isEndpointIdenticalSureHit(outcome: BreakpointOutcome): boolean {
  if (outcome.attackIsMeleeSureHit !== true) return false;
  if (
    !isFiniteKnown(outcome.hitThreshold) || !isFiniteKnown(outcome.expectedHits) ||
    !isFiniteKnown(outcome.damagePerHit) || !isFiniteKnown(outcome.expectedDamage)
  ) return false;
  return outcome.hitThreshold === outcome.expectedHits && outcome.damagePerHit === outcome.expectedDamage;
}

export function canShareBreakpointMetrics(card: Pick<BreakpointCard, 'before' | 'after'>): boolean {
  return isEndpointIdenticalSureHit(card.before) && isEndpointIdenticalSureHit(card.after);
}

export function isBreakpointCrossed(card: Pick<BreakpointCard, 'before' | 'after'>): boolean {
  return isFiniteKnown(card.before.hitThreshold) && isFiniteKnown(card.after.hitThreshold) && card.after.hitThreshold < card.before.hitThreshold;
}

function formatHitValue(value: unknown, unit: string) {
  if (value === Number.POSITIVE_INFINITY) return { text: '无法击杀', bareText: '无法击杀', numeric: false, infinite: true };
  if (!isFiniteKnown(value)) return { text: '未知', bareText: '未知', numeric: false, infinite: false };
  const bare = formatCombatNumber(value);
  return { text: `${bare} ${unit}`, bareText: bare, numeric: true, infinite: false };
}

function formatDamageValue(value: unknown) {
  if (!isFiniteKnown(value)) return { text: '未知', bareText: '未知', numeric: false };
  const bare = formatCombatNumber(value);
  return { text: `${bare} 点`, bareText: bare, numeric: true };
}

const formatAccuracyValue = (value: unknown) =>
  isFiniteKnown(value) ? { text: `${formatCombatNumber(value)}%`, numeric: true } : { text: '未知', numeric: false };

const formatArmorValue = (ma: unknown, pa: unknown) =>
  isFiniteKnown(ma) && isFiniteKnown(pa) ? { text: `${formatCombatNumber(ma)} / ${formatCombatNumber(pa)}`, numeric: true } : { text: '未知', numeric: false };

function buildTechDisplay(beforeIds: unknown, afterIds: unknown): BreakpointTechDisplay {
  if (!Array.isArray(beforeIds) || !Array.isArray(afterIds)) return { kind: 'unknown', beforeText: '未知', afterText: '未知' };
  if (beforeIds.length === 0 && afterIds.length === 0) return { kind: 'none', beforeText: '无额外科技', afterText: '无额外科技' };
  if (beforeIds.length === afterIds.length) return { kind: 'same', beforeText: `${afterIds.length} 项`, afterText: `${afterIds.length} 项` };
  return { kind: 'changed', beforeText: `${beforeIds.length} 项`, afterText: `${afterIds.length} 项` };
}

function buildDefenderHpRange(beforeHp: unknown, afterHp: unknown): BreakpointDefenderHpDisplay {
  const bOk = isFiniteKnown(beforeHp);
  const aOk = isFiniteKnown(afterHp);
  if (bOk && aOk && beforeHp === afterHp) {
    const val = `${formatCombatNumber(afterHp)} 血`;
    return { changed: false, beforeText: val, afterText: val, beforeNumeric: true, afterNumeric: true };
  }
  if (!bOk && !aOk) return { changed: false, beforeText: '未知', afterText: '未知', beforeNumeric: false, afterNumeric: false };
  return { changed: true, beforeText: bOk ? formatCombatNumber(beforeHp) : '未知', afterText: aOk ? `${formatCombatNumber(afterHp)} 血` : '未知', beforeNumeric: bOk, afterNumeric: aOk };
}

function hitDirectionOf(before: unknown, after: unknown): HitDirection {
  if (!isFiniteKnown(before) || !isFiniteKnown(after)) return 'unknown';
  return after < before ? 'fewer' : after > before ? 'more' : 'unchanged';
}

const shortFullDirection = (dir: Exclude<HitDirection, 'unknown'>) => (dir === 'fewer' ? '全命中少打' : dir === 'more' ? '全命中多打' : '全命中次数不变');
const shortExpectedDirection = (dir: Exclude<HitDirection, 'unknown'>) => (dir === 'fewer' ? '期望少出手' : dir === 'more' ? '期望多出手' : '期望出手不变');

function buildHitDelta(args: { kind: 'full' | 'expected'; before: unknown; after: unknown; attackerUnitZh: string; unit: string; divergent: boolean }) {
  const direction = hitDirectionOf(args.before, args.after);
  if (direction === 'unknown') {
    const segments = [seg('差值未知')];
    return { direction, deltaSegments: segments, deltaText: '差值未知', shortDeltaSegments: segments, shortDeltaText: '差值未知', deltaTone: 'muted' as const, srDelta: '差值未知' };
  }
  if (direction === 'unchanged') {
    if (!args.divergent) return { direction, deltaSegments: null, deltaText: null, shortDeltaSegments: null, shortDeltaText: null, deltaTone: 'muted' as const, srDelta: '不变' };
    const text = args.kind === 'full' ? '全命中次数不变' : '期望出手次数不变';
    const segments = [seg(text)];
    return { direction, deltaSegments: segments, deltaText: text, shortDeltaSegments: segments, shortDeltaText: text, deltaTone: 'muted' as const, srDelta: '不变' };
  }
  const absText = formatCombatNumber(Math.abs((args.after as number) - (args.before as number)));
  const verb = direction === 'fewer' ? '少' : '多';
  if (args.kind === 'full') {
    const deltaSegments = [seg(`${args.attackerUnitZh}全命中${verb} `), seg(`${absText} ${args.unit}`, true)];
    const shortDeltaSegments = [seg(`${verb} `), seg(`${absText} ${args.unit}`, true)];
    return { direction, deltaSegments, deltaText: joinSegments(deltaSegments), shortDeltaSegments, shortDeltaText: joinSegments(shortDeltaSegments), deltaTone: 'accent' as const, srDelta: `${verb} ${absText} ${args.unit}` };
  }
  const deltaSegments = [seg(`${args.attackerUnitZh}期望${verb}出手 `), seg(`${absText} 次`, true)];
  const shortDeltaSegments = [seg(`${verb}出手 `), seg(`${absText} 次`, true)];
  return { direction, deltaSegments, deltaText: joinSegments(deltaSegments), shortDeltaSegments, shortDeltaText: joinSegments(shortDeltaSegments), deltaTone: 'accent' as const, srDelta: `${verb}出手 ${absText} 次` };
}

function buildCopyForCard(card: BreakpointCard): {
  titleSegments: readonly TextSegment[];
  controlNoteSegments: readonly TextSegment[];
  hitUnitOverride?: string;
  damageRowLabel: string;
  altComparison: BreakpointAltComparison | null;
} {
  const eraZh = BREAKPOINT_AGE_LABEL[card.era] ?? '';
  const bAtk = card.before.attacker, aAtk = card.after.attacker;
  const bDef = card.before.defender, aDef = card.after.defender;
  const bAtkCiv = civZh(bAtk.spec.civ), aAtkCiv = civZh(aAtk.spec.civ);
  const bDefCiv = civZh(bDef.spec.civ), aDefCiv = civZh(aDef.spec.civ);
  const addedAtk = aAtk.selectedTechs.filter((t) => !bAtk.techIds.includes(t.id))[0]?.zh ?? '';
  const addedDef = aDef.selectedTechs.filter((t) => !bDef.techIds.includes(t.id))[0]?.zh ?? '';
  const keptAtkNames = bAtk.selectedTechs.map((t) => t.zh);
  const keptDefName = bDef.selectedTechs[0]?.zh ?? '';
  const relicsAfterA = queryRelicCount(card.duel1v1Href, 'ra');
  const bdrPct = formatBdrPercent(card.after.bdr.rate);
  const damageRowLabel = '每次伤害 / 平均伤害';
  const plain = (titleSegments: readonly TextSegment[], controlNoteSegments: readonly TextSegment[]) => ({ titleSegments, controlNoteSegments, damageRowLabel, altComparison: null });

  switch (card.id) {
    case 'halberdier-plate-mail-franks-paladin':
      return plain([seg('长戟兵只补步兵钢甲')], [
        seg('每刀少 '), seg('1 点', true), seg('，仍需 '), seg('4 刀', true),
        seg('。不补步兵钢甲可省 '), seg('450 资源', true), seg('，等值 '), seg('7 名长戟兵', true), seg('，余 '), seg('30', true), seg('。'),
      ]);
    case 'halberdier-blast-furnace-franks-paladin':
      return {
        titleSegments: [seg('长戟兵只补鼓风炉')],
        controlNoteSegments: [seg('不补鼓风炉可省 '), seg('500 资源', true), seg('，等值 '), seg('8 名长戟兵', true), seg('，余 '), seg('20', true), seg('。')],
        hitUnitOverride: '戳',
        damageRowLabel: `对${aDefCiv} · ${damageRowLabel}`,
        altComparison: { targetLabel: '通用游侠（西班牙）', hpText: '180 血', hpNumeric: true, noteSegments: [seg('补鼓风炉少 '), seg('1 戳', true)], beforeText: '6', afterText: '5', unit: '戳' },
      };
    case 'hand-cannoneer-ring-armor-champion':
      return {
        titleSegments: [seg('火枪手只补射手锁甲')],
        controlNoteSegments: [seg('土耳其不补射手锁甲可省 '), seg('500 资源', true), seg('，等值 '), seg('5 名火枪手', true), seg('，余 '), seg('25', true), seg('。')],
        hitUnitOverride: '刀',
        damageRowLabel: `对${aDefCiv} · ${damageRowLabel}`,
        altComparison: { targetLabel: '改打西班牙火枪手', hpText: '40 血', hpNumeric: true, noteSegments: [seg('免金后只付 '), seg('250 食', true)], beforeText: '3', afterText: '3', unit: '刀' },
      };
    case 'knight-forge':
      return plain([seg(`${aAtk.unit.zh}只补${addedAtk}`)], [seg(`${aDefCiv}${aDef.unit.zh}保持白板，只有${aAtkCiv}${aAtk.unit.zh}的攻击提高。`)]);
    case 'knight-crossbow-no-cross':
      return plain([seg(`${aAtk.unit.zh}只补${addedAtk}`)], [seg(`目标仍是${aDefCiv}白板${aDef.unit.zh}，只有${aAtkCiv}${aAtk.unit.zh}的攻击提高。`)]);
    case 'persian-team-knight-crossbow':
      return plain([seg(`${aAtk.unit.zh}换为${aAtkCiv}，获得本方团队加成`)], [seg(`攻击方由${bAtkCiv}换为${aAtkCiv}，只比较本方对弓兵的团队加成。目标仍是${aDefCiv}白板${aDef.unit.zh}。`)]);
    case 'loom-villager-defense':
      return plain([seg(`${aDef.unit.zh}只补${addedDef}`)], [seg(`${aAtk.unit.zh}保持白板，${addedDef}同时提高${aDef.unit.zh}血量和护甲。`)]);
    case 'fletching-loom-villager':
      return plain([seg(`${aAtk.unit.zh}只补${addedAtk}`)], [seg(`防守方保留${keptDefName}，只有${aAtk.unit.zh}的攻击提高。`)]);
    case 'bohemians-chemistry-crossbow':
      return plain([seg(`${aAtk.unit.zh}只补${addedAtk}`)], [seg(`保留${keptAtkNames.join('和')}，${aAtkCiv}可在${eraZh}时代研究${addedAtk}。`)]);
    case 'lithuanians-relic-knight':
      return plain([seg(`${aAtkCiv}${aAtk.unit.zh}计入 `), seg(`${relicsAfterA} 圣物`, true)], [seg('攻击方不补铁匠铺科技，只比较无圣物和持有 '), seg(`${relicsAfterA} 圣物`, true), seg('。')]);
    case 'sicilians-bdr-pikeman-knight':
    case 'sicilians-bdr-camel-knight':
      return plain([seg(`${aDef.unit.zh}换为${aDefCiv}`)], [seg(`防守方由${bDefCiv}换为${aDefCiv}，科技相同。只减免非基础类别加伤的 `), seg(bdrPct, true), seg('。')]);
    case 'persians-castle-parthian-ca':
      return plain([seg(`${aDef.unit.zh}只补${addedDef}`)], [
        seg(`${aAtkCiv}${aAtk.unit.zh}保持${eraZh}满科。${aDefCiv}可提前研究${addedDef}，${aDef.unit.zh}近防 / 远防由 `),
        seg(`${bDef.ma} / ${bDef.pa}`, true), seg(' 变为 '), seg(`${aDef.ma} / ${aDef.pa}`, true), seg('。'),
      ]);
    case 'ethiopians-royal-heirs-leitis':
      return plain([seg(`${aDef.unit.zh}只补${addedDef}`)], [seg(`满科${aAtk.unit.zh}持有 `), seg(`${relicsAfterA} 圣物`, true), seg(`，无视常规近防，仍会受到${addedDef}特殊护甲的减伤。`)]);
    case 'ethiopians-royal-heirs-ratha-shotel':
      return plain([seg(`${aDef.unit.zh}只补${addedDef}`)], [seg(`${aAtkCiv}${aAtk.unit.zh}保持满科远程形态，${addedDef}提供特殊护甲。此例不适用于蜀战车或高丽战车。`)]);
    case 'varangians-team-knight-longsword':
      return plain([seg(`${aAtk.unit.zh}换为${aAtkCiv}，获得本方团队加成`)], [seg(`${bAtkCiv}换${aAtkCiv}，铁匠铺科技相同，不计血统，只看对步兵加伤。`)]);
    case 'khitans-team-firelancer-hca':
      return plain([seg(`${aAtk.unit.zh}换为${aAtkCiv}，获得本方团队加成`)], [seg(`${bAtkCiv}换${aAtkCiv}，满科攻击与攻速相同，只看对弓兵加伤。移速与远防差异不影响本次单向计算。`)]);
    default:
      return plain([seg(card.title)], [seg(card.changeSummary)]);
  }
}

export function buildBreakpointCardViewModel(card: BreakpointCard): BreakpointCardViewModel {
  const shared = canShareBreakpointMetrics(card);
  const attacker = card.after.attacker;
  const defender = card.after.defender;
  const beforeWord = card.before.attacker.ranged ? '箭' : '击';
  const afterWord = attacker.ranged ? '箭' : '击';
  const sameHitUnit = beforeWord === afterWord;

  const fullDir = hitDirectionOf(card.before.hitThreshold, card.after.hitThreshold);
  const expDir = hitDirectionOf(card.before.expectedHits, card.after.expectedHits);
  const hasUnknownHits = fullDir === 'unknown' || expDir === 'unknown';
  const divergent = !hasUnknownHits && fullDir !== expDir;

  let conclusionKey: BreakpointConclusionKey;
  let conclusionText: string;
  let displayConclusionSegments: readonly TextSegment[];
  if (hasUnknownHits) {
    conclusionKey = 'unverified';
    conclusionText = '次数待核实';
    displayConclusionSegments = [seg(conclusionText)];
  } else if (divergent) {
    conclusionKey = 'divergent';
    conclusionText = `${shortFullDirection(fullDir)}，${shortExpectedDirection(expDir)}`;
    displayConclusionSegments = [seg(conclusionText)];
  } else if (fullDir === 'fewer') {
    conclusionKey = 'crossed';
    conclusionText = '攻击少打';
    const diffText = formatCombatNumber(Math.abs((card.after.hitThreshold as number) - (card.before.hitThreshold as number)));
    displayConclusionSegments = shared ? [seg('攻击少打 '), seg(`${diffText} 次`, true)] : [seg('攻击少打')];
  } else if (fullDir === 'more') {
    conclusionKey = 'raised';
    conclusionText = `防守方 · ${defender.unit.zh}更耐打`;
    const diffText = formatCombatNumber(Math.abs((card.after.hitThreshold as number) - (card.before.hitThreshold as number)));
    displayConclusionSegments = shared ? [seg('防守更耐打，需多打 '), seg(`${diffText} 次`, true)] : [seg('防守更耐打')];
  } else {
    conclusionKey = 'unchanged';
    const damageRaised =
      (isFiniteKnown(card.before.damagePerHit) && isFiniteKnown(card.after.damagePerHit) && card.after.damagePerHit > card.before.damagePerHit) ||
      (isFiniteKnown(card.before.expectedDamage) && isFiniteKnown(card.after.expectedDamage) && card.after.expectedDamage > card.before.expectedDamage);
    conclusionText = damageRaised ? '伤害增加，次数不变' : '次数不变';
    displayConclusionSegments = [seg(conclusionText)];
  }

  const fullBefore = formatHitValue(card.before.hitThreshold, beforeWord);
  const fullAfter = formatHitValue(card.after.hitThreshold, afterWord);
  const fullDelta = buildHitDelta({ kind: 'full', before: card.before.hitThreshold, after: card.after.hitThreshold, attackerUnitZh: attacker.unit.zh, unit: afterWord, divergent });
  const expBefore = formatHitValue(card.before.expectedHits, '次');
  const expAfter = formatHitValue(card.after.expectedHits, '次');
  const expDelta = buildHitDelta({ kind: 'expected', before: card.before.expectedHits, after: card.after.expectedHits, attackerUnitZh: attacker.unit.zh, unit: '次', divergent });
  const dmgBefore = formatDamageValue(card.before.damagePerHit);
  const dmgAfter = formatDamageValue(card.after.damagePerHit);
  const expDmgBefore = formatDamageValue(card.before.expectedDamage);
  const expDmgAfter = formatDamageValue(card.after.expectedDamage);
  const accBefore = formatAccuracyValue(card.before.attacker.accPercent);
  const accAfter = formatAccuracyValue(card.after.attacker.accPercent);
  const accChanged = accBefore.text !== accAfter.text;

  let sharedHitsDeltaSegments: readonly TextSegment[] | null = null;
  if (shared && (fullDir === 'fewer' || fullDir === 'more')) {
    const absText = formatCombatNumber(Math.abs(card.after.expectedHits - card.before.expectedHits));
    sharedHitsDeltaSegments = [seg(`${attacker.unit.zh}${fullDir === 'fewer' ? '少' : '多'}出手 `), seg(`${absText} 次`, true)];
  }

  const eraZh = BREAKPOINT_AGE_LABEL[card.era] ?? '';
  const attackerLabel = `${civZh(attacker.spec.civ)}${attacker.unit.zh}`;
  const defenderLabel = `${civZh(defender.spec.civ)}${defender.unit.zh}`;
  const pairMeta = `${eraZh} · 攻击 ${attacker.unit.zh} · ${civZh(attacker.spec.civ)} 对 防守 ${defender.unit.zh} · ${civZh(defender.spec.civ)}`;
  const copy = buildCopyForCard(card);
  const displayTitle = joinSegments(copy.titleSegments);
  const simSide = card.simSide === 'afterA' ? attacker : defender;
  const defenderHpNumeric = isFiniteKnown(defender.hp);
  const attackerArmor = formatArmorValue(attacker.ma, attacker.pa);
  const defenderArmor = formatArmorValue(defender.ma, defender.pa);

  return {
    shared, eraZh, conclusionKey, conclusionText, displayConclusionSegments,
    displayConclusionText: joinSegments(displayConclusionSegments),
    pairMeta, attackerLabel, defenderLabel,
    titleSegments: copy.titleSegments, displayTitle,
    controlNoteSegments: copy.controlNoteSegments, controlNoteText: joinSegments(copy.controlNoteSegments),
    metricHintText: shared ? BREAKPOINT_SHARED_HINT : BREAKPOINT_SPLIT_HINT,
    accuracy: {
      changed: accChanged, beforeText: accBefore.text, afterText: accAfter.text,
      beforeNumeric: accBefore.numeric, afterNumeric: accAfter.numeric,
      srText: accChanged ? `攻击方命中率变化前 ${accBefore.text}，变化后 ${accAfter.text}` : `攻击方命中率 ${accAfter.text}`,
    },
    fullHits: {
      label: '全命中', displayLabel: sameHitUnit ? `全命中（${afterWord}）` : '全命中',
      beforeText: fullBefore.text, afterText: fullAfter.text,
      displayBeforeText: sameHitUnit ? fullBefore.bareText : fullBefore.text,
      displayAfterText: sameHitUnit ? fullAfter.bareText : fullAfter.text,
      beforeNumeric: fullBefore.numeric, afterNumeric: fullAfter.numeric,
      beforeInfinite: fullBefore.infinite, afterInfinite: fullAfter.infinite,
      direction: fullDelta.direction, deltaSegments: fullDelta.deltaSegments, deltaText: fullDelta.deltaText,
      shortDeltaSegments: fullDelta.shortDeltaSegments, shortDeltaText: fullDelta.shortDeltaText,
      deltaTone: fullDelta.deltaTone,
      srText: `全命中，变化前 ${fullBefore.text}，变化后 ${fullAfter.text}，${fullDelta.srDelta}`,
    },
    expectedHits: {
      label: '计入命中率的期望出手', displayLabel: '期望出手（次）',
      beforeText: expBefore.text, afterText: expAfter.text,
      displayBeforeText: expBefore.bareText, displayAfterText: expAfter.bareText,
      beforeNumeric: expBefore.numeric, afterNumeric: expAfter.numeric,
      beforeInfinite: expBefore.infinite, afterInfinite: expAfter.infinite,
      direction: expDelta.direction, deltaSegments: expDelta.deltaSegments, deltaText: expDelta.deltaText,
      shortDeltaSegments: expDelta.shortDeltaSegments, shortDeltaText: expDelta.shortDeltaText,
      deltaTone: expDelta.deltaTone,
      srText: `计入命中率的期望出手，变化前 ${expBefore.text}，变化后 ${expAfter.text}，${expDelta.srDelta}`,
    },
    sharedHitsLabel: `全命中（${afterWord}） · 计入命中率的期望出手（次）`,
    sharedHitsUnit: copy.hitUnitOverride ?? afterWord,
    sharedHitsBefore: isFiniteKnown(card.before.hitThreshold) ? formatCombatNumber(card.before.hitThreshold) : fullBefore.text,
    sharedHitsAfter: isFiniteKnown(card.after.hitThreshold) ? formatCombatNumber(card.after.hitThreshold) : fullAfter.text,
    sharedHitsDeltaSegments,
    sharedHitsDeltaText: sharedHitsDeltaSegments ? joinSegments(sharedHitsDeltaSegments) : null,
    damagePerHit: {
      label: '每次伤害', displayLabel: '每次伤害（点）',
      beforeText: dmgBefore.text, afterText: dmgAfter.text,
      displayBeforeText: dmgBefore.bareText, displayAfterText: dmgAfter.bareText,
      beforeNumeric: dmgBefore.numeric, afterNumeric: dmgAfter.numeric,
      srText: `每次伤害，变化前 ${dmgBefore.text}，变化后 ${dmgAfter.text}`,
    },
    expectedDamage: {
      label: '含命中率平均伤害', displayLabel: '平均伤害（点）',
      beforeText: expDmgBefore.text, afterText: expDmgAfter.text,
      displayBeforeText: expDmgBefore.bareText, displayAfterText: expDmgAfter.bareText,
      beforeNumeric: expDmgBefore.numeric, afterNumeric: expDmgAfter.numeric,
      srText: `含命中率平均伤害，变化前 ${expDmgBefore.text}，变化后 ${expDmgAfter.text}`,
    },
    sharedDamageLabel: '每次伤害与含命中率平均伤害（点）',
    sharedDamageRowLabel: copy.damageRowLabel,
    altComparison: copy.altComparison,
    defenderHpText: defenderHpNumeric ? `${formatCombatNumber(defender.hp)} 血` : '未知',
    defenderHpNumeric,
    defenderHpRange: buildDefenderHpRange(card.before.defender.hp, card.after.defender.hp),
    attackerArmorText: attackerArmor.text, attackerArmorNumeric: attackerArmor.numeric,
    defenderArmorText: defenderArmor.text, defenderArmorNumeric: defenderArmor.numeric,
    attackerTech: buildTechDisplay(card.before.attacker.techIds, card.after.attacker.techIds),
    defenderTech: buildTechDisplay(card.before.defender.techIds, card.after.defender.techIds),
    techSideLabel: card.simSide === 'afterA' ? '攻击方科技' : '防守方科技',
    techCount: simSide.techIds.length,
    actionsAriaLabel: `${pairMeta} ${displayTitle} 验算入口`,
  };
}
