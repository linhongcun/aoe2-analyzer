/** 3-relic single-building and joint-supply cards (issue 2693). */
import { useMemo, type ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { civByEn } from '../../../../data';
import type { ThreeRelicLineItem } from '../../../../domain/dashboardEconomyPassive';
import type { EconomyContext } from '../../../../domain/dashboardEconomyProduction';
import { calculateProduction, decodeProduction } from '../../../../domain/production';
import type { RelicIncomeData } from '../../../../domain/relicIncome';
import { CivIcon } from '../../../../shared/ui/art';
import { Icon } from '../../../../shared/ui/Icon';
import { fmt2, fmtCompact, Num, NumText } from './economyShared';

export const PURE_RELIC_ORDER: readonly ThreeRelicLineItem['id'][] = [
  'romans-scorpion',
  'burgundians-hc',
  'poles-cavalier',
  'varangians-guard',
];

interface PureMeta {
  readonly primaryLabel: string;
  readonly comparisonLabel: string;
  readonly primaryFmt: 'compact' | 'fixed2';
  readonly comparisonFmt: 'compact' | 'fixed2';
  readonly bringCondition: string;
  readonly unitShort: string;
  readonly extraLabel?: string;
}

const PURE_META: Partial<Record<ThreeRelicLineItem['id'], PureMeta>> = {
  'romans-scorpion': {
    primaryLabel: '1 座',
    comparisonLabel: '2 座',
    primaryFmt: 'compact',
    comparisonFmt: 'compact',
    bringCondition: '1 座',
    unitShort: '重型弩炮',
  },
  'burgundians-hc': {
    primaryLabel: '无征招',
    comparisonLabel: '开征招',
    primaryFmt: 'fixed2',
    comparisonFmt: 'fixed2',
    bringCondition: '无征招',
    unitShort: '火枪手',
    extraLabel: '开征招已计葡萄园副产',
  },
  'poles-cavalier': {
    primaryLabel: '开征招',
    comparisonLabel: '无征招',
    primaryFmt: 'compact',
    comparisonFmt: 'compact',
    bringCondition: '开征招',
    unitShort: '重装骑士（贵族特权）',
  },
  'varangians-guard': {
    primaryLabel: '无征招',
    comparisonLabel: '开征招',
    primaryFmt: 'compact',
    comparisonFmt: 'fixed2',
    bringCondition: '无征招',
    unitShort: '精锐瓦兰吉卫队',
  },
};

const fmtByMode = (val: number, mode: 'compact' | 'fixed2') => (mode === 'fixed2' ? fmt2(val) : fmtCompact(val));

function balanceReadout(val: number, mode: 'compact' | 'fixed2'): { readonly cls: string; readonly text: string } {
  if (Math.abs(val) < 1e-6) return { cls: 'is-flat', text: `打平 ${fmtCompact(0)} 金/分` };
  if (val > 0) return { cls: 'is-good', text: `余 +${fmtByMode(val, mode)} 金/分` };
  return { cls: 'is-bad', text: `缺 −${fmtByMode(Math.abs(val), mode)} 金/分` };
}

function readQueryParam(href: string, key: string): string | null {
  const idx = href.indexOf('?');
  return idx >= 0 ? new URLSearchParams(href.slice(idx + 1)).get(key) : null;
}

export function PureThreeRelicCard({
  item,
  baselineGoldPerMin,
  ctx,
  relicData,
}: {
  item: ThreeRelicLineItem;
  baselineGoldPerMin: number;
  ctx: EconomyContext | null;
  relicData: RelicIncomeData | null;
}) {
  const civ = civByEn(item.civ);
  const meta = PURE_META[item.id];
  const primaryMode = meta?.primaryFmt ?? 'fixed2';
  const comparisonMode = meta?.comparisonFmt ?? 'fixed2';
  const primaryBal = balanceReadout(item.primaryGoldBalance, primaryMode);
  const hasComparison = item.comparisonGoldSpend !== undefined && item.comparisonGoldBalance !== undefined;
  const comparisonBal = hasComparison ? balanceReadout(item.comparisonGoldBalance!, comparisonMode) : null;
  const extraInflow = hasComparison ? item.comparisonGoldSpend! + item.comparisonGoldBalance! - baselineGoldPerMin : 0;

  const burgPremise = useMemo(() => {
    if (item.id !== 'burgundians-hc' || !ctx || !relicData || !item.comparisonHref) return null;
    const idx = item.comparisonHref.indexOf('?');
    if (idx < 0) return null;
    const decoded = decodeProduction(item.comparisonHref.slice(idx + 1));
    if (decoded.errors.length) return null;
    const res = calculateProduction(ctx, decoded.config, { relicData });
    const foodRes = res.supply?.resources.find((r) => r.key === 'Food');
    return foodRes ? { relicFood: foodRes.external, farmers: foodRes.rounded } : null;
  }, [ctx, item.comparisonHref, item.id, relicData]);

  const premiseText =
    burgPremise !== null
      ? `${fmtCompact(3)} 件圣物还供 ${fmtCompact(burgPremise.relicFood)} 食/分。开征招时，${burgPremise.farmers} 名葡萄园农夫能补足食物，但产金仍不够。`
      : item.fullPremiseNote.replace(/；/g, '。');
  const bringCondition = meta?.bringCondition ?? item.buttonLabel;
  const unitShort = meta?.unitShort ?? item.title;

  return (
    <li className="er-line-card" data-three-relic-id={item.id} data-dash-return-scope={`relic:${item.id}`}>
      <div className="er-card-top">
        <div className="er-card-title-wrap">
          <div className="er-card-title">
            {civ && <CivIcon c={civ} alt="" />}
            <span>{item.title}</span>
          </div>
          <p className="er-unit-meta"><NumText text={item.unitCostMeta} /></p>
        </div>
        <span className={`er-verdict ${item.verdictTone}`}><NumText text={item.verdictLabel} /></span>
      </div>

      <div className="er-ledger">
        <div className="er-ledger-row er-ledger-head">
          <span>黄金收支</span>
          <span>训练金耗</span>
          <span>结余或缺口</span>
        </div>
        <div className="er-ledger-row">
          <span className="er-ledger-cond">{meta?.primaryLabel ?? '主方案'}</span>
          <span className="er-ledger-spend"><Num>{fmtByMode(item.primaryGoldSpend, primaryMode)} 金/分</Num></span>
          <span className={`er-ledger-bal ${primaryBal.cls}`}><Num>{primaryBal.text}</Num></span>
        </div>
        {hasComparison && comparisonBal && (
          <div className="er-ledger-row">
            <span className="er-ledger-cond">{meta?.comparisonLabel ?? '对照'}</span>
            <span className="er-ledger-spend"><Num>{fmtByMode(item.comparisonGoldSpend!, comparisonMode)} 金/分</Num></span>
            <span className={`er-ledger-bal ${comparisonBal.cls}`}><Num>{comparisonBal.text}</Num></span>
          </div>
        )}
        {Math.abs(extraInflow) > 0.005 && (
          <p className="er-byproduct-note">
            {meta?.extraLabel ?? '对照方案已计额外副产'} <Num>+{fmt2(extraInflow)} 金/分</Num>。
          </p>
        )}
      </div>

      <div className="er-premise">
        <p className="er-premise-title">持续生产前提</p>
        <p className="er-premise-body"><NumText text={premiseText} /></p>
      </div>

      <div className="er-card-foot">
        <span className="er-bring-cond">
          帝王时代 · <Num>3 件</Num>圣物 · {bringCondition}
        </span>
        <Link
          className="btn btn-secondary er-action-btn"
          to={item.href}
          data-dash-return-key={`relic:${item.id}`}
          aria-label={`去复算（${item.civZh} · ${unitShort}，帝王时代 · 3 件圣物 · ${bringCondition}）`}
        >
          <span>去复算</span>
          <Icon name="arrow-right" />
        </Link>
      </div>
    </li>
  );
}

export function JointThreeRelicCard({ item, baselineGoldPerMin }: { item: ThreeRelicLineItem; baselineGoldPerMin: number }) {
  const civ = civByEn(item.civ);
  const shipCount = Number(readQueryParam(item.href, 'ships') ?? 0);
  const extraGold = item.primaryGoldInflow - baselineGoldPerMin;
  const formattedPremise = item.fullPremiseNote
    .replace('；持续生产木栏未计', '。木材消耗未计入')
    .replace('与建场停工。', '，也未扣除建场停工时间。');
  const titleParts = item.title.split(' + ');
  const jointTitle: ReactNode =
    titleParts.length === 2 ? (
      <span className="er-joint-title-text">
        <span>{titleParts[0]} +</span>
        <span className="nw">{titleParts[1]}</span>
      </span>
    ) : (
      <span>{item.title}</span>
    );

  return (
    <article className="er-line-card is-joint" data-three-relic-id={item.id} data-dash-return-scope={`relic:${item.id}`}>
      <div className="er-card-top">
        <div className="er-card-title-wrap">
          <div className="er-card-title">
            {civ && <CivIcon c={civ} alt="" />}
            {jointTitle}
          </div>
          <p className="er-unit-meta">
            <Num>1 城</Num> + <Num>2 马厩</Num> · 开征招
          </p>
        </div>
        <span className="er-verdict warn">纯 <Num>3 件</Num>不够</span>
      </div>

      <dl className="er-joint-metrics">
        <div className="er-joint-metric">
          <dt>总金耗</dt>
          <dd><Num>{fmt2(item.primaryGoldSpend)} 金/分</Num></dd>
        </div>
        <div className="er-joint-metric">
          <dt><Num>3 件</Num>圣物</dt>
          <dd><Num>{fmtCompact(baselineGoldPerMin)} 金/分</Num></dd>
        </div>
        <div className="er-joint-metric">
          <dt><Num>{shipCount} 艘</Num>养鱼场渔船</dt>
          <dd><Num>+{fmt2(extraGold)} 金/分</Num></dd>
        </div>
        <div className="er-joint-metric">
          <dt>合计供给</dt>
          <dd><Num>{fmt2(item.primaryGoldInflow)} 金/分</Num></dd>
        </div>
        <div className="er-joint-metric">
          <dt>联合供给结余</dt>
          <dd className={item.primaryGoldBalance > 0 ? 'is-good' : undefined}>
            <Num>{item.primaryGoldBalance >= 0 ? `+${fmt2(item.primaryGoldBalance)}` : `−${fmt2(Math.abs(item.primaryGoldBalance))}`} 金/分</Num>
          </dd>
        </div>
      </dl>

      <div className="er-premise">
        <p className="er-premise-title">持续生产前提</p>
        <p className="er-premise-body"><NumText text={formattedPremise} /></p>
      </div>

      <div className="er-card-foot">
        <span className="er-bring-cond">
          帝王时代 · <Num>3 件</Num>圣物 + <Num>{shipCount} 船</Num>
        </span>
        <Link
          className="btn btn-secondary er-action-btn"
          to={item.href}
          data-dash-return-key={`relic:${item.id}`}
          aria-label={`复算联合方案（${item.civZh} · ${item.title}，帝王时代 · 3 件圣物 + ${shipCount} 船）`}
        >
          <span>{item.buttonLabel}</span>
          <Icon name="arrow-right" />
        </Link>
      </div>
    </article>
  );
}
