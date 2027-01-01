import { Search } from "lucide-react";
import type { Job } from "@/entities/garage";
import type { RequestItem } from "@/entities/request";
import { buildVehicleAssignments, countByStatus, FleetTable, type Status, type Vehicle } from "@/entities/vehicle";
import { Tabs, ui } from "@/shared/ui";
import { panels as styles } from "@/shared/styles";

export function FleetPanel({
  fleet,
  jobs = [],
  requests = [],
  filter,
  query,
  onFilter,
  onQuery,
  onSelect,
}: {
  fleet: Vehicle[];
  jobs?: Job[];
  requests?: RequestItem[];
  filter: "all" | Status;
  query: string;
  onFilter: (value: "all" | Status) => void;
  onQuery: (value: string) => void;
  onSelect: (id: string) => void;
}) {
  const counts = { all: fleet.length, ...countByStatus(fleet) };
  const assignments = buildVehicleAssignments(fleet.map((item) => item.id), jobs, requests);
  const search = query.trim().toLowerCase();
  const filtered = fleet.filter((vehicle) => {
    if (filter !== "all" && vehicle.status !== filter) return false;
    const job = assignments[vehicle.id];
    return [vehicle.name, vehicle.driver, vehicle.plate, vehicle.category, job?.title, job?.location]
      .join(" ").toLowerCase().includes(search);
  });

  return (
    <section className={styles.panel}>
      <div className={styles.toolbar}>
        <Tabs
          value={filter}
          onChange={onFilter}
          tabs={[
            { value: "all", label: "Вся техника", count: counts.all },
            { value: "working", label: "В работе", count: counts.working },
            { value: "ready", label: "Свободна", count: counts.ready },
            { value: "reserved", label: "Резерв", count: counts.reserved },
            { value: "service", label: "Сервис", count: counts.service },
          ]}
        />
        <label className={styles.search}>
          <Search size={17} />
          <input
            value={query}
            onChange={(event) => onQuery(event.target.value)}
            placeholder="Техника, номер, водитель, объект"
            aria-label="Поиск по парку"
          />
        </label>
      </div>
      {filtered.length ? (
        <FleetTable vehicles={filtered} assignments={assignments} onSelect={onSelect} />
      ) : (
        <div className={ui.empty}>
          <Search size={32} />
          <h3>{fleet.length === 0 ? "Парк пока пуст" : "Техника не найдена"}</h3>
          <p>
            {fleet.length === 0
              ? "Добавьте первую машину кнопкой выше — вручную или со скана ПТС/СТС."
              : "Попробуйте другое название или измените фильтр."}
          </p>
          {fleet.length > 0 && (
            <button
              className={ui.secondaryButton}
              onClick={() => {
                onQuery("");
                onFilter("all");
              }}
            >
              Показать весь парк
            </button>
          )}
        </div>
      )}
      <div className={styles.summary}>
        {filtered.length} из {fleet.length} единиц
      </div>
    </section>
  );
}
