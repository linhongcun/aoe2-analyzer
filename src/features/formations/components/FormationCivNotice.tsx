interface FormationCivNoticeProps {
  readonly text: string;
  readonly onDismiss: () => void;
}

export function FormationCivNotice({ text, onDismiss }: FormationCivNoticeProps) {
  return (
    <div className="fm-switch-notice">
      <span role="status" data-testid="fm-switch-notice">
        {text}
      </span>
      <button type="button" className="fm-btn fm-btn-sm" onClick={onDismiss}>
        知道了
      </button>
    </div>
  );
}
