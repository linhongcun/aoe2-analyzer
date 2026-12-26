/** 文明/团队加成的效果说明：计算覆盖、中英原文、适用时代、数值示例、作用对象与原始记录；详情页与文明页弹窗共用 */
import { useCallback, useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { civByEn, coreCache, loadCore, type Core } from '../../data';
import { bonusLevel, bonusUsage, LEVEL_ZH, showEcoSourceTag, type BonusLevel, type BonusUsageLine } from '../../domain/bonusUsage';
import { bonusAffects, bonusExample, bonusUnavailableTechs, buildTechByEn, type CivBonusEnt } from '../../domain/civBonus';
import { ecoText } from '../../domain/datEffects';
import { collapse } from '../../domain/family';
import { linkify } from '../../domain/linker';
import { AGE_ZH } from '../../domain/ratings';
import type { Building, Unit } from '../../domain/types';
import { handleDynamicImportError } from '../utils/chunkRecoveryBrowser';
import { BuildingLink, UnitLinks } from './art';
import { BonusExampleSection, RelicConditionCallout } from './BonusConditionBlocks';
import { BonusAffectList, BonusRawEvidenceEntry } from './BonusTechAffects';
import { DetailSource } from './DetailBlocks';
import { BonusText } from './BonusText';
import { Icon } from './Icon';
import { NumWrappedText, SplitNumText } from './widgets';

export { BonusText };

const SRC_TAG: Record<string, [string, string]> = {
  dat: ['ok', '数值来自游戏数据'],
  manual: ['txt', '数值为本站手工规则（游戏数据缺少该项）'],
  eco: ['txt', '游戏数据含原始记录（未计入计算）'],
  text: ['txt', '游戏数据无对应记录'],
};
const LEVEL_CLASS: Record<BonusLevel, string> = { all: 'ok', part: 'part', none: 'txt' };
const USAGE_ICON = { true: 'check', false: 'x', null: 'circle-help' } as const;
const USAGE_LABEL = { true: '已计入', false: '未计入', null: '未核实' } as const;
const USAGE_TONE = { true: 'ok', false: 'txt', null: 'part' } as const;
const USAGE_NUM_ATOM = String.raw`[+-]?\d+(?:\.\d+)?`;
const USAGE_NUM_PART = String.raw`(?:\d+v\d+|${USAGE_NUM_ATOM})(?:\s*\/\s*${USAGE_NUM_ATOM}|\s*[–—]\s*${USAGE_NUM_ATOM})*`;
const USAGE_NUM_RE = new RegExp(
  `(${USAGE_NUM_PART}(?:\\s*(?:%|项|个?村民|人口|[个套]模板|套开局|件|座|倍|秒|分钟|食物|木材|黄金|石头|石料|资源|生命值|攻击力|护甲|射程|视野|格))?)`,
  'g',
);
const ageTxt = (a: number[]) => a.map((x) => AGE_ZH[x]!.slice(0, 2)).join('/');

function useCoreResource() {
  const [state, setState] = useState<{ data: Core | null; pending: boolean; error: boolean }>(() => ({
    data: coreCache,
    pending: !coreCache,
    error: false,
  }));
  const [attempt, setAttempt] = useState(0);
  const generation = useRef(0);

  useEffect(() => {
    if (state.data) return;
    let active = true;
    const ticket = ++generation.current;
    void loadCore().then(
      (data) => {
        if (active && generation.current === ticket) setState({ data, pending: false, error: false });
      },
      (error: unknown) => {
        handleDynamicImportError(
          error,
          () => {
            if (active && generation.current === ticket) setState({ data: null, pending: false, error: true });
          },
          { manual: attempt > 0, shouldProceed: () => active && generation.current === ticket },
        );
      },
    );
    return () => {
      active = false;
    };
  }, [attempt, state.data]);

  const retry = useCallback(() => {
    generation.current += 1;
    setState({ data: null, pending: true, error: false });
    setAttempt((n) => n + 1);
  }, []);

  return { ...state, retry };
}

/** 仅对真正相关的加成渲染措辞说明：非移动速率/效率 46 条，科技效果放大 4 条。 */
export function bonusWordingKind(zh: string): 'rate' | 'tech' | null {
  if (/科技效率|升级效果翻倍|升级效果加倍|血统和篷车的效果/u.test(zh)) return 'tech';
  if (/速度|效率/u.test(zh.replace(/移动速度/gu, ''))) return 'rate';
  return null;
}

function BonusWording({ kind, resetKey }: { kind: 'rate' | 'tech'; resetKey: string }) {
  const tech = kind === 'tech';
  return (
    <details className="bonus-wording" key={`${resetKey}-wording`}>
      <summary>
        <span className="bonus-wording-title">
          <Icon name={tech ? 'flask-conical' : 'info'} className="ic" />
          {tech ? '措辞说明 · 科技效果更强' : '措辞说明 · 速率与耗时'}
        </span>
        <Icon name="chevron-down" className="ic bonus-wording-caret" />
      </summary>
      <div className="bonus-wording-body">
        {tech ? (
          <p>放大的是这项科技带来的增量。单位原有的属性值不随之放大，适用范围以本文明的科技说明为准。</p>
        ) : (
          <p>
            完成同样的工作，新耗时为 <span className="num nw">原耗时 ÷（1 + 速率增幅）</span>。例如，速率提高 <span className="num nw">25%</span>，耗时减少{' '}
            <span className="num nw">20%</span>。
          </p>
        )}
      </div>
    </details>
  );
}

export function BonusTags({
  b,
  includeTeam = true,
  includeFresh = true,
  includeLevel = true,
}: {
  b: CivBonusEnt;
  includeTeam?: boolean;
  includeFresh?: boolean;
  includeLevel?: boolean;
}) {
  const lv = bonusLevel(b);
  const src = SRC_TAG[b.src] && showEcoSourceTag(b) ? SRC_TAG[b.src] : undefined;
  return (
    <>
      {includeTeam && b.team && <span className="tag team">团队加成 · 1v1 本方常驻</span>}
      {b.cats.map((c) => (
        <span key={c} className="tag">
          {c}
        </span>
      ))}
      {b.ages && <span className="tag">{ageTxt(b.ages)}时代</span>}
      {includeLevel && <span className={'tag ' + LEVEL_CLASS[lv]}>{LEVEL_ZH[lv]}</span>}
      {src && <span className={'tag ' + src[0]}>{src[1]}</span>}
      {includeFresh && b.fresh === false && <span className="tag txt">游戏说明文字与游戏数据数值不一致（以游戏数据为准）</span>}
    </>
  );
}

function SourceFactTags({ b }: { b: CivBonusEnt }) {
  const src = SRC_TAG[b.src] && showEcoSourceTag(b) ? SRC_TAG[b.src] : undefined;
  return (
    <>
      {b.cats.map((c) => (
        <span key={c} className="tag">
          {c}
        </span>
      ))}
      {b.ages && <span className="tag">{ageTxt(b.ages)}时代</span>}
      {src && <span className={'tag ' + src[0]}>{src[1]}</span>}
    </>
  );
}

export type UsageDisplayLine = Omit<BonusUsageLine, 'tool'> & { tool: string };

/** 工具行按已计入、未计入、未核实排序；同组内保留传入顺序，因此属性行先于经济行。 */
export function arrangeUsageLines(lines: readonly UsageDisplayLine[]): UsageDisplayLine[] {
  const rank = (on: boolean | null) => (on === true ? 0 : on === false ? 1 : 2);
  return lines
    .map((line, index) => ({ line, index }))
    .sort((a, b) => rank(a.line.on) - rank(b.line.on) || a.index - b.index)
    .map(({ line }) => line);
}

/** 已编码属性条的展示层工具覆盖行；不写入 bonusUsage 的经济对账集。 */
function propertyUsageLines(b: CivBonusEnt, ex: ReturnType<typeof bonusExample>): UsageDisplayLine[] {
  const out: UsageDisplayLine[] = [];
  const civ = encodeURIComponent(b.civ);
  if (b.unitFx.length > 0 || b.teamFx.length > 0 || b.techFx.length > 0 || b.relicFx) {
    out.push(
      { tool: 'simulator', name: '科技模拟器', on: true, note: '查看适用单位的属性变化。', href: `/simulator?civ=${civ}` },
      { tool: 'duel', name: '单位 PK', on: true, note: '在对战设置中选择对应文明和单位。', href: '/duel' },
    );
  }
  if (b.bldFx.length > 0 || b.teamBld.length > 0) {
    out.push({
      tool: 'building',
      name: '建筑详情模拟',
      on: true,
      note: '按文明和时代计算适用建筑的属性。',
      ...(ex?.kind === 'building' ? { href: `/building/${ex.id}?civ=${civ}` } : {}),
    });
  }
  return out;
}

function usageHref(b: CivBonusEnt, item: UsageDisplayLine): string | undefined {
  if (item.tool === 'sim') return `/sandbox?civ=${encodeURIComponent(b.civ)}`;
  if (item.tool === 'construction') return '/construction';
  return item.href;
}

function usageNote(item: UsageDisplayLine): string {
  const note = item.note.replace(/^(?:已计入|未计入)[:：；;]\s*/u, '');
  if (item.tool === 'sim' && item.on === true && note === '已计入') return '开局方案已包含这项加成。';
  return note;
}

function usageSubnote(item: UsageDisplayLine): string {
  if (item.tool === 'sim') return '只核对开局方案，自由推演取决于具体设置。';
  if (item.tool === 'gather') return '用于生产与费用、经济科技收益与单位采集时间估算。';
  return '';
}

function usageFootnote(b: CivBonusEnt): string {
  if (b.id === 'Sicilians-4')
    return '开局时首座城镇中心已建成；新城镇中心按实际施工形态计算。农田储量和续种未模拟，各工具沿用各自的计算口径。';
  if (b.id === 'Mayans-1') return '各资源产量与专职工作率配对后估算携带和往返；资源储量、耗尽和农田续种未模拟，各工具沿用各自的计算口径。';
  return '';
}

function BonusUsageList({ b, usage }: { b: CivBonusEnt; usage: readonly UsageDisplayLine[] }) {
  const footnote = usageFootnote(b);
  return (
    <>
      <ul>
        {usage.map((item) => {
          const key = String(item.on) as keyof typeof USAGE_ICON;
          const href = usageHref(b, item);
          const subnote = usageSubnote(item);
          return (
            <li key={`${item.tool}-${item.note}`} data-usage={item.tool} data-on={String(item.on)}>
              <span className="busage-tool">
                {href ? (
                  <Link className="ulink" to={href}>
                    {item.name}
                  </Link>
                ) : (
                  <span>{item.name}</span>
                )}
              </span>
              <span className={`tag busage-state ${USAGE_TONE[key]}`}>
                <Icon name={USAGE_ICON[key]} className={`ic busage-ic is-${key}`} />
                {USAGE_LABEL[key]}
              </span>
              <span className="busage-note">
                <SplitNumText text={usageNote(item)} pattern={USAGE_NUM_RE} />
                {subnote && (
                  <small className="busage-subnote">
                    <SplitNumText text={subnote} pattern={USAGE_NUM_RE} />
                  </small>
                )}
              </span>
            </li>
          );
        })}
      </ul>
      {footnote && (
        <p className="busage-footnote">
          <SplitNumText text={footnote} pattern={USAGE_NUM_RE} />
        </p>
      )}
    </>
  );
}

function CoverageIntro({ b, lv, hasPropertyLines }: { b: CivBonusEnt; lv: BonusLevel; hasPropertyLines: boolean }) {
  if (lv === 'none') {
    return b.team ? (
      <p className="bonus-coverage-lead">
        团队加成在 <span className="num nw">1v1</span> 中对本文明常驻生效。本站计算工具目前未计入。
      </p>
    ) : (
      <p className="bonus-coverage-lead">这条加成在游戏内生效，本站计算工具目前未计入。</p>
    );
  }
  if (b.team) {
    return (
      <p className="bonus-coverage-lead">
        团队加成在 <span className="num nw">1v1</span> 中对本文明常驻生效。
        {b.relicFx ? (
          <>
            按驻守圣物数量计算，范围为 <span className="num nw">0–{b.relicFx.maxRelics} 件</span>。
          </>
        ) : b.techFx.length > 0 ? (
          '研究对应科技后，适用单位获得加成。'
        ) : null}
      </p>
    );
  }
  if (b.relicFx) {
    return (
      <p className="bonus-coverage-lead">
        按驻守圣物数量计算，范围为 <span className="num nw">0–{b.relicFx.maxRelics} 件</span>。
      </p>
    );
  }
  if (b.techFx.length > 0) return <p className="bonus-coverage-lead">研究对应科技后，适用单位获得加成。</p>;
  if (hasPropertyLines) return <p className="bonus-coverage-lead">选择对应文明和生效时代后，工具会自动计算这项加成。</p>;
  return null;
}

function coverageBoundaryText(b: CivBonusEnt, lv: BonusLevel, hasMentions: boolean, rawCount: number, hasUsage: boolean): string {
  if (lv !== 'none') return b.ages ? '' : '生效时代以游戏原文为准。';
  let missing = '';
  if (hasUsage) {
    missing = hasMentions ? '' : '未收录结构化对象名单。';
  } else if (!hasMentions && rawCount === 0) {
    missing = '未收录结构化对象名单和原始效果记录。';
  } else if (hasMentions && rawCount === 0) {
    missing = '未收录原始效果记录。';
  } else if (!hasMentions && rawCount > 0) {
    missing = '未收录结构化对象名单。';
  }
  return `${missing}${b.ages ? '效果' : '生效时代'}以游戏原文为准。`;
}

function CoverageSection({
  b,
  lv,
  variant,
  usage,
  hasPropertyLines,
  hasMentions,
  rawCount,
}: {
  b: CivBonusEnt;
  lv: BonusLevel;
  variant: 'default' | 'evidence';
  usage: readonly UsageDisplayLine[];
  hasPropertyLines: boolean;
  hasMentions: boolean;
  rawCount: number;
}) {
  const boundary = coverageBoundaryText(b, lv, hasMentions, rawCount, usage.length > 0);
  return (
    <section className="bonus-detail-section bonus-coverage" data-coverage-level={lv}>
      <h4 className="bonus-coverage-title">
        <span>本站计算覆盖</span>
        {variant === 'evidence' && <span className={'tag ' + LEVEL_CLASS[lv]}>{LEVEL_ZH[lv]}</span>}
      </h4>
      <CoverageIntro b={b} lv={lv} hasPropertyLines={hasPropertyLines} />
      {usage.length > 0 && (
        <div className="note busage">
          <BonusUsageList b={b} usage={usage} />
        </div>
      )}
      {boundary && <p className="note bonus-coverage-boundary">{boundary}</p>}
    </section>
  );
}

type CoreData = Core;

function EcoItemsList({ items, core }: { items: CivBonusEnt['eco']; core: CoreData }) {
  const nameOf = (id: number) => core.unitById[id]?.zh ?? core.buildingById[id]?.zh;
  return (
    <ul>
      {items.map((x, i) => (
        <li key={i}>{ecoText(x, nameOf)}</li>
      ))}
    </ul>
  );
}

function EvidenceSource({ b }: { b: CivBonusEnt }) {
  return (
    <section className="bonus-detail-section bonus-source-original">
      <h4>来源与原文</h4>
      {b.en && (
        <p className="note">
          <NumWrappedText text={b.en} />
        </p>
      )}
      <p className="bonus-source-tags">
        <SourceFactTags b={b} />
      </p>
      {b.fresh === false && (
        <div className="civ-bonus-dialog-warning">
          <strong>游戏说明文字与游戏数据数值不一致（以游戏数据为准）</strong>
          <p>保留两边的原记录；本工具沿用现有回退规则，不以本弹层重新裁定游戏数值。</p>
        </div>
      )}
    </section>
  );
}

export default function BonusBody({ b, compact, head = true }: { b: CivBonusEnt; compact?: boolean; head?: boolean }) {
  const coreState = useCoreResource();
  const titleRef = useRef<HTMLHeadingElement>(null);
  if (coreState.error) {
    return (
      <div className="bonusbody">
        <div className="bonus-load-error" role="alert">
          <h4 ref={titleRef} tabIndex={-1}>
            这条加成的明细读取失败。
          </h4>
          <p>上方中英文原文仍可阅读，也可以重试加载作用对象、数值示例与逐工具计入情况。</p>
          <button
            type="button"
            className="ds-cta-secondary"
            onClick={() => {
              titleRef.current?.focus({ preventScroll: true });
              coreState.retry();
            }}
          >
            重试读取明细
          </button>
        </div>
      </div>
    );
  }
  if (!coreState.data) {
    return (
      <p className="note bonus-loading" role="status">
        正在加载这条加成的明细…
      </p>
    );
  }
  return <BonusBodyContent b={b} core={coreState.data} compact={compact} head={head} />;
}

export function BonusBodyContent({
  b,
  core,
  compact,
  head = true,
  variant = 'default',
}: {
  b: CivBonusEnt;
  core: CoreData;
  compact?: boolean;
  head?: boolean;
  variant?: 'default' | 'evidence';
}) {
  const lv = bonusLevel(b);
  const groups = bonusAffects(b, core.units, core.buildings, true, core.techs);
  const unavailTechs = bonusUnavailableTechs(b, core.techs);
  const techByEn = buildTechByEn(core.techs);
  const ex = bonusExample(b, core.units, core.buildings, b.civ === 'Franks' && b.idx === 2 ? 'Paladin' : undefined, core.techs);
  const exampleAge = ex ? (ex.kind === 'unit' ? core.unitById[ex.id]?.age : ex.kind === 'building' ? core.buildingById[ex.id]?.age : undefined) : undefined;
  const propertyLines = propertyUsageLines(b, ex);
  const usage = arrangeUsageLines([...propertyLines, ...bonusUsage(b)]);
  const mentions = !b.encoded
    ? linkify(b.zh, core.linker).flatMap((s) => (s.href !== undefined && (s.kind === 'unit' || s.kind === 'building') ? [{ kind: s.kind, href: s.href }] : []))
    : [];
  const mu = mentions
    .filter((s) => s.kind === 'unit')
    .map((s) => core.unitById[+s.href.replace(/\D/g, '')])
    .filter((u): u is Unit => !!u);
  const seenBuildings = new Set<number>();
  const mb: Building[] = [];
  for (const s of mentions.filter((x) => x.kind === 'building')) {
    const id = +s.href.replace(/\D/g, '');
    const building = core.buildingById[id];
    if (building && !seenBuildings.has(id)) {
      seenBuildings.add(id);
      mb.push(building);
    }
  }
  const hasMentions = !b.encoded && mu.length + mb.length > 0;
  const hasUnownedMention = !b.team && (mu.some((u) => !u.civs.includes(b.civ)) || mb.some((x) => !x.civs.includes(b.civ)));
  const mentionNote = hasUnownedMention
    ? '根据说明文字推断，仅列出说明中提及的词条（含本文明不可建造或训练的对象），非结构化作用名单。'
    : '根据说明文字推断，非结构化对象名单。';
  const rawCount = b.dat.length + (b.eco.length ? 1 : 0);
  const mentionChips = hasMentions && (
    <div className="uchips" data-t="bonus-mention-chips">
      <UnitLinks list={collapse(mu, core.fam)} />
      {mb.map((x) => (
        <BuildingLink key={x.id} b={x} />
      ))}
    </div>
  );
  const showObjectSection = groups.length > 0 || hasMentions;
  const objectTitle = groups.length > 0 ? `作用对象（${b.team ? '所有拥有该对象的文明' : `${civByEn(b.civ)?.zh} 拥有的`}）` : '相关词条（说明推断）';
  const wording = bonusWordingKind(b.zh);

  return (
    <div className={'bonusbody' + (compact ? ' compact' : '') + (variant === 'evidence' ? ' bonusbody-evidence' : '')}>
      {head && (
        <>
          <p className="bz">
            <BonusText b={b} />
          </p>
          <p className="note">{b.en ? <NumWrappedText text={b.en} /> : ''}</p>
          <p>
            <BonusTags b={b} />
          </p>
        </>
      )}
      <CoverageSection
        b={b}
        lv={lv}
        variant={variant}
        usage={usage}
        hasPropertyLines={propertyLines.length > 0}
        hasMentions={hasMentions}
        rawCount={rawCount}
      />
      {showObjectSection && (
        <section className="bonus-detail-section bonus-objects">
          <h4>{objectTitle}</h4>
          {groups.length > 0 && <BonusAffectList b={b} core={core} groups={groups} unavailTechs={unavailTechs} />}
          {hasMentions && (
            <>
              <p className="note">{mentionNote}</p>
              {mentionChips}
            </>
          )}
        </section>
      )}
      {b.relicFx && <RelicConditionCallout relicFx={b.relicFx} />}
      {ex && <BonusExampleSection b={b} ex={ex} variant={variant} entityAge={exampleAge} />}
      {variant === 'evidence' && <EvidenceSource b={b} />}
      {rawCount > 0 && (
        <section className="bonus-detail-section bonus-raw-section">
          <details className="datfx" key={`${b.id}-raw`}>
            <summary>
              <span>
                游戏数据原始效果（<span className="num nw">{rawCount}</span> 条）
              </span>
              <Icon name="chevron-down" className="ic datfx-caret" />
            </summary>
            {b.dat.map((entry, index) => (
              <BonusRawEvidenceEntry key={`${entry.tech}-${index}`} b={b} core={core} entry={entry} techByEn={techByEn} />
            ))}
            {b.eco.length > 0 && (
              <section className="bonus-raw-team-eco">
                <h5>团队加成原始记录</h5>
                <EcoItemsList items={b.eco} core={core} />
              </section>
            )}
          </details>
        </section>
      )}
      {wording && <BonusWording kind={wording} resetKey={b.id} />}
      {variant === 'default' && <DetailSource note={null} />}
    </div>
  );
}
