import { Link } from 'react-router-dom';
import { Icon } from '../../shared/ui/Icon';
import { Breadcrumbs } from '../../shared/ui/layout';
import { commitUrl, DATA_SOURCES as D, PATCH_NOTES, patchNoteUrl, REPO, versionLabel } from '../../shared/utils/dataInfo';
import './aboutData.css';

const NAMES: Record<string, string> = { dat: '游戏原版 .dat', aoe2techtree: 'aoe2techtree', halfon: 'halfon' };

/** #/about-data：数据来源、固定版本与补丁说明 */
export default function AboutData() {
  return (
    <section id="about-data" className="pane">
      <Breadcrumbs current="关于数据" />
      <p className="ds-kicker"><span className="ds-diamond" aria-hidden="true" />DATA PROVENANCE</p>
      <h1 className="page-heading">关于数据</h1>
      <section className="about-summary" aria-label="当前数据版本">
        <p>
          当前数据版本：<b data-t="data-version" className="num nw">{versionLabel(D)}</b>（{D.patch.name}；识别自 {D.patch.detectedFrom}）。最后更新：
          <span className="src-date num nw">{D.updated}</span>。
        </p>
        <p className="note">
          全部数值都能追溯到下列固定版本的上游数据；更新流程见{' '}
          <a href={`${REPO}/blob/main/docs/DATA-UPDATE.md`} target="_blank" rel="noopener noreferrer">
            docs/DATA-UPDATE.md
          </a>
          。游戏原版 .dat © Microsoft，本站只发布由它派生的数值，不分发该文件。
        </p>
      </section>
      <section className="about-card" aria-labelledby="about-sources-title">
        <h2 id="about-sources-title">固定数据来源</h2>
        <table className="stat src-table">
          <thead>
            <tr>
              <th>来源</th>
              <th>仓库@提交</th>
              <th>日期</th>
              <th>用途</th>
            </tr>
          </thead>
          <tbody>
            {Object.entries(D.sources).map(([k, s]) => (
              <tr key={k} data-t={'src-' + k}>
                <td data-label="来源">{NAMES[k] ?? k}</td>
                <td data-label="仓库@提交">
                  <a href={commitUrl(s)} target="_blank" rel="noopener noreferrer">
                    {s.repo}@{s.commit.slice(0, 7)}
                  </a>
                  {s.sha256 && (
                    <div className="note">
                      sha256 <code className="src-sha">{s.sha256}</code>
                    </div>
                  )}
                </td>
                <td data-label="日期" className="src-date">
                  {s.date}
                </td>
                <td data-label="用途">{s.use}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </section>
      <section className="about-card" aria-labelledby="about-patch-title">
        <h2 id="about-patch-title">补丁数据变化</h2>
        <ul className="about-patch-list ds-grid-3 ds-list-reset">
          {PATCH_NOTES.map((b) => (
            <li key={b}>
              <a href={patchNoteUrl(b)} target="_blank" rel="noopener noreferrer" data-t="patch-note">
                DE Update <span className="num nw">{b}</span>
              </a>
            </li>
          ))}
          <li>
            <a href={`${REPO}/blob/main/docs/reports/EFFECTS-AUDIT.md`} target="_blank" rel="noopener noreferrer">
              效果审计（.dat vs 手工规则）
            </a>
          </li>
        </ul>
      </section>
      <p className="about-actions">
        <Link to="/" className="btn btn-secondary">
          <Icon name="arrow-left" /> 返回首页
        </Link>
      </p>
    </section>
  );
}
