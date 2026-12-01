import { DATA_SOURCES } from '../../../shared/utils/dataInfo';
import { buildingArmourTable } from '../buildingArmours';

export function BuildingArmourDetails({
  armours,
  buildingId,
  open,
  onOpenChange,
}: {
  armours: unknown;
  buildingId: number;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const table = buildingArmourTable(armours);
  const patchBuild = DATA_SOURCES.patch?.build ?? '待确认';

  return (
    <details key={buildingId} className="bd-armour-details" open={open} onToggle={(event) => onOpenChange(event.currentTarget.open)}>
      <summary aria-label="基础护甲类别">
        <span>基础护甲类别</span>
        <span className="bd-armour-action" aria-hidden="true">
          <span className="bd-armour-action-expand">展开</span>
          <span className="bd-armour-action-collapse">收起</span>
        </span>
      </summary>
      {table.kind === 'unavailable' ? (
        <p className="bd-kicker">基础护甲类别资料暂缺，暂时无法判断有哪些类别。</p>
      ) : table.kind === 'empty' ? (
        <p className="bd-kicker">原表未列出基础护甲类别。</p>
      ) : (
        <>
          <table className="bd-armour-table" aria-label="基础护甲类别">
            <thead>
              <tr>
                <th scope="col">编号</th>
                <th scope="col">类别</th>
                <th scope="col">基础护甲</th>
              </tr>
            </thead>
            <tbody>
              {table.rows.map(({ classId, amount, label }) => (
                <tr key={classId}>
                  <td className="num nw">{classId}</td>
                  <td>{label?.trim() ? label : `类别 ${classId}`}</td>
                  <td className="num nw">{amount}</td>
                </tr>
              ))}
            </tbody>
          </table>
          <p className="bd-kicker">数值为 0 表示有该类别；未列出的类别，原表没有记录。</p>
          <p className="bd-kicker">
            DE <span className="num nw">{patchBuild}</span> · 未计文明与科技，不代表实际承伤。
          </p>
        </>
      )}
    </details>
  );
}
