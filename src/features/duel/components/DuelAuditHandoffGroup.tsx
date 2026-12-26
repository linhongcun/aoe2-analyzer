import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { civByEn } from '../../../data';
import { useCore } from '../../../data/hooks';
import {
  buildDuelToSimulatorHandoffs,
  type DuelAuditEnvInput,
  type DuelAuditSideInput,
} from '../../../domain/duelToSimulator';
import type { SimContext } from '../../../domain/simulator';
import { Icon } from '../../../shared/ui/Icon';
import { UnitIcon } from '../../../shared/ui/art';
import '../duel-audit-links.css';

export interface DuelAuditPickOption {
  readonly key: string;
  readonly label: string;
  readonly qty?: number;
  readonly side: DuelAuditSideInput;
}

export interface DuelAuditHandoffGroupProps {
  readonly ctx: SimContext;
  readonly configSig?: string;
  readonly aOptions: readonly DuelAuditPickOption[];
  readonly bOptions: readonly DuelAuditPickOption[];
  readonly env: DuelAuditEnvInput;
}

/**
 * 结果页尾 .duel-result-context 内的反向科技体检入口（issue 2619）。
 * 无边框无阴影 .duel-context-group，严格保持 issue 2576 深度零增量；多行混编使用原生按钮胶囊（零 <select>）。
 */
export function DuelAuditHandoffGroup({ ctx, configSig = '', aOptions, bOptions, env }: DuelAuditHandoffGroupProps) {
  const core = useCore();
  const [prevSig, setPrevSig] = useState(configSig);
  const [aIdx, setAIdx] = useState(0);
  const [bIdx, setBIdx] = useState(0);

  if (prevSig !== configSig) {
    setPrevSig(configSig);
    setAIdx(0);
    setBIdx(0);
  }

  const safeAIdx = aIdx < aOptions.length ? aIdx : 0;
  const safeBIdx = bIdx < bOptions.length ? bIdx : 0;
  const selA = aOptions[safeAIdx];
  const selB = bOptions[safeBIdx];

  const handoff = useMemo(() => {
    if (!core || !selA || !selB) return null;
    return buildDuelToSimulatorHandoffs({
      ctx,
      unitById: core.unitById,
      techById: core.techById,
      a: selA.side,
      b: selB.side,
      env,
    });
  }, [core, ctx, selA, selB, env]);

  if (!core || !selA || !selB || !handoff) return null;

  const isMulti = aOptions.length > 1 || bOptions.length > 1;
  const labelA = isMulti
    ? '体检 A 方所选（对 B 方所选）'
    : '体检 A 方科技（对 B 方）';
  const labelB = isMulti
    ? '体检 B 方所选（对 A 方所选）'
    : '体检 B 方科技（对 A 方）';
  const sideName = (s: DuelAuditSideInput) => `${civByEn(s.civ)?.zh ?? s.civ}${core.unitById[s.uid]?.zh ?? ''}`;
  const renderOptionContent = (opt: DuelAuditPickOption, withCiv: boolean) => {
    const unit = core.unitById[opt.side.uid];
    const text = withCiv ? sideName(opt.side) : opt.label;
    return (
      <>
        {unit && <UnitIcon u={unit} />}
        <span>{text}</span>
        {opt.qty !== undefined && <span className="num nw duel-audit-chip-qty">× {opt.qty}</span>}
      </>
    );
  };

  return (
    <div className="duel-context-group duel-audit-handoff" data-t="duel-audit-handoff">
      <h4 className="duel-context-subhead">回查科技体检（0-HTK）</h4>
      {isMulti && (
        <div className="duel-audit-pickers" role="group" aria-label="选择要体检的兵种对位">
          {aOptions.length > 1 ? (
            <div className="duel-audit-picker-row">
              <span className="duel-audit-picker-label">A 方兵种</span>
              <div className="duel-audit-chips">
                {aOptions.map((opt, idx) => (
                  <button
                    key={opt.key}
                    type="button"
                    className={`duel-audit-chip${safeAIdx === idx ? ' is-selected' : ''}`}
                    aria-pressed={safeAIdx === idx}
                    data-t={`duel-audit-pick-a-${idx}`}
                    onClick={() => setAIdx(idx)}
                  >
                    {renderOptionContent(opt, false)}
                  </button>
                ))}
              </div>
            </div>
          ) : (
            <div className="duel-audit-picker-row" data-t="duel-audit-fixed-a">
              <span className="duel-audit-picker-label">A 方（固定）</span>
              <span className="duel-audit-fixed">{renderOptionContent(selA, true)}</span>
            </div>
          )}
          {bOptions.length > 1 ? (
            <div className="duel-audit-picker-row">
              <span className="duel-audit-picker-label">B 方兵种</span>
              <div className="duel-audit-chips">
                {bOptions.map((opt, idx) => (
                  <button
                    key={opt.key}
                    type="button"
                    className={`duel-audit-chip${safeBIdx === idx ? ' is-selected' : ''}`}
                    aria-pressed={safeBIdx === idx}
                    data-t={`duel-audit-pick-b-${idx}`}
                    onClick={() => setBIdx(idx)}
                  >
                    {renderOptionContent(opt, false)}
                  </button>
                ))}
              </div>
            </div>
          ) : (
            <div className="duel-audit-picker-row" data-t="duel-audit-fixed-b">
              <span className="duel-audit-picker-label">B 方（固定）</span>
              <span className="duel-audit-fixed">{renderOptionContent(selB, true)}</span>
            </div>
          )}
        </div>
      )}
      <div className="duel-audit-links">
        {handoff.aToB.supported && handoff.aToB.href ? (
          <Link
            className="br-link-btn duel-audit-link"
            data-t="duel-audit-a"
            to={handoff.aToB.href}
            state={{ focusAudit: true, auditEntryNotice: handoff.aToB.auditEntryNotice }}
            aria-label={`${labelA}：${sideName(selA.side)}对${sideName(selB.side)}`}
          >
            <Icon name="heart-pulse" />
            <span>{labelA}</span>
            <Icon name="arrow-right" />
          </Link>
        ) : (
          <span className="note duel-context-note">{handoff.aToB.reason}</span>
        )}
        {handoff.bToA.supported && handoff.bToA.href ? (
          <Link
            className="br-link-btn duel-audit-link"
            data-t="duel-audit-b"
            to={handoff.bToA.href}
            state={{ focusAudit: true, auditEntryNotice: handoff.bToA.auditEntryNotice }}
            aria-label={`${labelB}：${sideName(selB.side)}对${sideName(selA.side)}`}
          >
            <Icon name="heart-pulse" />
            <span>{labelB}</span>
            <Icon name="arrow-right" />
          </Link>
        ) : (
          <span className="note duel-context-note">{handoff.bToA.reason}</span>
        )}
      </div>
      {(handoff.sharedSummary || handoff.aOnlyNote || handoff.bOnlyNote) && (
        <div className="duel-audit-notes" data-t="duel-audit-notes">
          {handoff.sharedSummary && <p className="note duel-context-note">{handoff.sharedSummary}</p>}
          {handoff.aOnlyNote && <p className="note duel-context-note">{handoff.aOnlyNote}</p>}
          {handoff.bOnlyNote && <p className="note duel-context-note">{handoff.bOnlyNote}</p>}
        </div>
      )}
    </div>
  );
}
