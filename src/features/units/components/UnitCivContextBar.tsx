/** 单位详情页顶唯一文明上下文栏：标签、可训练范围限定选择器与范围说明。 */
import { useEffect } from 'react';
import { civByEn, civs } from '../../../data';
import type { Civ, Unit, UnitForm } from '../../../domain/types';
import { CivPicker, type CivPickerCloseReason } from '../../../shared/ui/CivPicker';
import { clearUnitCivGuide } from '../unitCivGuide';

interface UnitCivContextBarProps {
  readonly u: Unit;
  readonly alternate: UnitForm | undefined;
  readonly context: Civ | undefined;
  readonly canTrain: boolean;
  readonly onChangeCiv: (en: string) => void;
  readonly onCloseCiv: (reason: CivPickerCloseReason) => void;
}

export function UnitCivContextBar({ u, alternate, context, canTrain, onChangeCiv, onCloseCiv }: UnitCivContextBarProps) {
  useEffect(() => clearUnitCivGuide, []);
  const totalCivs = civs.length;
  const singleCiv = u.civs.length === 1 ? civByEn(u.civs[0] ?? '') : undefined;

  return (
    <div className="ud-civ ds-row-wrap">
      {!alternate && (
        <div className="ud-civ-pick ds-row-wrap">
          <label htmlFor="unitciv" className="ud-civ-label">
            选择文明
          </label>
          <CivPicker
            id="unitciv"
            label="选择文明"
            value={context?.en ?? ''}
            allowed={u.civs}
            scope={{ kind: 'unit', name: u.zh }}
            none="不指定"
            invalid={Boolean(context && !canTrain)}
            onChange={onChangeCiv}
            onClose={onCloseCiv}
          />
          {u.civs.length > 0 && (
            <span className="ud-civ-scope ds-text2-xs" data-t="unit-civ-scope">
              {u.civs.length === 1 ? (
                `仅${singleCiv?.zh ?? u.civs[0]}可训练`
              ) : u.civs.length >= totalCivs ? (
                <>
                  全部 <span className="num nw">{totalCivs}</span> 个文明可训练
                </>
              ) : (
                <>
                  仅 <span className="num nw">{u.civs.length}</span> 个文明可训练
                </>
              )}
            </span>
          )}
        </div>
      )}
      <p className="ud-kicker">
        目录基础值，未计文明加成与科技。
        {alternate &&
          (alternate.kind === 'dismount'
            ? '有效攻防与科技模拟见下方「科技模拟器」；下马后不可单独升级，训练建筑与造价归属骑乘原单位。'
            : '有效攻防与科技模拟见下方「科技模拟器」；训练建筑与造价归属原单位。')}
      </p>
      {context && !canTrain && (
        <p className="ud-kicker ud-cannot-train ds-tone-warn" data-t="cannot-train">
          该文明无法训练本单位
        </p>
      )}
    </div>
  );
}
