/**
 * 黑森林窄口推进卡逻辑行与帝王比较列短句/机制/依据文案合成（issue 2781）。
 * 独立拆出避免被 strategyFormatHelpers 间接引入，仅由卡片组件与比较表构建器导入。
 */
import type { BfChokeFirepowerResult, BfChokeUnitDetail } from './strategyBlackForestChokeFirepower';
import type { StrategyAge } from './strategyRoute';

export interface BfChokeReadingGroup {
  readonly prefix?: string;
  readonly valueText?: string;
  readonly suffix?: string;
  readonly tone?: 'default' | 'accent' | 'warn';
}

export interface BfChokeCardRow {
  readonly id: string;
  readonly label: string;
  readonly groups: readonly BfChokeReadingGroup[];
  readonly prereqText: string;
}

export interface BfChokeComparisonFirepowerText {
  readonly shortPhrase: string;
  readonly mechanismNote: string;
  readonly evidenceSentences: readonly string[];
}

const fmtNum = (n: number): string => (Number.isInteger(n) ? String(n) : Number(n.toFixed(2)).toString());
const fmt2 = (n: number): string => n.toFixed(2);
const fmtPct = (ratio: number): string => `${Math.round(ratio * 100)}%`;

function buildPrereqList(d: BfChokeUnitDetail, showRange: boolean, showBlast: boolean, showVolley: boolean, showAcc: boolean, showGuidance: boolean, showPt: boolean): string {
  const items: string[] = [];
  const add = (s: string) => {
    if (s && !items.includes(s)) items.push(s);
  };
  if (showRange && d.hasTeamRangeBonus) add('团队加成');
  if (showRange && d.seRangeDelta > 0) add(d.seEarlyCastle ? '攻城技师（城堡起）' : '攻城技师');
  if (showRange) for (const n of d.uniqueRangeTechNames) add(n);
  if (showBlast) for (const n of d.blastTechNames) add(n);
  if (showVolley) for (const n of d.volleyTechNames) add(n);
  if (showAcc) for (const n of d.accTechNames) add(n);
  if (showPt && d.passThroughTechZh) add(d.passThroughTechZh);
  if (showGuidance && d.guidance) add(d.guidance.techZh);
  return items.length > 0 ? `需${items.join('、')}` : '';
}

function buildSpecialRow(d: BfChokeUnitDetail): BfChokeCardRow {
  const groups: BfChokeReadingGroup[] = [];
  const showRange = d.uniqueRangeDelta > 0 || d.hasTeamRangeBonus || d.baseBlast >= 0.5 || d.isSubform || (d.isUniqueUnit && d.isSiege) || d.guidance !== null;
  const showBlast = d.blastAdd > 0 || (d.effectiveBlast >= 0.5 && d.unitId !== 331 && d.unitId !== 1942);
  const showVolley = d.volleyAdd > 0 || (d.isUniqueUnit && d.isSiege && d.baseVolley > 1);
  const showAcc = d.effectiveAcc > d.baseAcc;
  const showPt = d.techPassThroughRatio !== null || (d.isUniqueUnit && d.inherentPassThrough);
  const showGuidance = d.guidance !== null;

  if (showRange && d.blastAdd === 0 && !showPt && !d.isSubform && !showVolley) {
    groups.push({ prefix: '射程', valueText: `${fmtNum(d.effectiveRange)} 格`, tone: 'accent' });
  } else if (showRange && d.blastAdd === 0 && (d.volleyAdd > 0 || d.isSubform || d.isUniqueUnit || d.guidance !== null)) {
    groups.push({ prefix: '射程', valueText: `${fmtNum(d.effectiveRange)} 格`, tone: 'accent' });
  } else if (d.hasFriendlyFire && d.seRangeDelta > 0) {
    groups.push({ prefix: '射程', valueText: `${fmtNum(d.effectiveRange)} 格`, tone: 'accent' });
  }
  const hasRangeGroup = groups.some((g) => g.prefix === '射程');

  if (showVolley && groups.length < 4) {
    groups.push({ prefix: '齐射', valueText: `${fmtNum(d.effectiveVolley)} 发`, tone: 'accent' });
  }
  if (d.blastAdd > 0 && groups.length < 4) {
    groups.push({ prefix: '溅射半径', valueText: `${fmt2(d.effectiveBlast)} 格`, tone: 'accent' });
    if (groups.length < 4) groups.push({ prefix: '增幅', valueText: `+${fmt2(d.blastAdd)} 格`, tone: 'accent' });
  } else if (showBlast && groups.length < 4) {
    groups.push({ prefix: '溅射半径', valueText: `${fmt2(d.effectiveBlast)} 格`, tone: 'accent' });
  }
  if (d.volleyAdd > 0 && Math.abs(d.effectiveRof - d.baseRof) > 1e-6 && groups.length < 4) {
    groups.push({ prefix: '装填', valueText: `${fmt2(d.effectiveRof)} 秒`, tone: 'accent' });
  }
  if (showPt && groups.length < 4) {
    const ratio = d.techPassThroughRatio ?? d.inherentPassThroughRatio;
    if (ratio !== null) groups.push({ prefix: '直线穿透', valueText: fmtPct(ratio), tone: 'accent' });
    else groups.push({ prefix: '直线穿透', tone: 'accent' });
  }
  if (showAcc && groups.length < 4) {
    groups.push({ prefix: '命中', valueText: `${fmtNum(d.effectiveAcc)}%`, tone: 'accent' });
  }
  if (d.hasFriendlyFire && groups.length < 4) {
    groups.push({ prefix: '己方友伤', valueText: `${d.effectiveFriendlyFirePct}%`, tone: d.hasFriendlyFireReduction ? 'accent' : 'warn' });
  }
  if (d.unitId === 1923 && !d.canCutTrees && groups.length < 4) {
    groups.push({ prefix: '不可破林', tone: 'warn' });
  }
  if (showGuidance && groups.length < 4) {
    groups.push({
      prefix: d.guidance!.tracking ? (d.guidance!.speed ? '弹丸追踪并提速' : '弹丸追踪') : '弹丸提速',
      tone: 'accent',
    });
  }

  return {
    id: `u-${d.unitId}`,
    label: d.unitZh,
    groups: groups.slice(0, 4),
    prereqText: buildPrereqList(d, hasRangeGroup, d.blastAdd > 0, d.volleyAdd > 0, showAcc, showGuidance, d.techPassThroughRatio !== null),
  };
}

function buildMergedSplashRow(splashUnits: readonly BfChokeUnitDetail[]): BfChokeCardRow | null {
  if (splashUnits.length === 0) return null;
  const seenRadius = new Set<string>();
  const uniqueUnits: BfChokeUnitDetail[] = [];
  for (const u of splashUnits) {
    const key = fmt2(u.effectiveBlast);
    if (seenRadius.has(key)) continue;
    seenRadius.add(key);
    uniqueUnits.push(u);
  }
  const hasAnySe = uniqueUnits.some((u) => u.seEarlyCastle && u.seRangeDelta > 0);
  if (uniqueUnits.length === 1) {
    const u = uniqueUnits[0]!;
    const groups: BfChokeReadingGroup[] = [];
    if (u.seEarlyCastle && u.seRangeDelta > 0) {
      groups.push({ prefix: '射程', valueText: `${fmtNum(u.effectiveRange)} 格`, tone: 'accent' });
    }
    groups.push({ prefix: '溅射半径', valueText: `${fmt2(u.effectiveBlast)} 格`, tone: 'accent' });
    return {
      id: `splash-${u.unitId}`,
      label: u.unitZh,
      groups,
      prereqText: u.seEarlyCastle && u.seRangeDelta > 0 ? '需攻城技师（城堡起）' : '',
    };
  }
  return {
    id: 'splash-merged',
    label: '其他圆形溅射',
    groups: uniqueUnits.slice(0, 4).map((u) => ({
      prefix: u.unitZh,
      valueText: `${fmt2(u.effectiveBlast)} 格`,
      tone: 'accent' as const,
    })),
    prereqText: hasAnySe ? '需攻城技师（城堡起）' : '',
  };
}

export function getBfChokeFirepowerTitle(age: StrategyAge): string {
  if (age === 2) return '封建推进与远射';
  if (age === 3) return '城堡推进与远射';
  return '帝王推进与远射';
}

export function buildBfChokeHeroHeadlineSub(fp: BfChokeFirepowerResult): string {
  if (fp.age === 2) return '封建时代可用枪兵和步弓手守住窄口。';
  if (fp.age === 3) return `城堡可用${fp.access.pushText || fp.access.castleStarterZh}推进。`;
  const push = fp.access.pushParts.map((p) => p.replace(/穿透$/u, '')).join('、') || '轻投';
  const ranged = fp.access.rangedParts.map((p) => p.replace(/替代巨投$/u, '')).join('、') || '无额外远射攻城';
  return `帝王可用${push}推进，远射可用${ranged}。`;
}

/** 构造推进卡最多 4 条逻辑行（特殊单位优先，其余圆形溅射合并一行）。 */
export function buildBfChokeCardRows(fp: BfChokeFirepowerResult): readonly BfChokeCardRow[] {
  if (fp.age < 3) return [];
  const rows: BfChokeCardRow[] = [];
  const splashRow = buildMergedSplashRow(fp.circularSplashUnits);
  const maxSpecial = splashRow ? 3 : 4;
  for (const d of fp.specialUnits.slice(0, maxSpecial)) {
    rows.push(buildSpecialRow(d));
  }
  if (splashRow && rows.length < 4) rows.push(splashRow);
  return rows;
}

function unitRangeEvidence(d: BfChokeUnitDetail): string {
  if (d.seRangeDelta > 0 && d.uniqueRangeDelta > 0) {
    const seSingle = d.baseRange + d.seRangeDelta;
    const utSingle = d.baseRange + d.uniqueRangeDelta;
    if (Math.abs(d.seRangeDelta - d.uniqueRangeDelta) < 1e-9) {
      return `${d.unitZh}基础射程 ${fmtNum(d.baseRange)} 格，单研任一项为 ${fmtNum(seSingle)} 格，两项均研究后为 ${fmtNum(d.effectiveRange)} 格`;
    }
    const utLabel = d.uniqueRangeTechNames.join('、') || '独特科技';
    return `${d.unitZh}基础射程 ${fmtNum(d.baseRange)} 格，仅研攻城技师为 ${fmtNum(seSingle)} 格，仅研${utLabel}为 ${fmtNum(utSingle)} 格，两项均研究后为 ${fmtNum(d.effectiveRange)} 格`;
  }
  if (d.hasTeamRangeBonus && d.seRangeDelta > 0) {
    return `${d.unitZh}基础射程 ${fmtNum(d.baseRange)} 格，团队加成与攻城技师各加 ${fmtNum(d.seRangeDelta)} 格`;
  }
  if (d.uniqueRangeTechNames.length > 0 && d.seRangeDelta > 0) {
    return `${d.unitZh}基础射程 ${fmtNum(d.baseRange)} 格，攻城技师增加 ${fmtNum(d.seRangeDelta)} 格，${d.uniqueRangeTechNames.join('、')}增加 ${fmtNum(d.uniqueRangeDelta)} 格`;
  }
  if (d.effectiveRange > d.baseRange) {
    return `${d.unitZh}射程从 ${fmtNum(d.baseRange)} 格增至 ${fmtNum(d.effectiveRange)} 格`;
  }
  return `${d.unitZh}射程 ${fmtNum(d.effectiveRange)} 格`;
}

/** 生成 56 国帝王比较列特色短句、机制补语与依据句子（与卡面同源派生）。 */
export function buildBfChokeComparisonFirepowerText(fp: BfChokeFirepowerResult): BfChokeComparisonFirepowerText {
  const byId = (id: number) => fp.units.find((u) => u.unitId === id);
  const ev: string[] = [];
  const mech: string[] = [];
  let shortPhrase = '';

  const u588 = byId(588);
  const u1907 = byId(1907);
  const u1904 = byId(1904);
  const u36 = byId(36);
  const u1709 = byId(1709);
  const u1706 = byId(1706);
  const u542 = byId(542);
  const u1122 = byId(1122);
  const u1962 = byId(1962);
  const u1980 = byId(1980);
  const u1942 = byId(1942);
  const u492 = byId(492);
  const u1923 = byId(1923);
  const u1911 = byId(1911);
  const u331 = byId(331);
  const u5 = byId(5);
  const u1003 = byId(1003);
  const u1743 = byId(1743);

  const blastBoosted = fp.units.filter((u) => u.blastAdd > 0);
  if (u588 && u588.uniqueRangeDelta > 0) {
    shortPhrase = `重投射程 ${fmtNum(u588.effectiveRange)} 格`;
    mech.push(`${u588.seRangeDelta > 0 ? '攻城技师和' : ''}${u588.uniqueRangeTechNames.join('、')}均已研究`);
    let line = `${unitRangeEvidence(u588)}。`;
    if (u588.uniqueBuildingBonusMul && u588.uniqueBuildingBonusTechZh) {
      line += `${u588.uniqueBuildingBonusTechZh}还令攻城武器对建筑的攻击加成 ×${fmt2(u588.uniqueBuildingBonusMul)}。`;
    }
    ev.push(line);
  } else if (u1907 && u1907.uniqueRangeDelta > 0) {
    shortPhrase = `重火箭 ${fmtNum(u1907.effectiveRange)} 格，齐射 ${fmtNum(u1907.effectiveVolley)} 发`;
    mech.push(`${u1907.seRangeDelta > 0 ? '攻城技师和' : ''}${u1907.uniqueRangeTechNames.join('、')}均已研究`);
    ev.push(`${unitRangeEvidence(u1907)}。${u1907.volleyTechNames.join('、')}使齐射从 ${fmtNum(u1907.baseVolley)} 发增至 ${fmtNum(u1907.effectiveVolley)} 发，装填从 ${fmt2(u1907.baseRof)} 秒缩至 ${fmt2(u1907.effectiveRof)} 秒。`);
  } else if (u36 && u36.uniqueRangeDelta > 0) {
    shortPhrase = `手推炮射程 ${fmtNum(u36.effectiveRange)} 格`;
    mech.push(`已研究${u36.uniqueRangeTechNames.join('、')}`);
    ev.push(`${unitRangeEvidence(u36)}。`);
  } else if (u542 && u542.hasTeamRangeBonus && u542.volleyAdd > 0) {
    shortPhrase = `重弩炮 ${fmtNum(u542.effectiveRange)} 格，双发穿透`;
    mech.push(`本方团队加成，已研究${u542.seRangeDelta > 0 ? '攻城技师和' : ''}${u542.volleyTechNames.join('、')}`);
    const extra = u1122 ? `精锐重弩战象射程由 ${fmtNum(u1122.baseRange)} 格增至 ${fmtNum(u1122.effectiveRange)} 格。` : '';
    ev.push(`${unitRangeEvidence(u542)}。${extra}${u542.volleyTechNames.join('、')}使二者每次从 ${fmtNum(u542.baseVolley)} 发增至 ${fmtNum(u542.effectiveVolley)} 发，均可直线穿透。${fp.hasBallistaElephantCastle ? '重弩战象是城堡时代唯一可破林的单位。' : ''}`);
  } else if (u1962 && u1980 && u1962.volleyAdd > 0) {
    shortPhrase = `战车集火 ${fmtNum(u1962.effectiveVolley)} 发，掩护 ${fmtNum(u1980.effectiveVolley)} 发`;
    mech.push(`已研究${u1962.volleyTechNames.join('、')}${u1962.seRangeDelta > 0 ? '和攻城技师' : ''}`);
    const arb = u492 && u492.volleyAdd > 0 ? `，劲弩手从 ${fmtNum(u492.baseVolley)} 发增至 ${fmtNum(u492.effectiveVolley)} 发` : '';
    const treb = u1942 && u1942.seRangeDelta > 0 ? `，牵引抛石机从 ${fmtNum(u1942.baseRange)} 格增至 ${fmtNum(u1942.effectiveRange)} 格` : '';
    ev.push(`${u1962.volleyTechNames.join('、')}使战车集火从 ${fmtNum(u1962.baseVolley)} 发增至 ${fmtNum(u1962.effectiveVolley)} 发穿透箭，掩护从 ${fmtNum(u1980.baseVolley)} 发增至 ${fmtNum(u1980.effectiveVolley)} 发散射箭${arb}。攻城技师使战车射程从 ${fmtNum(u1962.baseRange)} 格增至 ${fmtNum(u1962.effectiveRange)} 格${treb}。`);
  } else if (u1942 && u1942.volleyAdd > 0) {
    shortPhrase = `牵引抛石机 ${fmtNum(u1942.effectiveRange)} 格，齐射 ${fmtNum(u1942.effectiveVolley)} 发`;
    mech.push(`已研究${u1942.volleyTechNames.join('、')}${u1942.seRangeDelta > 0 ? '' : '，无攻城技师'}`);
    ev.push(`牵引抛石机射程 ${fmtNum(u1942.effectiveRange)} 格，${u1942.volleyTechNames.join('、')}使齐射从 ${fmtNum(u1942.baseVolley)} 发增至 ${fmtNum(u1942.effectiveVolley)} 发。副弹单发伤害未核实。`);
  } else if (u1923) {
    shortPhrase = `骆驼投石机 ${fmtNum(u1923.effectiveRange)} 格，${u1923.canCutTrees ? '可破林' : '不可破林'}`;
    if (u1923.seRangeDelta > 0) mech.push('已研究攻城技师');
    const hrcTxt = u1907 ? `重型火箭推车射程从 ${fmtNum(u1907.baseRange)} 格增至 ${fmtNum(u1907.effectiveRange)} 格，齐射 ${fmtNum(u1907.effectiveVolley)} 发，${u1907.canCutTrees ? '可破林' : '不可破林'}。` : '';
    ev.push(`${unitRangeEvidence(u1923)}，溅射半径 ${fmt2(u1923.effectiveBlast)} 格，${u1923.canCutTrees ? '能破林' : '不能破林'}。${hrcTxt}灼烧持续伤害未计入。`);
  } else if (u1911) {
    shortPhrase = `掷弹兵 ${fmtNum(u1911.effectiveRange)} 格，己方友伤 ${u1911.effectiveFriendlyFirePct}%`;
    mech.push(`${u1911.seRangeDelta > 0 ? `已研究攻城技师${u1911.seEarlyCastle ? '（城堡起）' : ''}` : ''}${u1911.hasFriendlyFireReduction ? '，己方友伤减半' : ''}`);
    const castleHrc = u1904 ? `城堡时代火箭推车射程从 ${fmtNum(u1904.baseRange)} 格增至 ${fmtNum(u1904.effectiveRange)} 格。` : '';
    ev.push(`掷弹兵从城堡时代起可用，无精锐升级。${unitRangeEvidence(u1911)}，溅射半径 ${fmt2(u1911.effectiveBlast)} 格，会误伤友军。文明加成使己方友伤从 ${u1911.baseFriendlyFirePct}% 减至 ${u1911.effectiveFriendlyFirePct}%。${castleHrc}霹雳炸弹的陆军爆炸效果未计入。`);
  } else if (u1706 && u1709) {
    shortPhrase = `精锐胡斯派战车 ${fmtNum(u1706.effectiveRange)} 格，齐射 ${fmtNum(u1706.effectiveVolley)} 发`;
    mech.push(`${u1706.seRangeDelta > 0 ? '已研究攻城技师，' : ''}手推炮已升级为榴弹炮`);
    ev.push(`胡斯派战车与精锐均齐射 ${fmtNum(u1706.effectiveVolley)} 发，精锐射程从 ${fmtNum(u1706.baseRange)} 格增至 ${fmtNum(u1706.effectiveRange)} 格。榴弹炮溅射半径 ${fmt2(u1709.effectiveBlast)} 格。`);
  } else if (blastBoosted.length > 0 && u588) {
    const first = blastBoosted[0]!;
    shortPhrase = `${first.blastTechNames.join('、')}使半径 +${fmt2(first.blastAdd)} 格`;
    mech.push(`帝王时代在${first.blastBuildingZh}研究${first.blastTechNames.join('、')}`);
    ev.push(`${blastBoosted.map((u) => `${u.unitZh}溅射半径从 ${fmt2(u.baseBlast)} 格增至 ${fmt2(u.effectiveBlast)} 格`).join('，')}。`);
  } else if (u331 && u331.blastAdd > 0) {
    shortPhrase = `巨投半径 ${fmt2(u331.effectiveBlast)} 格，命中 ${fmtNum(u331.effectiveAcc)}%`;
    mech.push(`已研究${u331.blastTechNames.join('、')}`);
    ev.push(`巨型投石机获得 ${fmt2(u331.effectiveBlast)} 格溅射半径，命中率从 ${fmtNum(u331.baseAcc)}% 提升至 ${fmtNum(u331.effectiveAcc)}%。`);
  } else if (u331 && u331.uniqueRangeDelta > 0) {
    shortPhrase = `巨投射程 ${fmtNum(u331.effectiveRange)} 格`;
    mech.push(`已研究${u331.seRangeDelta > 0 ? '攻城技师和' : ''}${u331.uniqueRangeTechNames.join('、')}`);
    ev.push(`${unitRangeEvidence(u331)}。`);
  } else if (u5 && u5.uniqueRangeDelta > 0) {
    shortPhrase = `火枪手射程 ${fmtNum(u5.effectiveRange)} 格`;
    mech.push(`已研究${u5.uniqueRangeTechNames.join('、')}`);
    ev.push(`${unitRangeEvidence(u5)}。`);
  } else if (u1003 && u1003.guidance) {
    shortPhrase = `精锐风琴炮 ${fmtNum(u1003.effectiveRange)} 格，齐射 ${fmtNum(u1003.effectiveVolley)} 发`;
    mech.push(`已研究${u1003.seRangeDelta > 0 ? '攻城技师和' : ''}${u1003.guidance.techZh}`);
    ev.push(`风琴炮从城堡时代的 5 发升级为精锐的 ${fmtNum(u1003.effectiveVolley)} 发。${unitRangeEvidence(u1003)}。${u1003.guidance.techZh}让适用的火药弹丸追踪目标并提速。`);
  } else if (u5 && u5.techPassThroughRatio !== null) {
    shortPhrase = `火枪手穿透 ${fmtPct(u5.techPassThroughRatio)}，命中 ${fmtNum(u5.effectiveAcc)}%`;
    mech.push(`已研究${u5.passThroughTechZh ?? ''}`);
    ev.push(`火枪手获得 ${fmtPct(u5.techPassThroughRatio)} 穿透伤害，命中率从 ${fmtNum(u5.baseAcc)}% 提升至 ${fmtNum(u5.effectiveAcc)}%。`);
  } else if (u1743 && u1743.inherentPassThroughRatio !== null) {
    shortPhrase = `飞轮刃直线穿透 ${fmtPct(u1743.inherentPassThroughRatio)}`;
    mech.push('飞轮刃投掷手的固有特性');
    ev.push(`城堡时代的飞轮刃投掷手和帝王时代的精锐均有 ${fmtPct(u1743.inherentPassThroughRatio)} 直线穿透伤害。`);
  }

  return {
    shortPhrase,
    mechanismNote: mech.filter(Boolean).join('；'),
    evidenceSentences: ev,
  };
}
