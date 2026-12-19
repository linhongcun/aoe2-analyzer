import FeedbackLink from '../shared/ui/FeedbackLink';
import { FEEDBACK_NOTE, SiteVersionInfo, SourceUsageStatement } from '../shared/ui/SiteInfo';

export function SiteFooter() {
  return (
    <footer className="editorial-footer">
      <div className="footer-inner">
        <div className="fbfoot footer-grid">
          <section className="footer-brand" aria-label="站点定位">
            <strong>帝国时代 II 分析器</strong>
            <span>非官方玩家开源工具 · 与 Microsoft / World's Edge 无关联</span>
          </section>
          <section className="footer-feedback" aria-label="反馈">
            <div className="footer-feedback-actions">
              <FeedbackLink />
              <FeedbackLink kind="feature" />
            </div>
            <p className="footer-feedback-note">{FEEDBACK_NOTE}</p>
          </section>
          <section className="footer-version" aria-label="版本">
            <SiteVersionInfo />
          </section>
        </div>
        <details className="footer-sources">
          <summary>资料来源与使用声明</summary>
          <SourceUsageStatement />
        </details>
      </div>
    </footer>
  );
}
