interface FormationAgeNoticeProps {
  readonly text: string;
  readonly onDismiss: () => void;
}

const RESET_GROUPS = ['已重置路线、', '对手、调整、', '研究、人数和生产建筑。'] as const;

export function FormationAgeNotice({ text, onDismiss }: FormationAgeNoticeProps) {
  const firstSentenceEnd = text.indexOf('。') + 1;
  const lead = firstSentenceEnd > 0 ? text.slice(0, firstSentenceEnd) : text;
  const rest = firstSentenceEnd > 0 ? text.slice(firstSentenceEnd) : '';
  const groupedRest = rest === RESET_GROUPS.join('');
  return (
    <div className="fm-switch-notice fm-age-notice">
      <span className="fm-age-notice-text" role="status" data-testid="fm-switch-notice">
        <strong className="fm-age-notice-lead">{lead}</strong>
        {groupedRest ? (
          <>
            <span className="fm-age-notice-reset-part">{RESET_GROUPS[0]}</span>
            <span className="fm-age-notice-reset-part">{RESET_GROUPS[1]}</span>
            <span className="fm-age-notice-reset-part">{RESET_GROUPS[2]}</span>
          </>
        ) : (
          rest
        )}
      </span>
      <button type="button" className="fm-btn fm-btn-sm fm-age-notice-dismiss" onClick={onDismiss}>
        知道了
      </button>
    </div>
  );
}
