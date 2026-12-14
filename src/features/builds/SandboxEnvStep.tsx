/** 沙盘「1 初始情况」顶部文明选择器（地图五选由同卡内 SandboxMapSelector 承接）。 */
import { Link } from 'react-router-dom';
import type { Civ } from '../../domain/types';
import { CivPicker } from '../../shared/ui/CivPicker';
import { Icon } from '../../shared/ui/Icon';
import { customCivSummary } from './custom/customCivSummary';

export function SandboxEnvStep({
  activeCiv,
  onSelectCiv,
}: {
  activeCiv: Civ | undefined;
  onSelectCiv: (en: string) => void;
}) {
  return (
    <div className="sbx-env-bar" role="group" aria-label="文明选择">
      <div className="sbx-env-row">
        <div className="sbx-env-civ">
          <span className="sbx-env-label">文明</span>
          <div className="sbx-env-civ-picker">
            <CivPicker id="bociv" label="文明" none="通用文明" value={activeCiv?.en ?? ''} onChange={onSelectCiv} />
          </div>
          {activeCiv && (
            <div className="sbx-env-actions">
              <Link className="sbx-env-action" to={`/civ/${encodeURIComponent(activeCiv.en)}`} aria-label={`查看${activeCiv.zh}详情`}>
                详情
                <Icon name="arrow-right" />
              </Link>
              <button
                type="button"
                className="sbx-env-action is-ghost is-icon"
                aria-label="清除当前文明，恢复通用预览"
                onClick={() => onSelectCiv('')}
              >
                <Icon name="x" />
              </button>
            </div>
          )}
        </div>
      </div>

      {activeCiv && (
        <div className="bo-civ-summary sbx-env-meta">
          {customCivSummary(activeCiv).map((line) => (
            <p key={line}>{line}</p>
          ))}
        </div>
      )}
    </div>
  );
}
