/** Standalone 1v1 no-trade heuristic model page (issue 2643). */
import { DashboardBoardShell } from '../components/DashboardBoardShell';
import NoGoldView from '../views/NoGoldView';
import WindowsView from '../views/WindowsView';

export default function CivModelPage() {
  return (
    <DashboardBoardShell slug="civ-model">
      {(props) => (props.subTab === 'nogold' ? <NoGoldView {...props} /> : <WindowsView {...props} />)}
    </DashboardBoardShell>
  );
}
