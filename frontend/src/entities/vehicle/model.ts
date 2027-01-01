import type { Status, Vehicle } from "@/shared/api";

export type { Status, Vehicle };

export const STATUS: Record<Status, { label: string; short: string }> = {
  working: { label: "На объекте", short: "Работает" },
  ready: { label: "Готова к выезду", short: "Свободна" },
  reserved: { label: "В резерве", short: "Резерв" },
  service: { label: "На обслуживании", short: "Сервис" },
};

/** Заявку можно поставить в очередь, даже если свободных машин пока нет. */
export const REQUEST_CATEGORIES = [
  "Экскаватор-погрузчик",
  "Экскаватор",
  "Самосвал",
  "Автокран",
  "Мини-погрузчик",
  "Бульдозер",
  "Погрузчик",
  "Автогрейдер",
  "Каток",
] as const;

export function vehicleCategories(fleet: Vehicle[]) {
  const available = new Set(fleet.map((vehicle) => vehicle.category));
  return [...REQUEST_CATEGORIES].sort((a, b) => Number(available.has(b)) - Number(available.has(a)));
}

export function countByStatus(fleet: Vehicle[]) {
  return {
    working: fleet.filter((item) => item.status === "working").length,
    ready: fleet.filter((item) => item.status === "ready").length,
    reserved: fleet.filter((item) => item.status === "reserved").length,
    service: fleet.filter((item) => item.status === "service").length,
  };
}
