"use client";

import { useRef, useState, type FormEvent } from "react";
import { z } from "zod";
import { useGarage } from "@/entities/garage";
import { vehicleCategories } from "@/entities/vehicle";
import { isTransportUnitRole } from "@/shared/config";
import { useRole } from "@/entities/session";
import { useToast } from "@/shared/ui";
import { createRequest } from "../api/create-request";

const draftSchema = z.object({
  title: z.string().max(80),
  location: z.string().max(120),
  start: z.string(),
  end: z.string(),
  priority: z.enum(["normal", "urgent"]),
  branchId: z.string(),
  category: z.string(),
  preferredVehicleId: z.string(),
});

type Draft = z.infer<typeof draftSchema>;
const empty: Draft = {
  title: "",
  location: "",
  start: "13:00",
  end: "17:00",
  priority: "normal",
  branchId: "",
  category: "",
  preferredVehicleId: "",
};

export function useCreateRequest() {
  const { snapshot, setSnapshot } = useGarage();
  const { persona } = useRole();
  const { showToast } = useToast();
  const [open, setOpen] = useState(false);
  const [pending, setPending] = useState(false);
  const [draft, setDraft] = useState(empty);
  const [status, setStatus] = useState("");
  const storedDraft = useRef<string | null>(null);
  const key = "tyaga:request:v1:" + persona.staffId;
  const isTu = isTransportUnitRole(persona.role);
  const branches = snapshot?.branches ?? [];

  function fleetFor(branchId: string) {
    return snapshot?.fleet.filter((v) => v.branchId === branchId && v.status === "ready") ?? [];
  }

  function initial(saved?: Draft): Draft {
    const branchId =
      persona.branchId ??
      branches.find((item) => item.id === saved?.branchId)?.id ??
      branches[0]?.id ??
      "";
    const fleet = fleetFor(branchId);
    const categories = vehicleCategories(fleet);
    const category = categories.find((item) => item === saved?.category) ?? categories[0] ?? "";
    const preferredVehicleId =
      fleet.find((v) => v.id === saved?.preferredVehicleId && v.category === category)?.id ?? "";
    return { ...(saved ?? empty), branchId, category, preferredVehicleId };
  }

  function start() {
    try {
      const raw = localStorage.getItem(key);
      storedDraft.current = raw;
      const saved = raw ? draftSchema.safeParse(JSON.parse(raw)).data : undefined;
      const restored = initial(saved);
      setDraft(restored);
      const changed =
        saved &&
        (saved.preferredVehicleId !== restored.preferredVehicleId ||
          saved.category !== restored.category ||
          saved.branchId !== restored.branchId);
      setStatus(
        changed
          ? "Черновик восстановлен. Доступность техники изменилась, проверьте выбор."
          : saved
            ? "Черновик восстановлен"
            : "",
      );
    } catch {
      setDraft(initial());
      setStatus("Не удалось прочитать черновик");
    }
    setOpen(true);
  }

  function change(partial: Partial<Draft>) {
    if (pending) return;
    const next = { ...draft, ...partial };
    if (partial.branchId !== undefined || partial.category !== undefined)
      next.preferredVehicleId = "";
    if (partial.branchId !== undefined)
      next.category = vehicleCategories(fleetFor(next.branchId))[0] ?? "";
    setDraft(next);
    try {
      const serialized = JSON.stringify(next);
      localStorage.setItem(key, serialized);
      storedDraft.current = serialized;
      setStatus("Черновик сохранён на этом устройстве");
    } catch {
      setStatus("Браузер не разрешил сохранить черновик");
    }
  }

  function clear() {
    setDraft(initial());
    try {
      if (localStorage.getItem(key) === storedDraft.current) {
        localStorage.removeItem(key);
        storedDraft.current = null;
      } else {
        setStatus("Сохранён более новый черновик из другой вкладки");
        return;
      }
      setStatus("");
    } catch {
      setStatus("Не удалось удалить черновик");
    }
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (pending) return;
    setPending(true);
    try {
      const { title, location, start, end, category, priority, branchId, preferredVehicleId } =
        draft;
      const next = await createRequest({
        title,
        location,
        start,
        end,
        category,
        urgent: priority === "urgent",
        ...(isTu ? { branchId } : {}),
        ...(preferredVehicleId ? { preferredVehicleId } : {}),
      });
      setSnapshot(next);
      clear();
      setOpen(false);
      const created = next.requests[0];
      showToast({
        kind: "success",
        title: created
          ? "Заявка № " + created.id + " добавлена в очередь"
          : "Заявка добавлена в очередь",
      });
    } catch (err) {
      showToast({
        kind: "error",
        title: err instanceof Error ? err.message : "Ошибка создания заявки",
      });
    } finally {
      setPending(false);
    }
  }

  const fleet = fleetFor(draft.branchId);
  return {
    open,
    pending,
    draft,
    change,
    clear,
    status,
    categories: vehicleCategories(fleet),
    fleet,
    branches: isTu ? branches : undefined,
    start,
    close: () => {
      if (!pending) setOpen(false);
    },
    submit,
  };
}
