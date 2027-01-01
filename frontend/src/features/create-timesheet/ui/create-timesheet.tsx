"use client";

import { type FormEvent, useState } from "react";
import { Plus } from "lucide-react";
import { useGarage, type GarageSnapshot, type TimesheetEntry } from "@/entities/garage";
import { garageRequest } from "@/shared/api";
import { Modal, SelectField, ui, useToast } from "@/shared/ui";
import { overlays as styles } from "@/shared/styles";

export const TIMESHEET_LABELS = {
  regular: "Рабочие часы",
  overtime: "Сверхурочные",
  weekend: "Выходной",
} satisfies Record<TimesheetEntry["type"], string>;

export function CreateTimesheet({
  view,
  month,
  onMonth,
}: {
  view: GarageSnapshot;
  month: string;
  onMonth: (month: string) => void;
}) {
  const { setSnapshot } = useGarage();
  const { showToast } = useToast();
  const [open, setOpen] = useState(false);
  const [branchId, setBranchId] = useState(view.branch.id);
  const [driverId, setDriverId] = useState("");
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");
  const fleet = view.fleet.filter((v) => v.branchId === branchId);
  const current = new Set(fleet.map((v) => v.driverId));
  const names = new Map(
    view.drivers
      .filter((d) => current.has(d.id) && d.id !== "d-unassigned")
      .map((d) => [d.id, d.fullName]),
  );
  const sheets = new Map(
    view.waybills
      .filter((w) => w.branchId === branchId && w.requestId != null)
      .map((w) => [w.requestId, w]),
  );
  const requests = view.requests.filter((r) => r.branchId === branchId);
  for (const request of requests) {
    const sheet = sheets.get(request.id);
    if (sheet && sheet.driverId !== "d-unassigned" && !names.has(sheet.driverId)) {
      names.set(sheet.driverId, sheet.driverName);
    }
  }
  const drivers = Array.from(names, ([value, label]) => ({ value, label }));
  const selected = names.has(driverId) ? driverId : (drivers[0]?.value ?? "");
  const historical = !current.has(selected);
  const assignments = requests.filter((r) => {
    const sheet = sheets.get(r.id);
    return sheet
      ? sheet.driverId === selected
      : fleet.some((v) => v.id === r.assigned && v.driverId === selected);
  });
  function close() {
    if (!pending) setOpen(false);
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (pending || !selected) return;
    const data = new FormData(event.currentTarget);
    const workDate = String(data.get("date"));
    const requestId = data.get("requestId");
    setPending(true);
    setError("");
    try {
      const result = await garageRequest("/api/timesheet", {
        method: "POST",
        body: JSON.stringify({
          driverId: selected,
          branchId,
          workDate,
          hours: Number(data.get("hours")),
          type: data.get("type"),
          note: data.get("note"),
          requestId: requestId ? Number(requestId) : undefined,
        }),
      });
      setSnapshot(result);
      onMonth(workDate.slice(0, 7));
      setOpen(false);
      showToast({ kind: "success", title: "Часы внесены в табель" });
    } catch (err) {
      setError(err instanceof Error ? err.message : "Не удалось сохранить запись");
    } finally {
      setPending(false);
    }
  }

  return (
    <>
      <button
        className={ui.primaryButton}
        type="button"
        onClick={() => {
          setError("");
          setOpen(true);
        }}
      >
        <Plus size={18} />
        Добавить в табель
      </button>
      <Modal open={open} onClose={close}>
        <div
          className={styles.dialog}
          role="dialog"
          aria-modal="true"
          aria-labelledby="timesheet-title"
        >
          <h2 id="timesheet-title">Новая запись в табеле</h2>
          <form className={styles.form} onSubmit={submit}>
            {view.branches.length > 1 && (
              <SelectField
                label="Подразделение"
                value={branchId}
                onChange={(id) => {
                  setBranchId(id);
                  setDriverId("");
                  setError("");
                }}
                options={view.branches.map((b) => ({ value: b.id, label: b.name }))}
              />
            )}
            <SelectField
              label="Водитель"
              value={selected}
              onChange={setDriverId}
              options={drivers}
            />
            {!selected && (
              <p className={ui.muted}>
                Сначала закрепите водителя за техникой этого подразделения.
              </p>
            )}
            <div className={styles.formRow}>
              <label className={ui.formField}>
                Дата работы
                <input
                  type="date"
                  name="date"
                  defaultValue={view.date.startsWith(month) ? view.date : month + "-01"}
                  required
                />
              </label>
              <label className={ui.formField}>
                Часы
                <input
                  type="number"
                  step="0.01"
                  min="0.01"
                  max="24"
                  name="hours"
                  defaultValue="8"
                  required
                />
              </label>
            </div>
            <label className={ui.formField}>
              Тип работы
              <select name="type">
                {Object.entries(TIMESHEET_LABELS).map(([id, label]) => (
                  <option key={id} value={id}>
                    {label}
                  </option>
                ))}
              </select>
            </label>
            <label className={ui.formField}>
              Заявка
              <select name="requestId" key={branchId + ":" + selected} required={historical}>
                <option value="" disabled={historical}>
                  {historical ? "Выберите заявку из путевого листа" : "Без привязки"}
                </option>
                {assignments.map((r) => (
                  <option key={r.id} value={r.id}>
                    № {r.id} · {r.title}
                  </option>
                ))}
              </select>
            </label>
            <label className={ui.formField}>
              Примечание
              <input name="note" maxLength={240} />
            </label>
            {error && (
              <p className={ui.errorText} role="alert">
                {error}
              </p>
            )}
            <div className={styles.formRow}>
              <button
                type="button"
                className={ui.secondaryButton}
                disabled={pending}
                onClick={close}
              >
                Отмена
              </button>
              <button type="submit" className={ui.primaryButton} disabled={!selected || pending}>
                Сохранить
              </button>
            </div>
          </form>
        </div>
      </Modal>
    </>
  );
}
