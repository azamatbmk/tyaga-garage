"use client";

import { useState } from "react";
import { useGarage, type Waybill } from "@/entities/garage";
import { useToast } from "@/shared/ui";
import { createWaybill } from "../api/create-waybill";
import { updateWaybill } from "../api/update-waybill";
import type { WaybillFormValues } from "./types";

export function useIssueWaybill() {
  const { snapshot, setSnapshot } = useGarage();
  const { showToast } = useToast();
  const [pending, setPending] = useState(false);
  const [open, setOpen] = useState(false);
  const [mode, setMode] = useState<"create" | "edit">("create");
  const [editing, setEditing] = useState<Waybill | null>(null);
  const [requestId, setRequestId] = useState<number | null>(null);

  function startCreate(nextRequestId?: number) {
    setMode("create");
    setEditing(null);
    setRequestId(nextRequestId ?? null);
    setOpen(true);
  }

  function startEdit(waybill: Waybill) {
    setMode("edit");
    setEditing(waybill);
    setOpen(true);
  }

  function close() {
    setOpen(false);
    setEditing(null);
  }

  async function submit(values: WaybillFormValues) {
    if (pending) return;
    const odometerStart = Number(values.odometerStart);
    const odometerEndRaw = values.odometerEnd.trim();
    const odometerEnd = odometerEndRaw === "" ? null : Number(odometerEndRaw);

    if (mode === "create" && (!Number.isInteger(values.requestId) || values.requestId < 1)) {
      showToast({ kind: "error", title: "Выберите назначенную заявку" });
      return;
    }
    if (!values.odometerStart.trim() || !Number.isInteger(odometerStart) || odometerStart < 0) {
      showToast({ kind: "error", title: "Укажите целое число километража при выпуске" });
      return;
    }
    if (odometerEnd != null && (!Number.isInteger(odometerEnd) || odometerEnd < 0)) {
      showToast({ kind: "error", title: "Километраж при возврате должен быть целым числом" });
      return;
    }

    setPending(true);
    try {
      const body = {
        validFrom: values.validFrom,
        validTo: values.validTo,
        odometerStart,
        odometerEnd,
        messageKind: values.messageKind,
      };
      const request = snapshot?.requests.find((item) => item.id === values.requestId);
      const vehicle = snapshot?.fleet.find((item) => item.id === request?.assigned);
      const next = editing
        ? await updateWaybill(editing.id, {
            ...body,
            expectedOdometerStart: editing.odometerStart,
            expectedOdometerEnd: editing.odometerEnd ?? null,
          })
        : await createWaybill({
            ...body,
            requestId: values.requestId,
            expectedMileage: vehicle?.mileage ?? null,
          });
      setSnapshot(next);
      close();
      showToast({
        kind: "success",
        title: mode === "create" ? "Путевой выдан" : "Путевой обновлён",
      });
    } catch (err) {
      showToast({
        kind: "error",
        title: err instanceof Error ? err.message : "Не удалось сохранить путевой",
      });
    } finally {
      setPending(false);
    }
  }

  return {
    open,
    mode,
    editing,
    requestId,
    startCreate,
    startEdit,
    close: () => {
      if (!pending) close();
    },
    submit,
    pending,
  };
}
