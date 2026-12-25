/** 建筑详情吸顶章节导航条与唯一文明选择器（复用共享 DetailChapterCivBar）。 */
import { CivPicker, type CivPickerCloseReason } from '../../../shared/ui/CivPicker';
import { DetailChapterCivBar, type DetailChapterItem } from '../../../shared/ui/DetailChapterNav';

export interface BuildingChapterCivBarProps {
  readonly items: readonly DetailChapterItem[];
  readonly routeKey: string;
  readonly buildingId: number;
  readonly buildingZh: string;
  readonly allowedCivs: readonly string[];
  readonly civ: string | null;
  readonly invalidCiv: boolean;
  readonly emptyText?: string;
  readonly onChangeCiv: (en: string) => void;
  readonly onCloseCiv: (reason: CivPickerCloseReason) => void;
}

export function BuildingChapterCivBar({
  items, routeKey, buildingId, buildingZh, allowedCivs, civ, invalidCiv, emptyText, onChangeCiv, onCloseCiv,
}: BuildingChapterCivBarProps) {
  return (
    <DetailChapterCivBar
      items={items}
      routeKey={routeKey}
      className="bd-jump"
      itemClassName="bd-jump-btn"
      civLabelId="building-civ"
      trackTestId="building-chapter-track"
      civTestId="building-chapter-civ"
      toggleTestId="building-chapter-mobile-toggle"
      lockItemIds={['building-workspace']}
    >
      <CivPicker
        key={buildingId}
        id="building-civ"
        label="选择文明"
        value={civ ?? ''}
        onChange={onChangeCiv}
        onClose={onCloseCiv}
        allowed={allowedCivs}
        scope={{ kind: 'building', name: buildingZh }}
        none="未指定文明"
        emptyText={emptyText}
        invalid={invalidCiv}
        compactTrigger
      />
    </DetailChapterCivBar>
  );
}
