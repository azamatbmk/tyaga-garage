import type { GarageSnapshot } from "./types";

export const DOCUMENT_HORIZON_DAYS = 30;

export type DocumentAlert = {
  id: string;
  vehicleId: string;
  kind: "license" | "medical" | "inspection";
  title: string;
  who: string;
  detail: string;
  branchName: string;
  expiresAt: string;
  days: number | null;
};

function dayNumber(iso: string) {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso);
  if (!match) return null;
  const time = Date.parse(iso + "T00:00:00Z");
  if (!Number.isFinite(time) || new Date(time).toISOString().slice(0, 10) !== iso) return null;
  return time / 86_400_000;
}

export function formatDocumentDate(iso: string) {
  return dayNumber(iso) === null ? "—" : iso.split("-").reverse().join(".");
}

export function documentSummary(iso: string, today: string) {
  const expiry = dayNumber(iso);
  if (expiry === null) return "· срок не указан";
  const start = dayNumber(today);
  const date = "до " + formatDocumentDate(iso);
  if (start === null || expiry - start > DOCUMENT_HORIZON_DAYS) return date;
  return date + " · " + documentStatus(expiry - start);
}

export function documentStatus(days: number | null) {
  if (days === null) return "срок не указан";
  if (days < 0) return `просрочено на ${-days} дн.`;
  if (days === 0) return "истекает сегодня";
  return `через ${days} дн.`;
}

export function expiringDocuments(
  snapshot: Pick<GarageSnapshot, "date" | "fleet" | "drivers" | "branches">,
  horizonDays = DOCUMENT_HORIZON_DAYS,
): DocumentAlert[] {
  const todayValue = dayNumber(snapshot.date);
  if (todayValue == null) return [];
  const today = todayValue;
  const branchName = new Map(snapshot.branches.map((item) => [item.id, item.name]));
  const drivers = new Map(snapshot.drivers.map((item) => [item.id, item]));
  const seen = new Set<string>();
  const alerts: DocumentAlert[] = [];

  function consider(alert: Omit<DocumentAlert, "days">) {
    if (seen.has(alert.id)) return;
    const expiry = dayNumber(alert.expiresAt);
    const days = expiry === null ? null : expiry - today;
    if (days !== null && days > horizonDays) return;
    seen.add(alert.id);
    alerts.push({ ...alert, days });
  }

  for (const vehicle of snapshot.fleet) {
    const driver = drivers.get(vehicle.driverId);
    const branch = branchName.get(vehicle.branchId) ?? vehicle.branchId;
    if (driver && driver.id !== "d-unassigned") {
      consider({
        id: `license:${driver.id}`,
        vehicleId: vehicle.id,
        kind: "license",
        title: "Права",
        who: driver.fullName,
        detail: vehicle.plate,
        branchName: branch,
        expiresAt: driver.licenseExpiresAt,
      });
      consider({
        id: `medical:${driver.id}`,
        vehicleId: vehicle.id,
        kind: "medical",
        title: "Медосмотр",
        who: driver.fullName,
        detail: vehicle.plate,
        branchName: branch,
        expiresAt: driver.medicalExamExpiresAt,
      });
    }
    consider({
      id: `inspection:${vehicle.id}`,
      vehicleId: vehicle.id,
      kind: "inspection",
      title: "Техосмотр",
      who: vehicle.name,
      detail: vehicle.plate,
      branchName: branch,
      expiresAt: vehicle.inspectionExpiresAt,
    });
  }

  return alerts.sort(
    (left, right) =>
      (left.days ?? -Infinity) - (right.days ?? -Infinity) ||
      left.title.localeCompare(right.title, "ru"),
  );
}
