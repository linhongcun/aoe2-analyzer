/** 文明/团队加成的效果说明：中英原文、适用时代、数值示例（之前→之后）、作用对象（与模拟器同一判定） */
import { useCallback, useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { civByEn, coreCache, loadCore, type Core } from '../../data';
import { bonusLevel, bonusUsage, LEVEL_ZH, showEcoSourceTag, type BonusLevel } from '../../domain/bonusUsage';
import {
  bonusAffects, bonusExample, bonusUnavailableTechs, buildTechByEn, datEntryUnavailableTechs, type CivBonusEnt,
} from '../../domain/civBonus';
import { ecoText } from '../../domain/datEffects';
import { collapse } from '../../domain/family';
import { linkify } from '../../domain/linker';
import { AGE_ZH } from '../../domain/ratings';
import type { Unit } from '../../domain/types';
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
  eco: ['ok', '游戏数据含经济/费用效果（仅文字展示）'],
  text: ['txt', '游戏数据无对应记录'],
};
const LEVEL_CLASS: Record<BonusLevel, string> = { all: 'ok', part: 'part', none: 'txt' };
const LEVEL_SUMMARY: Record<BonusLevel, string> = {
  all: '已有可计算的效果，具体范围以工具说明为准。',
  part: '仅部分工具计入，请查看下方明细。',
  none: '暂无已计入的记录，游戏中仍可能生效。',
};
const USAGE_ICON = { true: 'check', false: 'x', null: 'circle-help' } as const;
const USAGE_LABEL = { true: '已计入', false: '未计入', null: '未核实' } as const;
const USAGE_TONE = { true: 'ok', false: 'txt', null: 'part' } as const;
const USAGE_NUM_RE = /([+-]?\d+(?:\/\d+)*(?:\.\d+)?\s*(?:%|项|个?村民|人口|[个套]模板|套开局))/g;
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

function BonusWording() {
  return (
    <aside className="bonus-wording" aria-label="措辞说明">
      <h5><Icon name="info" className="ic" />措辞说明</h5>
      <ul>
        <li>
          <strong>速率与耗时：</strong>工作/训练速率提高按「原耗时 ÷ (1 + 增幅)」换算（例：速率 <span className="num nw">+25%</span> 约省时{' '}
          <span className="num nw">20%</span>，并非直接减 <span className="num nw">25%</span>），实际效果以固定数据为准。
        </li>
        <li><strong>科技效果更强：</strong>指放大该科技本身提供的增量，而非直接乘在单位最终总属性上，适用范围以对应文明数据为准。</li>
      </ul>
    </aside>
  );
}

export function BonusTags({ b, includeTeam = true, includeFresh = true }: { b: CivBonusEnt; includeTeam?: boolean; includeFresh?: boolean }) {
  const lv = bonusLevel(b);
  const src = SRC_TAG[b.src] && showEcoSourceTag(b) ? SRC_TAG[b.src] : undefined;
  return (
    <>
      {includeTeam && b.team && <span className="tag team">团队加成 · 1v1 本方常驻</span>}
      {b.cats.map((c) => <span key={c} className="tag">{c}</span>)}
      {b.ages && <span className="tag">{ageTxt(b.ages)}时代</span>}
      <span className={'tag ' + LEVEL_CLASS[lv]}>{LEVEL_ZH[lv]}</span>
      {src && <span className={'tag ' + src[0]}>{src[1]}</span>}
      {includeFresh && b.fresh === false && <span className="tag txt">游戏说明文字与游戏数据数值不一致（以游戏数据为准）</span>}
    </>
  );
}

function usageFootnote(b: CivBonusEnt): string {
  if (b.id === 'Sicilians-4')
    return '普通开局已有首座城镇中心，施工加成从起点计入；新城镇中心按实际施工形态计算。农田储量和续种未模拟，各工具沿用各自的计算口径。';
  if (b.id === 'Mayans-1') return '开局按连续采集估算，资源储量和耗尽未模拟；其它工具沿用各自的计算口径。';
  if (!b.encoded) return `单位模拟器属性面板不计算经济/费用类效果${b.dat.length + b.eco.length > 0 ? '，结构化数值见下方「游戏数据原始效果」' : ''}。`;
  return b.eco.length > 0 || b.dat.some((e) => e.eco.length > 0)
    ? '已编码的单位/建筑属性计入模拟器；经济/费用类效果不进模拟器属性面板，结构化数值见下方「游戏数据原始效果」。'
    : '已编码的单位/建筑属性计入模拟器；以上列出其他工具的计入情况，各工具沿用各自的计算口径。';
}

function BonusUsageList({ b, usage }: { b: CivBonusEnt; usage: ReturnType<typeof bonusUsage> }) {
  return (
    <>
      {b.team && usage.every((item) => item.on === false) && <p>各工具均未计入本条团队加成，逐项如下。</p>}
      <ul>
        {usage.map((item) => {
          const key = String(item.on) as keyof typeof USAGE_ICON;
          return (
            <li key={item.tool} data-usage={item.tool} data-on={String(item.on)}>
              <Icon name={USAGE_ICON[key]} className={'ic' + (item.on === false ? ' warn' : '')} />
              <span className={`tag busage-state ${USAGE_TONE[key]}`}>{USAGE_LABEL[key]}</span>
              <b>{item.href ? <Link className="ulink" to={item.href}>{item.name}</Link> : item.name}</b>：
              <SplitNumText text={item.note} pattern={USAGE_NUM_RE} />
            </li>
          );
        })}
      </ul>
      <p>{usageFootnote(b)}</p>
    </>
  );
}

function TextOnlyWarning({ b }: { b: CivBonusEnt }) {
  return (
    <p className="note">
      <Icon name="triangle-alert" className="ic warn" />
      仅文本，未计入数值：
      {b.src === 'eco'
        ? '经济/费用类效果，结构化数值见下方「游戏数据原始效果」；模拟器属性面板不计算。'
        : b.cats.includes('经济') || b.cats.includes('费用')
          ? '这是经济/费用类效果（采集、造价、研究等），以游戏原文为准，模拟器不计算。'
          : '该效果尚未编码进模拟器，以游戏原文为准。'}
    </p>
  );
}

type CoreData = Core;

function EcoItemsList({ items, core }: { items: CivBonusEnt['eco']; core: CoreData }) {
  const nameOf = (id: number) => core.unitById[id]?.zh ?? core.buildingById[id]?.zh;
  return <ul>{items.map((x, i) => <li key={i}>{ecoText(x, nameOf)}</li>)}</ul>;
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
          <p>上方中英文原文与计入标签仍可阅读，也可以重试加载作用对象与数值示例。</p>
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
  b, core, compact, head = true, variant = 'default',
}: {
  b: CivBonusEnt; core: CoreData; compact?: boolean; head?: boolean; variant?: 'default' | 'evidence';
}) {
  const lv = bonusLevel(b);
  const groups = bonusAffects(b, core.units, core.buildings, true, core.techs);
  const unavailTechs = bonusUnavailableTechs(b, core.techs);
  const techByEn = buildTechByEn(core.techs);
  const usage = bonusUsage(b);
  const ex = bonusExample(b, core.units, core.buildings, b.civ === 'Franks' && b.idx === 2 ? 'Paladin' : undefined, core.techs);
  const exampleAge = ex ? (ex.kind === 'unit' ? core.unitById[ex.id]?.age : core.buildingById[ex.id]?.age) : undefined;
  const mentions = !b.encoded
    ? linkify(b.zh, core.linker).flatMap((s) => (s.href !== undefined && (s.kind === 'unit' || s.kind === 'building') ? [{ kind: s.kind, href: s.href }] : []))
    : [];
  const mu = mentions.filter((s) => s.kind === 'unit').map((s) => core.unitById[+s.href.replace(/\D/g, '')]).filter((u): u is Unit => !!u);
  const mb = mentions.filter((s) => s.kind === 'building').map((s) => core.buildingById[+s.href.replace(/\D/g, '')]!).filter(Boolean);
  const hasMentions = !b.encoded && mu.length + mb.length > 0;
  const hasUnownedMention = !b.team && (mu.some((u) => !u.civs.includes(b.civ)) || mb.some((x) => !x.civs.includes(b.civ)));
  const mentionNote = hasUnownedMention
    ? '根据说明文字推断，仅列出说明中提及的词条（含本文明不可建造或训练的对象），非结构化作用名单。'
    : '根据说明文字推断，非结构化对象名单。';
  const rawCount = b.dat.length + (b.eco.length ? 1 : 0);
  const mentionChips = hasMentions && (
    <div className="uchips">
      <UnitLinks list={collapse(mu, core.fam)} />
      {mb.map((x) => <BuildingLink key={x.id} b={x} />)}
    </div>
  );

  if (variant === 'evidence') {
    return (
      <div className={'bonusbody' + (compact ? ' compact' : '')}>
        <section className="bonus-evidence-section bonus-scope-box">
          <h4>计入范围</h4>
          <p className="bonus-scope-line">
            <span className={'tag ' + LEVEL_CLASS[lv]}>{LEVEL_ZH[lv]}</span>
            <span>{LEVEL_SUMMARY[lv]}</span>
          </p>
          {!b.ages && <p className="note">生效时代请以游戏原文为准。</p>}
        </section>
        <section className="bonus-evidence-section">
          <h4>作用对象</h4>
          <BonusAffectList b={b} core={core} groups={groups} unavailTechs={unavailTechs} />
          {hasMentions && <p className="note">{mentionNote}</p>}
          {!groups.length && !mu.length && !mb.length && <p className="note">暂无结构化对象明细。请参照上方游戏原文。</p>}
          {mentionChips}
        </section>
        {b.relicFx && <RelicConditionCallout relicFx={b.relicFx} />}
        {ex && <BonusExampleSection b={b} ex={ex} variant="evidence" entityAge={exampleAge} />}
        <section className="bonus-evidence-section">
          <h4>本站工具计入情况</h4>
          {usage.length ? (
            <div className="note busage">
              <BonusUsageList b={b} usage={usage} />
            </div>
          ) : (
            <p className="note">暂无逐工具明细，请以各工具的实际说明为准。</p>
          )}
          {!b.encoded && !usage.length && <TextOnlyWarning b={b} />}
        </section>
        <section className="bonus-evidence-section">
          <h4>来源与原文</h4>
          <p className="note">{b.en ? <NumWrappedText text={b.en} /> : '暂无英文说明。'}</p>
          <p><BonusTags b={b} includeTeam={false} includeFresh={false} /></p>
          {b.fresh === false && (
            <div className="civ-bonus-dialog-warning">
              <strong>游戏说明文字与游戏数据数值不一致（以游戏数据为准）</strong>
              <p>保留两边的原记录；本工具沿用现有回退规则，不以本弹层重新裁定游戏数值。</p>
            </div>
          )}
        </section>
        <section className="bonus-evidence-section">
          <h4>游戏数据原始效果</h4>
          {rawCount > 0 ? (
            <details className="datfx">
              <summary>展开原始记录（<span className="num nw">{rawCount} 条</span>）</summary>
              {b.dat.map((entry) => <BonusRawEvidenceEntry key={entry.tech} b={b} core={core} entry={entry} techByEn={techByEn} />)}
              {b.eco.length > 0 && <section><h5>团队加成经济项</h5><EcoItemsList items={b.eco} core={core} /></section>}
            </details>
          ) : (
            <p className="note">暂无本条对应的原始数据记录；英文说明仍可阅读。</p>
          )}
        </section>
        <BonusWording />
      </div>
    );
  }

  return (
    <div className={'bonusbody' + (compact ? ' compact' : '')}>
      {head && (
        <>
          <p className="bz"><BonusText b={b} /></p>
          <p className="note">{b.en ? <NumWrappedText text={b.en} /> : ''}</p>
          <p><BonusTags b={b} /></p>
        </>
      )}
      <section className="bonus-detail-section bonus-scope-box">
        <h4>计入范围</h4>
        <p className="bonus-scope-line">
          <span className={'tag ' + LEVEL_CLASS[lv]}>{LEVEL_ZH[lv]}</span>
          <span>{LEVEL_SUMMARY[lv]}</span>
        </p>
        {b.team && <p className="note">团队加成在 1v1 中对本文明常驻生效。工具是否计入请查看依据。</p>}
        {!b.ages && <p className="note">生效时代请以游戏原文为准。</p>}
      </section>
      <section className="bonus-detail-section">
        <h4>作用对象{groups.length > 0 ? (b.team ? '（所有拥有该单位的文明）' : `（${civByEn(b.civ)?.zh} 拥有的）`) : ''}</h4>
        <BonusAffectList b={b} core={core} groups={groups} unavailTechs={unavailTechs} />
        {hasMentions && (
          <>
            <p className="note">{mentionNote}</p>
            {mentionChips}
          </>
        )}
        {!groups.length && !hasMentions && <p className="note">暂无结构化对象明细。请参照上方游戏原文。</p>}
      </section>
      {b.relicFx && <RelicConditionCallout relicFx={b.relicFx} />}
      {ex && <BonusExampleSection b={b} ex={ex} variant="default" entityAge={exampleAge} />}
      <section className="bonus-detail-section">
        <h4>本站工具计入情况</h4>
        {usage.length > 0 ? (
          <div className="note busage">
            <BonusUsageList b={b} usage={usage} />
          </div>
        ) : (
          <p className="note">暂无逐工具明细，请以各工具的实际说明为准。</p>
        )}
        {!b.encoded && usage.length === 0 && <TextOnlyWarning b={b} />}
      </section>
      <section className="bonus-detail-section">
        {rawCount > 0 ? (
          <details className="datfx">
            <summary>游戏数据原始效果（<span className="num nw">{rawCount} 条</span>）</summary>
            <ul>
              {b.dat.map((e) => {
                const fxCount = e.rules.reduce((n, r) => n + r.fx.length, 0);
                const unavailReqs = datEntryUnavailableTechs(e.req, b, techByEn);
                const rulesNote = e.rulesUnowned
                  ? '（仅指向本文明不可用对象，未计入战斗属性）'
                  : unavailReqs.length > 0
                    ? `（前置科技${unavailReqs.map((t) => `「${t.zh}」`).join('、')}本文明无法研究，未计入上方对象明细）`
                    : '（见上方作用对象）';
                return (
                  <li key={e.tech}>
                    <code>#{e.tech} {e.name}</code>
                    {e.age > 1 && <small className="note"> · {AGE_ZH[e.age]}</small>}
                    {e.req.length > 0 && <small className="note"> · 需 {e.req.join(' + ')}</small>}
                    {'condition' in e && e.condition.kind === 'relics' && <small className="note"> · 条件：驻守圣物 ≥ <span className="num nw">{e.condition.min} 件</span></small>}
                    {e.rules.length > 0 && <small className="note"> · 属性命令 <span className="num nw">{fxCount} 条</span>{rulesNote}</small>}
                    {e.eco.length > 0 && <EcoItemsList items={e.eco} core={core} />}
                  </li>
                );
              })}
              {b.eco.length > 0 && <li>团队加成经济项<EcoItemsList items={b.eco} core={core} /></li>}
            </ul>
          </details>
        ) : (
          <>
            <h4>游戏数据原始效果</h4>
            <p className="note">暂无本条对应的原始数据记录；英文说明仍可阅读。</p>
          </>
        )}
      </section>
      <BonusWording />
      <DetailSource note={null} />
    </div>
  );
}
