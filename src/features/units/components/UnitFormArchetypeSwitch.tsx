/** 单位画像内的武器与对比类型切换控件、独立普通/精锐档位切换及单类型静态参照条。 */
import type { KeyboardEvent as ReactKeyboardEvent, MouseEvent as ReactMouseEvent } from 'react';
import { Link } from 'react-router-dom';
import type { Unit, UnitForm } from '../../../domain/types';
import type { PeerRadarReferenceModel } from '../../../domain/unitPeerRadar';
import type { PeerComparisonResult } from '../../../domain/unitPeers';
import { Icon } from '../../../shared/ui/Icon';
import { UNIT_FORM_FOCUS_SELECTORS, type UnitFormAnchorRequest } from '../unitFormAnchor';

export interface TargetLinkSpec {
  readonly to: string;
  readonly state?: unknown;
  readonly notice: string | null;
}

export interface UnitFormArchetypeSwitchProps {
  readonly u: Unit;
  readonly owner: Unit;
  readonly base: Unit;
  readonly elite: Unit | undefined;
  readonly alternate: UnitForm | null;
  readonly isE: boolean;
  readonly peerComparison: PeerComparisonResult | null;
  readonly peerReference: PeerRadarReferenceModel | null;
  readonly referenceState: 'ready' | 'loading' | 'error' | 'no-table';
  readonly targetLinkFor: (targetId: number) => TargetLinkSpec;
  readonly onTransitionNotice?: (targetId: number, notice: string | null) => void;
  readonly captureFormSwitch?: (request: UnitFormAnchorRequest) => void;
}

const plainLinkClick = (e: ReactMouseEvent<HTMLAnchorElement>) =>
  e.button === 0 && !e.metaKey && !e.altKey && !e.ctrlKey && !e.shiftKey;

function DenominatorCopy({
  peerReference, referenceState, includeOtherFormNote = false,
}: {
  peerReference: PeerRadarReferenceModel | null;
  referenceState: 'ready' | 'loading' | 'error' | 'no-table';
  includeOtherFormNote?: boolean;
}) {
  if (referenceState === 'loading') return <span className="ud-arch-meta">参照待恢复</span>;
  if (referenceState === 'error') return <span className="ud-arch-meta">科技树未就绪，暂未统计同类样本</span>;
  if (!peerReference || peerReference.archetype === null) return null;
  const uni = peerReference.uniformDenominator;
  return (
    <span className="ud-arch-meta">
      {includeOtherFormNote ? '换武器会同时更换对比类型。' : null}
      本表同类 · 含自身 ·{' '}
      {uni ? <>各项 <span className="num nw">{uni.subjects} 个单位</span> / <span className="num nw">{uni.combos} 组</span></> : '分项核样本'}
      {includeOtherFormNote ? '。另一形态只列入基础表。' : ''}
    </span>
  );
}

function TierRadiogroup({
  isE, baseLink, eliteLink, baseTierId, eliteTierId, onSelect, captureFormSwitch,
}: {
  isE: boolean; baseLink: TargetLinkSpec; eliteLink: TargetLinkSpec; baseTierId: number; eliteTierId: number;
  onSelect?: (targetId: number, notice: string | null) => void;
  captureFormSwitch?: (request: UnitFormAnchorRequest) => void;
}) {
  const tiers = [
    { label: '普通', checked: !isE, id: baseTierId, link: baseLink },
    { label: '精锐', checked: isE, id: eliteTierId, link: eliteLink },
  ] as const;
  return (
    <div className="eseg ud-tier-eseg" role="radiogroup" aria-label="普通或精锐">
      {tiers.map((t) => (
        <Link
          key={t.label} role="radio" aria-checked={t.checked} className={t.checked ? 'on' : undefined}
          to={t.link.to} state={t.link.state}
          onClick={(e) => {
            if (t.checked) { if (plainLinkClick(e)) e.preventDefault(); return; }
            if (plainLinkClick(e)) captureFormSwitch?.({ targetUnitId: t.id, focusSelector: UNIT_FORM_FOCUS_SELECTORS.tier, anchorEl: e.currentTarget });
            onSelect?.(t.id, t.link.notice);
          }}
          onKeyDown={(e: ReactKeyboardEvent<HTMLAnchorElement>) => {
            if (e.key !== ' ') return;
            e.preventDefault();
            if (!t.checked) e.currentTarget.click();
          }}
        >
          {t.label}
        </Link>
      ))}
    </div>
  );
}

export function UnitFormArchetypeSwitch({
  u, owner, base, elite, alternate, isE, peerComparison, peerReference, referenceState,
  targetLinkFor, onTransitionNotice, captureFormSwitch,
}: UnitFormArchetypeSwitchProps) {
  const form = owner.form;
  const showTier = Boolean(elite && (!alternate || alternate.kind === 'weapon'));
  const baseTierId = alternate && base.form ? base.form.id : base.id;
  const eliteTierId = alternate && elite?.form ? elite.form.id : (elite?.id ?? base.id);
  const baseLink = showTier ? targetLinkFor(baseTierId) : null;
  const eliteLink = showTier ? targetLinkFor(eliteTierId) : null;

  const clickFormLink = (e: ReactMouseEvent<HTMLAnchorElement>, active: boolean, targetId: number, notice: string | null, focusSelector: string) => {
    if (active) { if (plainLinkClick(e)) e.preventDefault(); return; }
    if (plainLinkClick(e)) captureFormSwitch?.({ targetUnitId: targetId, focusSelector, anchorEl: e.currentTarget });
    onTransitionNotice?.(targetId, notice);
  };

  const tierGroup = showTier && baseLink && eliteLink ? (
    <TierRadiogroup isE={isE} baseLink={baseLink} eliteLink={eliteLink} baseTierId={baseTierId} eliteTierId={eliteTierId} onSelect={onTransitionNotice} captureFormSwitch={captureFormSwitch} />
  ) : null;

  if (form?.kind === 'weapon') {
    const isMelee = Boolean(alternate);
    const cards = [
      { key: 'ranged', active: !isMelee, id: owner.id, link: targetLinkFor(owner.id), icon: 'bow-arrow' as const, title: '远程', arch: '重甲远程骑乘与战车' },
      { key: 'melee', active: isMelee, id: form.id, link: targetLinkFor(form.id), icon: 'sword' as const, title: '近战', arch: '主力重骑兵' },
    ];
    return (
      <div className="ud-arch-switch is-weapon" data-t="unit-form-archetype-switch">
        <div className="ud-arch-top ds-row-wrap-between">
          <div className="ud-arch-head-copy">
            <span className="ud-arch-kicker">武器与对比类型</span>
            <DenominatorCopy peerReference={peerReference} referenceState={referenceState} includeOtherFormNote />
          </div>
          {tierGroup}
        </div>
        <div className="ud-weapon-cards" role="group" aria-label="武器与对比类型">
          {cards.map((c) => (
            <Link
              key={c.key} to={c.link.to} state={c.link.state} aria-current={c.active ? 'page' : undefined}
              className={`ud-weapon-card${c.active ? ' is-active' : ''}`} data-weapon={c.key}
              onClick={(e) => clickFormLink(e, c.active, c.id, c.link.notice, UNIT_FORM_FOCUS_SELECTORS.weapon)}
            >
              <span className="ud-weapon-head"><Icon name={c.icon} /><strong>{c.title}</strong>{c.active && <Icon name="check" className="ic ud-weapon-check" />}</span>
              <span className="ud-weapon-arch">{c.arch}</span>
              <span className="ud-weapon-sub"><span className="num nw">3 个单位</span></span>
            </Link>
          ))}
        </div>
      </div>
    );
  }

  if (form?.kind === 'barrage') {
    const isBarrage = Boolean(alternate);
    const pills = [
      { label: '集中射击', active: !isBarrage, id: owner.id, link: targetLinkFor(owner.id) },
      { label: '掩护', active: isBarrage, id: form.id, link: targetLinkFor(form.id) },
    ];
    return (
      <div className="ud-arch-switch is-barrage" data-t="unit-form-archetype-switch">
        <div className="ud-arch-top ds-row-wrap-between">
          <div className="ud-arch-head-copy">
            <span className="ud-arch-kicker">实际形态 · {peerComparison?.archetypeZh ?? ''}</span>
            <span className="ud-arch-meta">切换射击方式，沿用同类表。</span>
          </div>
          <div className="ud-form-pills" role="group" aria-label="射击方式">
            {pills.map((p) => (
              <Link
                key={p.label} to={p.link.to} state={p.link.state} aria-current={p.active ? 'page' : undefined}
                className={`ud-form-pill${p.active ? ' is-active' : ''}`}
                onClick={(e) => clickFormLink(e, p.active, p.id, p.link.notice, UNIT_FORM_FOCUS_SELECTORS.barrage)}
              >
                {p.label}
              </Link>
            ))}
          </div>
        </div>
        <DenominatorCopy peerReference={peerReference} referenceState={referenceState} />
      </div>
    );
  }

  if (form?.kind === 'dismount') {
    const isDismount = Boolean(alternate);
    const otherId = isDismount ? owner.id : form.id;
    const otherLink = targetLinkFor(otherId);
    return (
      <div className="ud-arch-switch is-dismount" data-t="unit-form-archetype-switch">
        <div className="ud-arch-top ds-row-wrap-between">
          <div className="ud-arch-head-copy">
            <span className="ud-arch-kicker">实际形态 · {isDismount ? '下马资料' : '骑乘资料'}{peerComparison ? ` · ${peerComparison.archetypeZh}` : ''}</span>
            <span className="ud-arch-meta">骑乘阵亡后单向下马，不能重新上马。</span>
          </div>
          <div className="ud-arch-actions">
            {tierGroup}
            <Link className="ud-btn ud-dismount-link" to={otherLink.to} state={otherLink.state} onClick={(e) => clickFormLink(e, false, otherId, otherLink.notice, UNIT_FORM_FOCUS_SELECTORS.dismount)}>
              <Icon name={isDismount ? 'arrow-left' : 'arrow-right'} />
              {isDismount ? '查看骑乘资料' : '查看下马资料'}
            </Link>
          </div>
        </div>
        <DenominatorCopy peerReference={peerReference} referenceState={referenceState} />
      </div>
    );
  }

  if (!peerComparison && !showTier) return null;

  return (
    <div className="ud-arch-switch is-single" data-t="unit-form-archetype-switch" data-unit-id={u.id}>
      <div className="ud-arch-top ds-row-wrap-between">
        <div className="ud-arch-head-copy">
          {peerComparison && (
            <>
              <span className="ud-arch-kicker">对比类型 · <strong>{peerComparison.archetypeZh}</strong></span>
              <DenominatorCopy peerReference={peerReference} referenceState={referenceState} />
            </>
          )}
        </div>
        {tierGroup}
      </div>
    </div>
  );
}
