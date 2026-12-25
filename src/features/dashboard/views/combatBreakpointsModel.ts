import { civByEn } from '../../../data';
import { formatCombatNumber, type BreakpointCard, type BreakpointOutcome } from '../../../domain/dashboardCombatBreakpoints';
import { formatBdrPercent } from '../../../domain/damageCore';

const BREAKPOINT_AGE_LABEL: Readonly<Record<number, string>> = Object.freeze({ 2: '封建', 3: '城堡', 4: '帝王' });

export const BREAKPOINT_PK_NOTE = '期望出手对应单位 PK 的「击杀所需次数」。这是模型估算，单局实际出手可能不同。';

type BreakpointConclusionKey = 'crossed' | 'raised' | 'unchanged' | 'divergent' | 'unverified';
type HitDirection = 'fewer' | 'more' | 'unchanged' | 'unknown';

export interface TextSegment {
  readonly text: string;
  readonly numeric?: boolean;
}

export interface BreakpointMetricDisplay {
  readonly label: string;
  readonly beforeText: string;
  readonly afterText: string;
  readonly beforeNumeric: boolean;
  readonly afterNumeric: boolean;
  readonly direction: HitDirection;
  readonly deltaSegments: readonly TextSegment[] | null;
  readonly deltaText: string | null;
  readonly deltaTone: 'accent' | 'muted';
  readonly srText: string;
}

interface BreakpointDamageDisplay {
  readonly label: string;
  readonly beforeText: string;
  readonly afterText: string;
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

export interface BreakpointCardViewModel {
  readonly shared: boolean;
  readonly conclusionKey: BreakpointConclusionKey;
  readonly conclusionText: string;
  readonly pairMeta: string;
  readonly titleSegments: readonly TextSegment[];
  readonly displayTitle: string;
  readonly controlNoteSegments: readonly TextSegment[];
  readonly controlNoteText: string;
  readonly accuracy: BreakpointAccuracyDisplay;
  readonly fullHits: BreakpointMetricDisplay;
  readonly expectedHits: BreakpointMetricDisplay;
  readonly sharedHitsLabel: string;
  readonly sharedHitsBefore: string;
  readonly sharedHitsAfter: string;
  readonly sharedHitsDeltaSegments: readonly TextSegment[] | null;
  readonly sharedHitsDeltaText: string | null;
  readonly damagePerHit: BreakpointDamageDisplay;
  readonly expectedDamage: BreakpointDamageDisplay;
  readonly sharedDamageLabel: string;
  readonly defenderHpText: string;
  readonly defenderHpNumeric: boolean;
  readonly defenderArmorText: string;
  readonly techSideLabel: string;
  readonly techCount: number;
  readonly actionsAriaLabel: string;
}

const isFiniteKnown = (value: unknown): value is number => typeof value === 'number' && Number.isFinite(value);

const seg = (text: string, numeric = false): TextSegment => (numeric ? { text, numeric: true } : { text });
const joinSegments = (segments: readonly TextSegment[]): string => segments.map((s) => s.text).join('');

function civZh(en: string): string {
  return civByEn(en)?.zh ?? en;
}

function queryRelicCount(href: string, param: 'ra' | 'rb'): number {
  const query = href.split('?')[1] ?? '';
  const raw = new URLSearchParams(query).get(param);
  const parsed = raw ? Number(raw) : 0;
  return Number.isFinite(parsed) && parsed > 0 ? parsed : 0;
}

function isEndpointIdenticalSureHit(outcome: BreakpointOutcome): boolean {
  if (outcome.attackIsMeleeSureHit !== true) return false;
  if (
    !isFiniteKnown(outcome.hitThreshold) ||
    !isFiniteKnown(outcome.expectedHits) ||
    !isFiniteKnown(outcome.damagePerHit) ||
    !isFiniteKnown(outcome.expectedDamage)
  ) {
    return false;
  }
  return outcome.hitThreshold === outcome.expectedHits && outcome.damagePerHit === outcome.expectedDamage;
}

export function canShareBreakpointMetrics(card: Pick<BreakpointCard, 'before' | 'after'>): boolean {
  return isEndpointIdenticalSureHit(card.before) && isEndpointIdenticalSureHit(card.after);
}

export function isBreakpointCrossed(card: Pick<BreakpointCard, 'before' | 'after'>): boolean {
  return (
    isFiniteKnown(card.before.hitThreshold) &&
    isFiniteKnown(card.after.hitThreshold) &&
    card.after.hitThreshold < card.before.hitThreshold
  );
}

function formatHitValue(value: unknown, unit: string): { text: string; numeric: boolean } {
  if (value === Number.POSITIVE_INFINITY) return { text: '无法击杀', numeric: false };
  if (!isFiniteKnown(value)) return { text: '未知', numeric: false };
  return { text: `${formatCombatNumber(value)} ${unit}`, numeric: true };
}

function formatDamageValue(value: unknown): { text: string; numeric: boolean } {
  if (!isFiniteKnown(value)) return { text: '未知', numeric: false };
  return { text: `${formatCombatNumber(value)} 点`, numeric: true };
}

function formatAccuracyValue(value: unknown): { text: string; numeric: boolean } {
  if (!isFiniteKnown(value)) return { text: '未知', numeric: false };
  return { text: `${formatCombatNumber(value)}%`, numeric: true };
}

function hitDirectionOf(before: unknown, after: unknown): HitDirection {
  if (!isFiniteKnown(before) || !isFiniteKnown(after)) return 'unknown';
  if (after < before) return 'fewer';
  if (after > before) return 'more';
  return 'unchanged';
}

function shortFullDirection(dir: Exclude<HitDirection, 'unknown'>): string {
  if (dir === 'fewer') return '全命中少打';
  if (dir === 'more') return '全命中多打';
  return '全命中次数不变';
}

function shortExpectedDirection(dir: Exclude<HitDirection, 'unknown'>): string {
  if (dir === 'fewer') return '期望少出手';
  if (dir === 'more') return '期望多出手';
  return '期望出手不变';
}

function buildHitDelta(args: {
  kind: 'full' | 'expected';
  before: unknown;
  after: unknown;
  attackerUnitZh: string;
  unit: string;
  divergent: boolean;
}): {
  direction: HitDirection;
  deltaSegments: readonly TextSegment[] | null;
  deltaText: string | null;
  deltaTone: 'accent' | 'muted';
  srDelta: string;
} {
  const dir = hitDirectionOf(args.before, args.after);
  if (dir === 'unknown') {
    const segments = [seg('差值未知')];
    return { direction: 'unknown', deltaSegments: segments, deltaText: '差值未知', deltaTone: 'muted', srDelta: '差值未知' };
  }
  const diff = (args.after as number) - (args.before as number);
  const absText = formatCombatNumber(Math.abs(diff));
  if (dir === 'unchanged') {
    if (!args.divergent) {
      return { direction: 'unchanged', deltaSegments: null, deltaText: null, deltaTone: 'muted', srDelta: '不变' };
    }
    const text = args.kind === 'full' ? '全命中次数不变' : '期望出手次数不变';
    return { direction: 'unchanged', deltaSegments: [seg(text)], deltaText: text, deltaTone: 'muted', srDelta: '不变' };
  }
  const verb = dir === 'fewer' ? '少' : '多';
  if (args.kind === 'full') {
    const segments = [seg(`${args.attackerUnitZh}全命中${verb} `), seg(`${absText} ${args.unit}`, true)];
    return {
      direction: dir,
      deltaSegments: segments,
      deltaText: joinSegments(segments),
      deltaTone: 'accent',
      srDelta: `${verb} ${absText} ${args.unit}`,
    };
  }
  const segments = [seg(`${args.attackerUnitZh}期望${verb}出手 `), seg(`${absText} 次`, true)];
  return {
    direction: dir,
    deltaSegments: segments,
    deltaText: joinSegments(segments),
    deltaTone: 'accent',
    srDelta: `${verb}出手 ${absText} 次`,
  };
}

function buildCopyForCard(card: BreakpointCard): {
  titleSegments: readonly TextSegment[];
  controlNoteSegments: readonly TextSegment[];
} {
  const eraZh = BREAKPOINT_AGE_LABEL[card.era] ?? '';
  const bAtk = card.before.attacker;
  const aAtk = card.after.attacker;
  const bDef = card.before.defender;
  const aDef = card.after.defender;
  const bAtkCiv = civZh(bAtk.spec.civ);
  const aAtkCiv = civZh(aAtk.spec.civ);
  const bDefCiv = civZh(bDef.spec.civ);
  const aDefCiv = civZh(aDef.spec.civ);
  const addedAtk = aAtk.selectedTechs.filter((t) => !bAtk.techIds.includes(t.id));
  const addedDef = aDef.selectedTechs.filter((t) => !bDef.techIds.includes(t.id));
  const keptAtkNames = bAtk.selectedTechs.map((t) => t.zh);
  const keptDefNames = bDef.selectedTechs.map((t) => t.zh);
  const relicsAfterA = queryRelicCount(card.duel1v1Href, 'ra');
  const bdrPct = formatBdrPercent(card.after.bdr.rate);

  switch (card.id) {
    case 'halberdier-plate-mail-franks-paladin': {
      return {
        titleSegments: [seg('长戟兵只补步兵钢甲')],
        controlNoteSegments: [
          seg('法兰克游侠每刀少打 '), seg('1 点', true), seg('，击杀长戟兵仍需 '), seg('4 刀', true),
          seg('。省 '), seg('450 资源', true), seg('，等值 '), seg('7 名长戟兵', true), seg('，余 '), seg('30', true), seg('。'),
        ],
      };
    }
    case 'halberdier-blast-furnace-franks-paladin': {
      return {
        titleSegments: [seg('长戟兵只补鼓风炉')],
        controlNoteSegments: [
          seg('仅限 '), seg('192 血', true), seg('的法兰克游侠。改打通用游侠（西班牙，'), seg('180 血', true),
          seg('），可从 '), seg('6 戳', true), seg('减至 '), seg('5 戳', true),
          seg('。省 '), seg('500 资源', true), seg('，等值 '), seg('8 名长戟兵', true), seg('，余 '), seg('20', true), seg('。'),
        ],
      };
    }
    case 'hand-cannoneer-ring-armor-champion': {
      return {
        titleSegments: [seg('火枪手只补射手锁甲')],
        controlNoteSegments: [
          seg('土耳其火枪手有 '), seg('50 血', true), seg('。换西班牙火枪手（'), seg('40 血', true),
          seg('），升级前后都需 '), seg('3 刀', true), seg('，免金后只付 '), seg('250 食', true),
          seg('。省 '), seg('500 资源', true), seg('，等值 '), seg('5 名火枪手', true), seg('，余 '), seg('25', true), seg('。'),
        ],
      };
    }
    case 'knight-forge': {
      const techZh = addedAtk[0]?.zh ?? '';
      return {
        titleSegments: [seg(`${aAtk.unit.zh}只补${techZh}`)],
        controlNoteSegments: [seg(`${aDefCiv}${aDef.unit.zh}保持白板，只有${aAtkCiv}${aAtk.unit.zh}的攻击提高。`)],
      };
    }
    case 'knight-crossbow-no-cross': {
      const techZh = addedAtk[0]?.zh ?? '';
      return {
        titleSegments: [seg(`${aAtk.unit.zh}只补${techZh}`)],
        controlNoteSegments: [seg(`目标仍是${aDefCiv}白板${aDef.unit.zh}，只有${aAtkCiv}${aAtk.unit.zh}的攻击提高。`)],
      };
    }
    case 'persian-team-knight-crossbow':
      return {
        titleSegments: [seg(`${aAtk.unit.zh}换为${aAtkCiv}，获得本方团队加成`)],
        controlNoteSegments: [
          seg(`攻击方由${bAtkCiv}换为${aAtkCiv}，只比较本方对弓兵的团队加成。目标仍是${aDefCiv}白板${aDef.unit.zh}。`),
        ],
      };
    case 'loom-villager-defense': {
      const techZh = addedDef[0]?.zh ?? '';
      return {
        titleSegments: [seg(`${aDef.unit.zh}只补${techZh}`)],
        controlNoteSegments: [seg(`${aAtk.unit.zh}保持白板，${techZh}同时提高${aDef.unit.zh}血量和护甲。`)],
      };
    }
    case 'fletching-loom-villager': {
      const techZh = addedAtk[0]?.zh ?? '';
      const defTechZh = keptDefNames[0] ?? '';
      return {
        titleSegments: [seg(`${aAtk.unit.zh}只补${techZh}`)],
        controlNoteSegments: [seg(`防守方保留${defTechZh}，只有${aAtk.unit.zh}的攻击提高。`)],
      };
    }
    case 'bohemians-chemistry-crossbow': {
      const techZh = addedAtk[0]?.zh ?? '';
      return {
        titleSegments: [seg(`${aAtk.unit.zh}只补${techZh}`)],
        controlNoteSegments: [seg(`保留${keptAtkNames.join('和')}，${aAtkCiv}可在${eraZh}时代研究${techZh}。`)],
      };
    }
    case 'lithuanians-relic-knight':
      return {
        titleSegments: [seg(`${aAtkCiv}${aAtk.unit.zh}计入 `), seg(`${relicsAfterA} 圣物`, true)],
        controlNoteSegments: [seg('攻击方不补铁匠铺科技，只比较无圣物和持有 '), seg(`${relicsAfterA} 圣物`, true), seg('。')],
      };
    case 'sicilians-bdr-pikeman-knight':
    case 'sicilians-bdr-camel-knight':
      return {
        titleSegments: [seg(`${aDef.unit.zh}换为${aDefCiv}`)],
        controlNoteSegments: [
          seg(`防守方由${bDefCiv}换为${aDefCiv}，科技相同。只减免非基础类别加伤的 `),
          seg(bdrPct, true),
          seg('。'),
        ],
      };
    case 'persians-castle-parthian-ca': {
      const techZh = addedDef[0]?.zh ?? '';
      return {
        titleSegments: [seg(`${aDef.unit.zh}只补${techZh}`)],
        controlNoteSegments: [
          seg(`${aAtkCiv}${aAtk.unit.zh}保持${eraZh}满科。${aDefCiv}可提前研究${techZh}，${aDef.unit.zh}近防 / 远防由 `),
          seg(`${bDef.ma} / ${bDef.pa}`, true),
          seg(' 变为 '),
          seg(`${aDef.ma} / ${aDef.pa}`, true),
          seg('。'),
        ],
      };
    }
    case 'ethiopians-royal-heirs-leitis': {
      const techZh = addedDef[0]?.zh ?? '';
      return {
        titleSegments: [seg(`${aDef.unit.zh}只补${techZh}`)],
        controlNoteSegments: [
          seg(`满科${aAtk.unit.zh}持有 `),
          seg(`${relicsAfterA} 圣物`, true),
          seg(`，无视常规近防，仍会受到${techZh}特殊护甲的减伤。`),
        ],
      };
    }
    case 'ethiopians-royal-heirs-ratha-shotel': {
      const techZh = addedDef[0]?.zh ?? '';
      return {
        titleSegments: [seg(`${aDef.unit.zh}只补${techZh}`)],
        controlNoteSegments: [
          seg(`${aAtkCiv}${aAtk.unit.zh}保持满科远程形态，${techZh}提供特殊护甲。此例不适用于蜀战车或高丽战车。`),
        ],
      };
    }
    case 'varangians-team-knight-longsword':
      return {
        titleSegments: [seg(`${aAtk.unit.zh}换为${aAtkCiv}，获得本方团队加成`)],
        controlNoteSegments: [seg(`${bAtkCiv}换${aAtkCiv}，铁匠铺科技相同，不计血统，只看对步兵加伤。`)],
      };
    case 'khitans-team-firelancer-hca':
      return {
        titleSegments: [seg(`${aAtk.unit.zh}换为${aAtkCiv}，获得本方团队加成`)],
        controlNoteSegments: [
          seg(`${bAtkCiv}换${aAtkCiv}，满科攻击与攻速相同，只看对弓兵加伤。移速与远防差异不影响本次单向计算。`),
        ],
      };
    default:
      return {
        titleSegments: [seg(card.title)],
        controlNoteSegments: [seg(card.changeSummary)],
      };
  }
}

export function buildBreakpointCardViewModel(card: BreakpointCard): BreakpointCardViewModel {
  const shared = canShareBreakpointMetrics(card);
  const attacker = card.after.attacker;
  const defender = card.after.defender;
  const beforeWord = card.before.attacker.ranged ? '箭' : '击';
  const afterWord = attacker.ranged ? '箭' : '击';

  const fullDir = hitDirectionOf(card.before.hitThreshold, card.after.hitThreshold);
  const expDir = hitDirectionOf(card.before.expectedHits, card.after.expectedHits);
  const hasUnknownHits = fullDir === 'unknown' || expDir === 'unknown';
  const divergent = !hasUnknownHits && fullDir !== expDir;

  let conclusionKey: BreakpointConclusionKey;
  let conclusionText: string;
  if (hasUnknownHits) {
    conclusionKey = 'unverified';
    conclusionText = '次数待核实';
  } else if (divergent) {
    conclusionKey = 'divergent';
    conclusionText = `${shortFullDirection(fullDir)}，${shortExpectedDirection(expDir)}`;
  } else if (fullDir === 'fewer') {
    conclusionKey = 'crossed';
    conclusionText = '攻击少打';
  } else if (fullDir === 'more') {
    conclusionKey = 'raised';
    conclusionText = `防守方 · ${defender.unit.zh}更耐打`;
  } else {
    conclusionKey = 'unchanged';
    const damageRaised =
      (isFiniteKnown(card.before.damagePerHit) && isFiniteKnown(card.after.damagePerHit) && card.after.damagePerHit > card.before.damagePerHit) ||
      (isFiniteKnown(card.before.expectedDamage) && isFiniteKnown(card.after.expectedDamage) && card.after.expectedDamage > card.before.expectedDamage);
    conclusionText = damageRaised ? '伤害增加，次数不变' : '次数不变';
  }

  const fullBefore = formatHitValue(card.before.hitThreshold, beforeWord);
  const fullAfter = formatHitValue(card.after.hitThreshold, afterWord);
  const fullDelta = buildHitDelta({
    kind: 'full',
    before: card.before.hitThreshold,
    after: card.after.hitThreshold,
    attackerUnitZh: attacker.unit.zh,
    unit: afterWord,
    divergent,
  });

  const expBefore = formatHitValue(card.before.expectedHits, '次');
  const expAfter = formatHitValue(card.after.expectedHits, '次');
  const expDelta = buildHitDelta({
    kind: 'expected',
    before: card.before.expectedHits,
    after: card.after.expectedHits,
    attackerUnitZh: attacker.unit.zh,
    unit: '次',
    divergent,
  });

  const dmgBefore = formatDamageValue(card.before.damagePerHit);
  const dmgAfter = formatDamageValue(card.after.damagePerHit);
  const expDmgBefore = formatDamageValue(card.before.expectedDamage);
  const expDmgAfter = formatDamageValue(card.after.expectedDamage);

  const accBefore = formatAccuracyValue(card.before.attacker.accPercent);
  const accAfter = formatAccuracyValue(card.after.attacker.accPercent);
  const accChanged = accBefore.text !== accAfter.text;
  const accuracy: BreakpointAccuracyDisplay = {
    changed: accChanged,
    beforeText: accBefore.text,
    afterText: accAfter.text,
    beforeNumeric: accBefore.numeric,
    afterNumeric: accAfter.numeric,
    srText: accChanged ? `攻击方命中率变化前 ${accBefore.text}，变化后 ${accAfter.text}` : `攻击方命中率 ${accAfter.text}`,
  };

  let sharedHitsDeltaSegments: readonly TextSegment[] | null = null;
  if (shared && (fullDir === 'fewer' || fullDir === 'more')) {
    const absText = formatCombatNumber(Math.abs(card.after.expectedHits - card.before.expectedHits));
    const verb = fullDir === 'fewer' ? '少' : '多';
    sharedHitsDeltaSegments = [seg(`${attacker.unit.zh}${verb}出手 `), seg(`${absText} 次`, true)];
  }

  const eraZh = BREAKPOINT_AGE_LABEL[card.era] ?? '';
  const pairMeta = `${eraZh} · 攻击 ${attacker.unit.zh} · ${civZh(attacker.spec.civ)} 对 防守 ${defender.unit.zh} · ${civZh(defender.spec.civ)}`;
  const copy = buildCopyForCard(card);
  const displayTitle = joinSegments(copy.titleSegments);
  const simSide = card.simSide === 'afterA' ? attacker : defender;
  const defenderHpNumeric = isFiniteKnown(defender.hp);

  return {
    shared,
    conclusionKey,
    conclusionText,
    pairMeta,
    titleSegments: copy.titleSegments,
    displayTitle,
    controlNoteSegments: copy.controlNoteSegments,
    controlNoteText: joinSegments(copy.controlNoteSegments),
    accuracy,
    fullHits: {
      label: '全命中',
      beforeText: fullBefore.text,
      afterText: fullAfter.text,
      beforeNumeric: fullBefore.numeric,
      afterNumeric: fullAfter.numeric,
      direction: fullDelta.direction,
      deltaSegments: fullDelta.deltaSegments,
      deltaText: fullDelta.deltaText,
      deltaTone: fullDelta.deltaTone,
      srText: `全命中，变化前 ${fullBefore.text}，变化后 ${fullAfter.text}，${fullDelta.srDelta}`,
    },
    expectedHits: {
      label: '计入命中率的期望出手',
      beforeText: expBefore.text,
      afterText: expAfter.text,
      beforeNumeric: expBefore.numeric,
      afterNumeric: expAfter.numeric,
      direction: expDelta.direction,
      deltaSegments: expDelta.deltaSegments,
      deltaText: expDelta.deltaText,
      deltaTone: expDelta.deltaTone,
      srText: `计入命中率的期望出手，变化前 ${expBefore.text}，变化后 ${expAfter.text}，${expDelta.srDelta}`,
    },
    sharedHitsLabel: `全命中（${afterWord}） · 计入命中率的期望出手（次）`,
    sharedHitsBefore: isFiniteKnown(card.before.hitThreshold) ? formatCombatNumber(card.before.hitThreshold) : fullBefore.text,
    sharedHitsAfter: isFiniteKnown(card.after.hitThreshold) ? formatCombatNumber(card.after.hitThreshold) : fullAfter.text,
    sharedHitsDeltaSegments,
    sharedHitsDeltaText: sharedHitsDeltaSegments ? joinSegments(sharedHitsDeltaSegments) : null,
    damagePerHit: {
      label: '每次伤害',
      beforeText: dmgBefore.text,
      afterText: dmgAfter.text,
      beforeNumeric: dmgBefore.numeric,
      afterNumeric: dmgAfter.numeric,
      srText: `每次伤害，变化前 ${dmgBefore.text}，变化后 ${dmgAfter.text}`,
    },
    expectedDamage: {
      label: '含命中率平均伤害',
      beforeText: expDmgBefore.text,
      afterText: expDmgAfter.text,
      beforeNumeric: expDmgBefore.numeric,
      afterNumeric: expDmgAfter.numeric,
      srText: `含命中率平均伤害，变化前 ${expDmgBefore.text}，变化后 ${expDmgAfter.text}`,
    },
    sharedDamageLabel: '每次伤害与含命中率平均伤害（点）',
    defenderHpText: defenderHpNumeric ? `${formatCombatNumber(defender.hp)} 血` : '未知',
    defenderHpNumeric,
    defenderArmorText: `${defender.ma} / ${defender.pa}`,
    techSideLabel: card.simSide === 'afterA' ? '攻击方科技' : '防守方科技',
    techCount: simSide.techIds.length,
    actionsAriaLabel: `${pairMeta} ${displayTitle} 验算入口`,
  };
}
