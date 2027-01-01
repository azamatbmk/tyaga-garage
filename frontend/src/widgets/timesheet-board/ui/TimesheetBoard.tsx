import { Table2 } from "lucide-react";
import { useState } from "react";
import type { GarageSnapshot } from "@/entities/garage";
import { CreateTimesheet, TIMESHEET_LABELS } from "@/features/create-timesheet";
import { ui } from "@/shared/ui";
import { panels as styles } from "@/shared/styles";

export function TimesheetBoard({ view }: { view: GarageSnapshot }) {
  const [month, setMonth] = useState(view.date.slice(0, 7));
  const entries = view.timesheet.filter((entry) => entry.month === month);
  const total = entries.reduce((sum, entry) => sum + Math.round(entry.hours * 100), 0) / 100;
  return (
    <>
      <div className={styles.requestsToolbar}>
        <label className={ui.formField}>
          Месяц
          <input
            type="month"
            value={month}
            onChange={(e) => {
              if (/^\d{4}-(0[1-9]|1[0-2])$/.test(e.target.value)) setMonth(e.target.value);
            }}
          />
        </label>
        <span className={ui.muted}>Итого за месяц · {total.toLocaleString("ru-RU")} ч</span>
        <CreateTimesheet view={view} month={month} onMonth={setMonth} />
      </div>
      {entries.length === 0 ? (
        <div className={`${styles.panel} ${ui.empty}`}>
          <Table2 size={36} />
          <h3>Записей в табеле нет</h3>
          <p>Добавьте рабочие часы, сверхурочные или выходные за выбранный месяц.</p>
        </div>
      ) : (
        <div className={styles.simpleTableWrap}>
          <table className={styles.simpleTable}>
            <thead>
              <tr>
                <th>Дата</th>
                {view.branches.length > 1 && <th>Подразделение</th>}
                <th>Водитель</th>
                <th>Тип</th>
                <th>Часы</th>
                <th>Заявка</th>
                <th>Примечание</th>
              </tr>
            </thead>
            <tbody>
              {entries.map((entry) => {
                const driver = view.drivers.find((item) => item.id === entry.driverId);
                return (
                  <tr key={entry.id}>
                    <td>{entry.workDate?.split("-").reverse().join(".") ?? entry.month}</td>
                    {view.branches.length > 1 && (
                      <td>{view.branches.find((b) => b.id === entry.branchId)?.name ?? "—"}</td>
                    )}
                    <td>{entry.driverName ?? driver?.fullName ?? entry.driverId}</td>
                    <td>{TIMESHEET_LABELS[entry.type]}</td>
                    <td className={ui.mono}>{entry.hours}</td>
                    <td className={ui.mono}>{entry.requestId ? `№ ${entry.requestId}` : "—"}</td>
                    <td>{entry.note}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </>
  );
}
