import { useEffect, useRef } from 'react';
import type { Core } from '../../../data';
import type { MixedDuelInput, MixedSideInput } from '../../../domain/mixedDuelParams';
import { resolveExitDroppedTechs, type MixedSideView } from '../logic/mixedDuel';

const qtyText = (qty: string) => (/^[1-9]\d*$/.test(qty) ? qty : '数量待修正');

function SideLossList({ side, input, view, core }: { side: 'a' | 'b'; input: MixedSideInput; view: MixedSideView | null | undefined; core: Core }) {
  const label = side.toUpperCase();
  const first = input.rows[0];
  const extraRows = input.rows.slice(1);
  const buildings = input.buildings ?? [];
  const droppedTechs = resolveExitDroppedTechs(core, input, view);
  return (
    <section className="mix-exit-side" aria-label={`${label} 方保留与舍弃`}>
      <h3>{label} 方</h3>
      <p>
        保留　{first ? `${core.unitById[Number(first.uid)]?.zh ?? '待选择单位'} × ${qtyText(first.qty)}` : '缺少野战首行'}
      </p>
      {extraRows.length || buildings.length || droppedTechs.length ? (
        <div>
          <p>舍弃</p>
          <ul>
            {extraRows.map((row, index) => (
              <li key={`row-${index}`}>
                第 {index + 2} 行 {core.unitById[Number(row.uid)]?.zh ?? '待选择单位'} × {qtyText(row.qty)}
              </li>
            ))}
            {buildings.map((building, index) => {
              const meta = core.buildingById[Number(building.bid)];
              const garrison = (building.garrison ?? []).reduce((sum, group) => sum + (Number(group.qty) || 0), 0);
              return (
                <li key={`building-${index}`}>
                  {meta?.zh ?? '防御建筑'}
                  {garrison ? `（含驻军 ${garrison} 名）` : ''}
                </li>
              );
            })}
            {droppedTechs.length > 0 && (
              <li data-t={`mix-exit-${side}-dropped-techs`}>
                不再适用于首行的科技：{droppedTechs.map((id) => core.techById[id]?.zh ?? `编号 ${id}`).join('、')}
              </li>
            )}
          </ul>
        </div>
      ) : (
        <p>无额外配置</p>
      )}
    </section>
  );
}

export function MixedExitConfirm({
  input,
  view,
  core,
  invalidQtyText,
  onCancel,
  onConfirm,
}: {
  input: MixedDuelInput;
  view: { a: MixedSideView | null; b: MixedSideView | null } | null;
  core: Core;
  invalidQtyText?: string | null;
  onCancel: () => void;
  onConfirm: () => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    dialog.current?.showModal();
  }, []);
  return (
    <dialog
      className="mix-dialog"
      ref={dialog}
      aria-labelledby="mix-switch-title"
      aria-describedby="mix-switch-desc"
      onCancel={(e) => {
        e.preventDefault();
        onCancel();
      }}
    >
      <h2 id="mix-switch-title">切回单兵种？</h2>
      <p id="mix-switch-desc">{invalidQtyText ?? '群战记住双方当前首行人数。'}其余行、防御建筑、驻军及专属科技将舍弃，本次混编结果不保留。</p>
      <div className="mix-exit-lists">
        <SideLossList side="a" input={input.a} view={view?.a} core={core} />
        <SideLossList side="b" input={input.b} view={view?.b} core={core} />
      </div>
      <div className="bar">
        <button type="button" autoFocus onClick={onCancel}>
          取消，继续混编
        </button>
        <button type="button" className="pri" onClick={onConfirm}>
          确认，仅保留各第一行
        </button>
      </div>
    </dialog>
  );
}
