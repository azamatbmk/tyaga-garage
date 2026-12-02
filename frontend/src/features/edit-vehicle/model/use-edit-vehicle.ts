"use client";

import { useRef, useState } from "react";
import { useGarage } from "@/entities/garage";
import { useToast } from "@/shared/ui";
import { updateVehicle, type UpdateVehicleBody } from "../api/update-vehicle";

export function useEditVehicle() {
  const { setSnapshot } = useGarage();
  const { showToast } = useToast();
  const [saving, setSaving] = useState(false);
  const savingRef = useRef(false);

  async function save(vehicleId: string, body: UpdateVehicleBody) {
    if (savingRef.current) return false;
    savingRef.current = true;
    setSaving(true);
    try {
      const next = await updateVehicle(vehicleId, body);
      setSnapshot(next);
      showToast({ kind: "success", title: "Карточка сохранена" });
      return true;
    } catch (err) {
      showToast({
        kind: "error",
        title: err instanceof Error ? err.message : "Не удалось сохранить карточку",
      });
      return false;
    } finally {
      savingRef.current = false;
      setSaving(false);
    }
  }

  return { save, saving };
}
