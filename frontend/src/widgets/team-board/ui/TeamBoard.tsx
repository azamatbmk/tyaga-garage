import { ArrowUpRight } from "lucide-react";
import type { Dispatcher } from "@/entities/garage";
import { StatusBadge, type Vehicle } from "@/entities/vehicle";
import { Avatar, ui } from "@/shared/ui";
import { panels as styles } from "@/shared/styles";

export function TeamBoard({
  dispatchers,
  fleet,
  onSelect,
}: {
  dispatchers: Dispatcher[];
  fleet: Vehicle[];
  onSelect: (id: string) => void;
}) {
  return (
    <>
      <div className={styles.sectionTitle}>
        <h2>Диспетчеры</h2>
      </div>
      <div className={styles.dispatchers}>
        {dispatchers.map((dispatcher) => (
          <article className={`${styles.panel} ${styles.dispatcher}`} key={dispatcher.name}>
            <div className={styles.dispatcherTop}>
              <Avatar
                initials={dispatcher.initials}
                color={dispatcher.color}
                size="large"
              />
            </div>
            <h2>{dispatcher.name}</h2>
            <p>{dispatcher.role}</p>
          </article>
        ))}
      </div>
      <div className={`${styles.sectionTitle} ${styles.crewHeading}`}>
        <h2>Водители и машинисты</h2>
        <span className={ui.muted}>Закреплены за техникой</span>
      </div>
      <section className={styles.panel}>
        <table className={ui.table}>
          <thead>
            <tr>
              <th>Сотрудник</th>
              <th>Техника</th>
              <th>Занятость</th>
              <th>
                <span className={ui.srOnly}>Карточка</span>
              </th>
            </tr>
          </thead>
          <tbody>
            {fleet.map((vehicle) => (
              <tr key={vehicle.id}>
                <td>
                  <span className={ui.driverCell}>
                    <Avatar initials={vehicle.initials} />
                    <strong>{vehicle.driver}</strong>
                  </span>
                </td>
                <td>
                  {vehicle.name}
                  <small className={styles.cellSmall}>{vehicle.category}</small>
                </td>
                <td>
                  <StatusBadge status={vehicle.status} />
                </td>
                <td>
                  <button
                    className={ui.iconButton}
                    onClick={() => onSelect(vehicle.id)}
                    aria-label={`Открыть технику: ${vehicle.driver}`}
                  >
                    <ArrowUpRight size={18} />
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </section>
    </>
  );
}
