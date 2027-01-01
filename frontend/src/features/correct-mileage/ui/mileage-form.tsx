"use client";

import { type FormEvent, useState } from "react";
import { useGarage } from "@/entities/garage";
import type { Vehicle } from "@/entities/vehicle";
import { garageRequest } from "@/shared/api";
import { ui, useToast } from "@/shared/ui";
import { overlays } from "@/shared/styles";

export function MileageForm({ vehicle }: { vehicle: Vehicle }) {
  const { setSnapshot } = useGarage();
  const { showToast } = useToast();
  const [pending, setPending] = useState(false);
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (pending) return;
    const mileage = Number(new FormData(event.currentTarget).get("mileage"));
    setPending(true);
    try {
      setSnapshot(
        await garageRequest("/api/fleet/" + encodeURIComponent(vehicle.id) + "/mileage", {
          method: "PATCH",
          body: JSON.stringify({ mileage, expectedMileage: vehicle.mileage ?? null }),
        }),
      );
      showToast({ kind: "success", title: "Пробег обновлён" });
    } catch (err) {
      showToast({ kind: "error", title: err instanceof Error ? err.message : "Ошибка сохранения" });
    } finally {
      setPending(false);
    }
  }
  return (
    <form className={overlays.form} onSubmit={submit}>
      <label className={ui.formField}>
        Пробег, км
        <input
          required
          type="number"
          min={0}
          step={1}
          max={99999999}
          name="mileage"
          defaultValue={vehicle.mileage}
        />
      </label>
      <p className={ui.muted}>
        Новое показание будет подставлено в следующий путевой лист. Выданные листы сохранят прежние
        значения.
      </p>
      <button type="submit" className={ui.secondaryButton} disabled={pending}>
        Скорректировать пробег
      </button>
    </form>
  );
}
