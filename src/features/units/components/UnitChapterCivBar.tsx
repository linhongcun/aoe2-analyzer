/** 单位详情吸顶章节条与右端唯一文明选择器（复用共享 DetailChapterCivBar）。 */
import { useEffect } from 'react';
import type { Civ, Unit } from '../../../domain/types';
import { CivPicker, type CivPickerCloseReason } from '../../../shared/ui/CivPicker';
import { DetailChapterCivBar, type DetailChapterItem } from '../../../shared/ui/DetailChapterNav';
import { clearUnitCivGuide } from '../unitCivGuide';

export interface UnitChapterCivBarProps {
  readonly items: readonly DetailChapterItem[];
  readonly routeKey: string;
  readonly u: Unit;
  readonly owner: Unit;
  readonly selectedCivEn: string;
  readonly invalidCiv: Civ | null;
  readonly cannotTrain: boolean;
  readonly onChangeCiv: (en: string) => void;
  readonly onCloseCiv: (reason: CivPickerCloseReason) => void;
}

export function UnitChapterCivBar({
  items, routeKey, u, owner, selectedCivEn, invalidCiv, cannotTrain, onChangeCiv, onCloseCiv,
}: UnitChapterCivBarProps) {
  useEffect(() => clearUnitCivGuide, []);

  return (
    <DetailChapterCivBar
      items={items}
      routeKey={routeKey}
      className="ud-jump"
      itemClassName="ud-jump-btn"
      civLabelId="unitciv"
      trackTestId="unit-chapter-list"
      toggleTestId="unit-chapter-mobile-toggle"
    >
      <CivPicker
        id="unitciv" label="选择文明" value={invalidCiv ? invalidCiv.en : selectedCivEn} allowed={owner.civs}
        scope={{ kind: 'unit', name: u.zh }} none="不指定" invalid={cannotTrain} compactTrigger
        onChange={onChangeCiv} onClose={onCloseCiv}
      />
    </DetailChapterCivBar>
  );
}
