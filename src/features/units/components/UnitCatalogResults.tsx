import type { MouseEvent as ReactMouseEvent } from 'react';
import { Link } from 'react-router-dom';
import { civByEn, type Core } from '../../../data';
import { entityCivLink } from '../../../domain/civRoute';
import { civNote, dupIdsIn } from '../../../domain/dupNames';
import { formatHp } from '../../../domain/hpFormat';
import { AGE_ZH } from '../../../domain/ratings';
import type { Unit } from '../../../domain/types';
import { trainingSites } from '../../../domain/unitTrainingSites';
import { CostView, UnitIcon, img } from '../../../shared/ui/art';
import { Icon } from '../../../shared/ui/Icon';
import { formatCatalogStat } from '../catalogStat';
import { unitBatchCostInfo, type UnitCatalogEntry } from '../logic/unitCatalog';

const STAT_COLS = ['生命', '攻击', '近战护甲', '穿刺护甲', '射程'] as const;
const statClass = (v: number) => (v === 0 ? 'num nw is-zero' : 'num nw');

function TrainingLabel({ unit, civ, core }: { unit: Unit; civ: string; core: Core }) {
  const available = trainingSites(unit, civ);
  const { primary, conditional, exceptions } = available?.kind === 'available' ? available : {};
  const prefix = exceptions?.length ? '通常：' : !civ && !conditional && primary?.civ ? `${civByEn(primary.civ)?.zh ?? primary.civ}：` : '';
  const name = primary ? (core.buildingById[primary.building]?.zh ?? '资料待核') : unit.bz || '—';
  const tech = conditional && core.techById[conditional.tech];
  const note = exceptions?.[0]
    ? `${exceptions.map(({ civ: owner }) => (owner ? (civByEn(owner)?.zh ?? owner) : '')).join('、')}：${core.buildingById[exceptions[0].building]?.zh ?? '资料待核'}`
    : conditional
      ? `研究${tech ? tech.zh : '相应科技'}后：${core.buildingById[conditional.building]?.zh ?? '资料待核'}`
      : null;
  return (
    <span className="unit-meta mini">
      {prefix}
      {name} ·{' '}
      <span className="unit-age nw">
        {AGE_ZH[unit.age] && <img src={img(`ages/${unit.age}.webp`)} alt="" loading="lazy" decoding="async" />}
        {AGE_ZH[unit.age] ?? ''}
      </span>
      {note && <span className="unit-training-condition">{note}</span>}
    </span>
  );
}

function UnitStatsDl({ u, className, dtClass }: { u: Unit; className: string; dtClass?: string }) {
  const rows: readonly [string, string, string, string | number][] = [
    ['hp', '生命', 'num nw', formatHp(u.hp)],
    ['atk', '攻击', statClass(u.atk), u.atk],
    ['ma', '近战护甲', statClass(u.ma), formatCatalogStat(u.ma)],
    ['pa', '穿刺护甲', statClass(u.pa), formatCatalogStat(u.pa)],
    ['rng', '射程', statClass(u.rng), u.rng],
  ];
  return (
    <dl className={className} aria-label="基础属性">
      {rows.map(([k, lbl, cls, val]) => (
        <div key={k} data-stat={k}>
          <dt className={dtClass}>{lbl}</dt>
          <dd className={cls}>{val}</dd>
        </div>
      ))}
    </dl>
  );
}

function UnitCardCost({ u }: { u: Unit }) {
  const info = unitBatchCostInfo(u);
  if (info.kind === 'free-summon') return <span className="nw">无训练价</span>;
  if (info.kind === 'missing') return <span className="nw">资料待核</span>;
  if (info.kind === 'zero') return <span className="num nw">0 资源</span>;
  return <CostView c={u.cost} />;
}

interface UnitCatalogResultsProps {
  items: readonly UnitCatalogEntry[];
  core: Core;
  civ: string;
  view: 'grid' | 'compact';
  selectedFamilyId: string | null;
  previewOpen: boolean;
  activeTierNameByFamily: Readonly<Record<string, string>>;
  returnTarget: { familyId: string; tierName?: string } | null;
  onOpenDetail: (familyId: string, actualUnitId: number, to: string, event: ReactMouseEvent<HTMLAnchorElement>) => void;
  onPreview: (familyId: string, fromKeyboard: boolean) => void;
}

export default function UnitCatalogResults({
  items,
  core,
  civ,
  view,
  selectedFamilyId,
  previewOpen,
  activeTierNameByFamily,
  returnTarget,
  onOpenDetail,
  onPreview,
}: UnitCatalogResultsProps) {
  const dup = dupIdsIn(items.map((x) => x.u));

  return (
    <div id="ugrid" data-view={view} data-count={items.length}>
      {view === 'compact' && (
        <div className="unit-head" aria-hidden="true">
          <span>单位</span>
          <span>生产 / 时代 / 造价</span>
          {STAT_COLS.map((c) => (
            <span key={c} className="unit-head-stat">
              {c}
            </span>
          ))}
          <span>速览</span>
        </div>
      )}
      {items.map((entry) => {
        const { u, elite, familyId } = entry;
        const isSelected = selectedFamilyId === familyId;
        const isPreviewing = previewOpen && isSelected;
        const isReturn = returnTarget?.familyId === familyId;
        const viewingTierName = isPreviewing ? activeTierNameByFamily[familyId] : undefined;
        const statusText =
          viewingTierName && viewingTierName !== u.zh
            ? `速览中 · ${viewingTierName}`
            : isReturn && !isPreviewing
              ? returnTarget?.tierName && returnTarget.tierName !== u.zh
                ? `上次查看 · ${returnTarget.tierName}`
                : '刚看过'
              : isSelected
                ? '已选中'
                : null;
        const detailHref = entityCivLink('unit', u.id, civ);
        const ariaParts = [`速览${u.zh} ${u.en}`];
        if (isSelected) ariaParts.push('已选中');
        if (isReturn && !isPreviewing) ariaParts.push('刚看过');
        if (statusText && statusText !== '已选中' && statusText !== '刚看过') ariaParts.push(statusText);

        const nameLink = (
          <Link
            className="ec-name-link unit-name-link"
            to={detailHref}
            onClick={(event) => onOpenDetail(familyId, u.id, detailHref, event)}
          >
            <span className="unit-zh">
              {u.zh}
              {dup.has(u.id) && <span className="civnote nw">{civNote(u, (en) => civByEn(en)?.zh)}</span>}
              {elite && <span className="elite-mark">含精锐</span>}
            </span>
            <span className="unit-en" lang="en">
              {u.en}
            </span>
          </Link>
        );

        const previewBtn = (
          <button
            type="button"
            className="ec-preview-trigger unit-preview-btn"
            aria-label={ariaParts.join(' ')}
            aria-controls="unit-preview"
            aria-pressed={isSelected}
            aria-expanded={isPreviewing}
            onClick={(event) => onPreview(familyId, event.detail === 0)}
          >
            <Icon name={isSelected ? 'check' : 'eye'} />
            <span>{isSelected ? '已选中' : '速览'}</span>
          </button>
        );

        const cardCls = `ec-item ${view === 'grid' ? 'unit-card' : 'unit-row'}${isSelected ? ' is-selected' : ''}${isReturn ? ' is-return-target' : ''}`;

        if (view === 'grid') {
          return (
            <article key={familyId} className={cardCls} data-unit-id={u.id} data-family-id={familyId}>
              <div className="unit-card-head">
                <UnitIcon u={u} />
                {nameLink}
                {previewBtn}
              </div>
              {statusText && statusText !== '已选中' && (
                <div className="unit-card-status">
                  <span className="ec-item-status">{statusText}</span>
                </div>
              )}
              <div className="unit-card-train">
                <TrainingLabel unit={u} civ={civ} core={core} />
              </div>
              <div className="unit-card-cost">
                <span className="unit-cost-label">造价</span>
                <UnitCardCost u={u} />
              </div>
              <UnitStatsDl u={u} className="unit-card-stats" />
            </article>
          );
        }

        return (
          <article key={familyId} className={cardCls} data-unit-id={u.id} data-family-id={familyId}>
            <div className="unit-id">
              <UnitIcon u={u} />
              {nameLink}
              {statusText && statusText !== '已选中' && <span className="ec-item-status">{statusText}</span>}
            </div>
            <div className="unit-mid">
              <TrainingLabel unit={u} civ={civ} core={core} />
              <span className="unit-dot" aria-hidden="true">
                ·
              </span>
              <span className="unit-cost">
                <UnitCardCost u={u} />
              </span>
            </div>
            <UnitStatsDl u={u} className="unit-stats" dtClass="stat-label" />
            <div className="unit-row-action">{previewBtn}</div>
          </article>
        );
      })}
    </div>
  );
}
