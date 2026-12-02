"use client";

import { useRef, useState } from "react";
import { useGarage } from "@/entities/garage";
import type { Vehicle } from "@/entities/vehicle";
import { useToast } from "@/shared/ui";
import { startService } from "../api/start-service";

export function useStartService() {
  const { setSnapshot } = useGarage();
  const { showToast } = useToast();
  const [pending, setPending] = useState(false);
  const pendingRef = useRef(false);

  async function start(vehicle: Vehicle) {
    if (pendingRef.current) return;
    pendingRef.current = true;
    setPending(true);
    try {
      const next = await startService(vehicle.id);
      setSnapshot(next);
      showToast({ kind: "success", title: `${vehicle.name} на обслуживании` });
    } catch (err) {
      showToast({
        kind: "error",
        title: err instanceof Error ? err.message : "Не удалось отправить на обслуживание",
      });
    } finally {
      pendingRef.current = false;
      setPending(false);
    }
  }

  return { start, pending };
}
