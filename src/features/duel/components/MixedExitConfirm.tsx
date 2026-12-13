import { useEffect, useRef } from 'react';
import type { Core } from '../../../data';
import type { MixedDuelInput, MixedSideInput } from '../../../domain/mixedDuelParams';

const qtyText = (qty: string) => (/^[1-9]\d*$/.test(qty) ? qty : '数量待修正');

function SideLossList({ side, input, core }: { side: 'a' | 'b'; input: MixedSideInput; core: Core }) {
  const label = side.toUpperCase();
  const first = input.rows[0];
  const extraRows = input.rows.slice(1);
  const buildings = input.buildings ?? [];
  return (
    <section className="mix-exit-side" aria-label={`${label} 方保留与舍弃`}>
      <h3>{label} 方</h3>
      <p>
        保留　{first ? `${core.unitById[Number(first.uid)]?.zh ?? '待选择单位'} × ${qtyText(first.qty)}` : '缺少野战首行'}
      </p>
      {extraRows.length || buildings.length ? (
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
            {input.techs.length > 0 && <li>仅适用于被舍弃对象的专属科技</li>}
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
  core,
  invalidQtyText,
  onCancel,
  onConfirm,
}: {
  input: MixedDuelInput;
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
        <SideLossList side="a" input={input.a} core={core} />
        <SideLossList side="b" input={input.b} core={core} />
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
