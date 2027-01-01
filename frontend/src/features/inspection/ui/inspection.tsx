"use client";

import { type FormEvent, useState } from "react";
import { Download, Upload } from "lucide-react";
import { useGarage } from "@/entities/garage";
import type { Vehicle } from "@/entities/vehicle";
import { apiResponse, garageRequest } from "@/shared/api";
import { SelectField, ui, useToast } from "@/shared/ui";
import styles from "./inspection.module.css";
import { panels, overlays } from "@/shared/styles";

function endpoint(id: string) {
  return "/api/fleet/" + encodeURIComponent(id) + "/inspection";
}

export function InspectionDownload({ vehicle }: { vehicle: Vehicle }) {
  const { showToast } = useToast();
  if (!vehicle.inspectionId) return null;
  async function download() {
    try {
      const response = await apiResponse(endpoint(vehicle.id));
      const blob = await response.blob();
      const url = URL.createObjectURL(blob);
      const link = document.createElement("a");
      link.href = url;
      link.download =
        "inspection." +
        (blob.type === "application/pdf" ? "pdf" : blob.type === "image/png" ? "png" : "jpg");
      link.click();
      window.setTimeout(() => URL.revokeObjectURL(url), 30000);
    } catch (error) {
      showToast({
        kind: "error",
        title: error instanceof Error ? error.message : "Ошибка скачивания",
      });
    }
  }
  return (
    <button type="button" className={ui.textButton} onClick={download}>
      <Download size={16} /> Скачать техосмотр
    </button>
  );
}

export function InspectionBoard({ fleet }: { fleet: Vehicle[] }) {
  const { setSnapshot } = useGarage();
  const { showToast } = useToast();
  const [id, setId] = useState(fleet[0]?.id ?? "");
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");
  const vehicle = fleet.find((item) => item.id === id);
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!vehicle || pending) return;
    const form = event.currentTarget;
    const data = new FormData(form);
    data.set("expectedInspectionId", vehicle.inspectionId ?? "");
    const file = data.get("file");
    if (!(file instanceof File) || !file.size || file.size > 5 * 1024 * 1024) {
      setError("Приложите непустой документ до 5 МБ");
      return;
    }
    setPending(true);
    setError("");
    try {
      const next = await garageRequest(endpoint(vehicle.id), { method: "POST", body: data });
      setSnapshot(next);
      form.reset();
      showToast({ kind: "success", title: "Техосмотр загружен" });
    } catch (err) {
      setError(err instanceof Error ? err.message : "Ошибка загрузки");
    } finally {
      setPending(false);
    }
  }
  return (
    <section className={`${panels.panel} ${styles.board}`}>
      <div className={panels.sectionTitle}>
        <h2>Техосмотр</h2>
      </div>
      {fleet.length ? (
        <>
          <SelectField
            label="Техника"
            value={id}
            onChange={(next) => {
              if (!pending) {
                setId(next);
                setError("");
              }
            }}
            options={fleet.map((item) => ({
              value: item.id,
              label: item.plate + " · " + item.name,
            }))}
          />
          {vehicle && (
            <form key={vehicle.id} onSubmit={submit} className={overlays.form}>
              <p className={ui.muted}>
                Текущий срок до {vehicle.inspectionExpiresAt.split("-").reverse().join(".") || "—"}
              </p>
              <InspectionDownload vehicle={vehicle} />
              <div className={overlays.formRow}>
                <label className={ui.formField}>
                  Действует до
                  <input required type="date" name="expiresAt" disabled={pending} />
                </label>
                <label className={ui.formField}>
                  PDF, JPEG или PNG до 5 МБ
                  <input
                    required
                    type="file"
                    accept="image/png,image/jpeg,application/pdf"
                    name="file"
                    disabled={pending}
                  />
                </label>
              </div>
              {error && (
                <p className={ui.errorText} role="alert">
                  {error}
                </p>
              )}
              <button type="submit" disabled={pending} className={ui.primaryButton}>
                <Upload size={16} />
                {pending
                  ? "Загрузка…"
                  : vehicle.inspectionId
                    ? "Заменить техосмотр"
                    : "Загрузить техосмотр"}
              </button>
            </form>
          )}
        </>
      ) : (
        <p className={ui.muted}>В подразделении пока нет техники.</p>
      )}
    </section>
  );
}
