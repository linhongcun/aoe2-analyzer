/** issue 1795：满科视图静态共享展示原语；本文件不得静态触碰核心目录分包。 */
import type { ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { civByEn } from '../../../data';
import type { EarlyKind } from '../../../domain/dashboardCeilings';
import type { CeilingsAge } from '../../../domain/dashboardCeilingsPool';
import { buildAgeOptions } from '../../../shared/ui/AgePicker';
import { CivIcon, img } from '../../../shared/ui/art';
import { Icon } from '../../../shared/ui/Icon';
import { DashboardAgeSegmented } from '../components/DashboardPrimitives';
import { useDashboardEntryState } from '../components/useDashboardFocus';

export function CeilingsEntityIcon({ kind, pic, zh }: { kind: EarlyKind; pic: number | string; zh: string }) {
  const folder = kind === 'unit' ? 'units' : kind === 'building' ? 'buildings' : 'techs';
  return (
    <span className="ceil-entity-icon ds-surface" aria-hidden="true">
      <img src={img(`${folder}/${pic}.webp`)} alt="" loading="lazy" decoding="async" />
      <span className="ceil-icon-alt sr-only">{zh}</span>
    </span>
  );
}

export function CeilingsCivChip({ en }: { en: string }) {
  const civ = civByEn(en);
  return (
    <span className="ceil-civ-chip ds-inline-sm">
      {civ && <CivIcon c={civ} alt="" />}
      <span>{civ?.zh ?? en}</span>
    </span>
  );
}

/** 并列文明三枚直显，其余原地展开；按钮节点稳定以保留焦点。 */
export function CeilingsCivChips({ civs, stateKey }: { civs: readonly string[]; stateKey: string }) {
  const [expandedMap, setExpandedMap] = useDashboardEntryState<Record<string, boolean>>('ceilings.leaderChips.expanded', {});
  const expanded = expandedMap[stateKey] === true;
  const visible = expanded ? civs : civs.slice(0, 3);
  const hidden = Math.max(0, civs.length - visible.length);
  return (
    <span className="ceil-civ-chips ds-inline-wrap">
      {visible.map((en) => (
        <CeilingsCivChip key={en} en={en} />
      ))}
      {civs.length > 3 && (
        <button
          type="button"
          className="ceil-civ-more"
          aria-expanded={expanded}
          onClick={() => setExpandedMap((current) => ({ ...current, [stateKey]: !expanded }))}
        >
          {expanded ? (
            '收起'
          ) : (
            <>
              +<span className="num nw">{hidden}</span> 文明
            </>
          )}
        </button>
      )}
    </span>
  );
}

export function CeilingsLeaderMeta({ leaders, totalCivs }: { leaders: readonly string[]; totalCivs: number }) {
  const solo = leaders.length === 1;
  return (
    <span className="ceil-leader-meta ds-inline-sm ds-muted-xs">
      <span className={solo ? 'ceil-badge solo' : 'ceil-badge tied'}>{solo ? '独占' : `${leaders.length} 国并列`}</span>
      <span className="ceil-leader-count num nw">
        {leaders.length} / {totalCivs}
      </span>
    </span>
  );
}

export interface CeilingsAction {
  href: string;
  label: string;
  title?: string;
  primary?: boolean;
  icon?: 'swords' | 'arrow-right';
}

export function buildCeilingsItemActions(item: {
  entityKind: 'unit' | 'building';
  simHref: string;
  detailHref: string;
  primaryCivZh: string;
  duelHref?: string | null;
  opponentCivZh?: string | null;
}): CeilingsAction[] {
  const unit = item.entityKind === 'unit';
  const simLabel = unit ? '满科模拟' : '建筑满科模拟';
  const actions: CeilingsAction[] = [
    { href: item.simHref, label: simLabel, title: `${simLabel}（${item.primaryCivZh}）`, primary: true },
    { href: item.detailHref, label: unit ? '单位详情' : '建筑详情' },
  ];
  if (item.duelHref && item.opponentCivZh) {
    actions.push({
      href: item.duelHref,
      label: `1v1 单挑 PK（vs ${item.opponentCivZh}）`,
      title: `1v1 单挑 PK（${item.primaryCivZh} 对 ${item.opponentCivZh}）`,
      icon: 'swords',
    });
  }
  return actions;
}

export function CeilingsActionBar({ actions, className = '' }: { actions: readonly CeilingsAction[]; className?: string }) {
  return (
    <div className={`ceil-actions ${className}`.trim()}>
      {actions.map((action) => (
        <Link
          key={`${action.href}:${action.label}`}
          className={action.primary ? 'ceil-action primary' : 'ceil-action'}
          to={action.href}
          title={action.title}
          aria-label={action.title}
        >
          {action.icon && <Icon name={action.icon} />}
          <span>{action.label}</span>
        </Link>
      ))}
    </div>
  );
}

export function CeilingsEmptyState({
  icon,
  title,
  children,
  actions,
}: {
  icon: 'crosshair' | 'filter' | 'database';
  title: string;
  children: ReactNode;
  actions?: ReactNode;
}) {
  return (
    <div className="ceil-empty ds-grid-sm" role="status">
      <Icon name={icon} />
      <h3>{title}</h3>
      <p>{children}</p>
      {actions && <div className="ceil-empty-actions ds-wrap">{actions}</div>}
    </div>
  );
}

export function CeilingsValue({ value, unit }: { value: ReactNode; unit?: string | null }) {
  return (
    <span className="ceil-value num nw">
      {value}
      {unit && <span className="ceil-value-unit">{unit}</span>}
    </span>
  );
}

export function CeilingsRowMain({
  entityKind,
  pic,
  zh,
  category,
  categoryLabel,
  leaders,
  totalCivs,
  titleExtra,
  meta,
  rowKey,
}: {
  entityKind: 'unit' | 'building';
  pic: number | string;
  zh: string;
  category: string;
  categoryLabel: string;
  leaders: readonly string[];
  totalCivs: number;
  titleExtra?: ReactNode;
  meta?: ReactNode;
  rowKey: string;
}) {
  return (
    <div className="ceil-row-main ds-row">
      <CeilingsEntityIcon kind={entityKind} pic={pic} zh={zh} />
      <div className="ceil-row-copy">
        <div className="ceil-row-titleline ds-row-wrap">
          <h3>{zh}</h3>
          <span className={`ceil-kind-badge ${category}`}>{categoryLabel}</span>
          {titleExtra}
        </div>
        {meta}
        <div className="ceil-leaders-line ds-row-wrap">
          <CeilingsCivChips civs={leaders} stateKey={rowKey} />
          <CeilingsLeaderMeta leaders={leaders} totalCivs={totalCivs} />
        </div>
      </div>
    </div>
  );
}

export function CeilingsTopicFrame({
  id,
  titleId,
  icon,
  kicker,
  title,
  desc,
  age,
  showLowerForms,
  onAgeChange,
  onShowLowerFormsChange,
  controls,
  children,
}: {
  id: string;
  titleId: string;
  icon: 'crown' | 'crosshair';
  kicker: string;
  title: string;
  desc: string;
  age: CeilingsAge;
  showLowerForms: boolean;
  onAgeChange: (age: CeilingsAge) => void;
  onShowLowerFormsChange: (value: boolean) => void;
  controls: ReactNode;
  children: ReactNode;
}) {
  return (
    <section id={id} className="dash-topic ceil-topic ds-surface" aria-labelledby={titleId}>
      <header className="ceil-topic-head ds-grid-sm">
        <p className="ds-kicker">
          <Icon name={icon} />
          {kicker}
        </p>
        <div className="ceil-topic-titlerow">
          <h2 id={titleId}>{title}</h2>
          <p>{desc}</p>
        </div>
      </header>
      <div className="ceil-controls ds-inset ds-wrap">
        <DashboardAgeSegmented
          label="时代"
          value={String(age)}
          options={buildAgeOptions([4, 3, 2], { short: true })}
          onChange={(v) => onAgeChange(Number(v) as CeilingsAge)}
        />
        {controls}
        <label className="ceil-check ds-row ds-text2-sm">
          <input type="checkbox" checked={showLowerForms} onChange={(e) => onShowLowerFormsChange(e.currentTarget.checked)} />
          <span>显示同兵线低阶形态</span>
        </label>
      </div>
      {children}
    </section>
  );
}
