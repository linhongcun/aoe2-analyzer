import { Link } from 'react-router-dom';
import { Icon } from '../../shared/ui/Icon';
import { Breadcrumbs } from '../../shared/ui/layout';
import { commitUrl, DATA_SOURCES as D, PATCH_NOTES, patchNoteUrl, REPO, versionLabel } from '../../shared/utils/dataInfo';
import { appVersion } from '../../shared/utils/feedback';
import './aboutData.css';

const NAMES: Record<string, string> = { dat: '游戏原版 .dat', aoe2techtree: 'aoe2techtree', halfon: 'halfon' };

/** #/about-data：数据来源、固定版本与补丁说明 */
export default function AboutData() {
  return (
    <section id="about-data" className="pane">
      <Breadcrumbs current="关于数据" />
      <h1 className="page-heading">关于数据</h1>
      <section className="about-summary" aria-label="当前版本元数据">
        <div className="about-meta-grid">
          <div className="about-meta-item about-meta-app">
            <span className="about-meta-label">应用版本</span>
            <strong className="about-meta-value num nw">{appVersion()}</strong>
          </div>
          <div className="about-meta-item about-meta-patch">
            <span className="about-meta-label">游戏补丁与日期</span>
            <strong data-t="data-version" className="about-meta-value num nw">
              {versionLabel(D)}
            </strong>
          </div>
          <div className="about-meta-item about-meta-updated">
            <span className="about-meta-label">数据更新时间</span>
            <strong className="about-meta-value num nw">{D.updated}</strong>
          </div>
          <div className="about-meta-item about-meta-build">
            <span className="about-meta-label">构建号</span>
            <strong className="about-meta-value num nw">{__BUILD__}</strong>
          </div>
        </div>
        <p className="about-meta-note">补丁依据 {D.patch.detectedFrom}。</p>
      </section>
      <section className="about-card" aria-labelledby="about-sources-title">
        <h2 id="about-sources-title">固定数据来源</h2>
        <p className="note">游戏原版 .dat © Microsoft。本站只发布由它派生的数值，不分发该文件。</p>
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
          <li>
            <a href={`${REPO}/blob/main/docs/DATA-UPDATE.md`} target="_blank" rel="noopener noreferrer">
              数据更新流程 <Icon name="external-link" />
            </a>
          </li>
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
