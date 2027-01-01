import type { useCreateRequest } from "../model/use-create-request";
import { AddressField } from "./address-field";
import { Plus, X } from "lucide-react";
import { STATUS } from "@/entities/vehicle";
import { Modal, SelectField, ui } from "@/shared/ui";
import { overlays as styles } from "@/shared/styles";

export function CreateRequestDialog({ create }: { create: ReturnType<typeof useCreateRequest> }) {
  const {
    open,
    pending,
    branches,
    draft,
    change,
    categories,
    fleet,
    close: onClose,
    submit: onSubmit,
  } = create;
  const { branchId, category, priority, preferredVehicleId } = draft;
  const plateOptions = fleet
    .filter((item) => item.category === category && item.status === "ready")
    .map((item) => ({
      value: item.id,
      label: `${item.plate} · ${item.name} · ${STATUS[item.status].short}`,
    }));

  return (
    <Modal open={open} onClose={onClose}>
      <div className={styles.dialog} role="dialog" aria-modal="true" aria-labelledby="create-title">
        <div className={styles.kicker}>
          <span className={styles.dialogIcon}>
            <Plus size={23} />
          </span>
          <button className={ui.iconButton} aria-label="Закрыть новую заявку" onClick={onClose}>
            <X size={20} />
          </button>
        </div>
        <h2 id="create-title">Новая заявка</h2>
        <p className={styles.description} role="status">
          {create.status || "Черновик сохраняется автоматически"}
        </p>
        <form onSubmit={onSubmit} className={styles.form}>
          {branches && (
            <SelectField
              label="Подразделение"
              value={branchId}
              onChange={(branchId) => change({ branchId })}
              options={branches.map((item) => ({ value: item.id, label: item.name }))}
            />
          )}
          <label className={ui.formField}>
            Какие работы нужно выполнить?
            <input
              required
              maxLength={80}
              name="title"
              value={draft.title}
              onChange={(e) => change({ title: e.target.value })}
              placeholder="Например, разработка котлована"
            />
          </label>
          <AddressField value={draft.location} onChange={(location) => change({ location })} />
          <SelectField
            label="Тип техники"
            value={category}
            onChange={(category) => change({ category })}
            options={categories.map((item) => ({ value: item, label: item }))}
          />
          <SelectField
            label="Машина по госномеру"
            value={preferredVehicleId}
            onChange={(preferredVehicleId) => change({ preferredVehicleId })}
            options={[{ value: "", label: "Любая свободная этого типа" }, ...plateOptions]}
          />
          <div className={styles.formRow}>
            <label className={ui.formField}>
              Начало
              <input
                type="time"
                name="start"
                value={draft.start}
                onChange={(e) => change({ start: e.target.value })}
                step={900}
                required
              />
            </label>
            <label className={ui.formField}>
              Окончание
              <input
                type="time"
                name="end"
                value={draft.end}
                onChange={(e) => change({ end: e.target.value })}
                step={900}
                required
              />
            </label>
          </div>
          <SelectField
            label="Приоритет"
            value={priority}
            onChange={(priority: typeof draft.priority) => change({ priority })}
            options={[
              { value: "normal", label: "Обычный" },
              { value: "urgent", label: "Приоритетная заявка" },
            ]}
          />
          <button className={`${ui.primaryButton} ${ui.wide}`} type="submit" disabled={pending}>
            <Plus size={18} />
            Создать заявку
          </button>
          <div className={styles.formRow}>
            <button
              type="button"
              className={ui.secondaryButton}
              disabled={pending}
              onClick={onClose}
            >
              Продолжить позже
            </button>
            <button
              type="button"
              className={ui.textButton}
              disabled={pending}
              onClick={() => create.clear()}
            >
              Очистить черновик
            </button>
          </div>
        </form>
      </div>
    </Modal>
  );
}
