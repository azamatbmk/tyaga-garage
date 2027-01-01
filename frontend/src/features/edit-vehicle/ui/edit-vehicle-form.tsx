"use client";

import { type FormEvent, useState } from "react";
import type { Branch, Driver } from "@/entities/garage";
import type { Vehicle } from "@/entities/vehicle";
import { SelectField, ui } from "@/shared/ui";
import { overlays as styles } from "@/shared/styles";
import { useEditVehicle } from "../model/use-edit-vehicle";

export function EditVehicleForm({
  vehicle,
  driver,
  branches,
  canChangeBranch,
}: {
  vehicle: Vehicle;
  driver: Driver | null;
  branches: Branch[];
  canChangeBranch: boolean;
}) {
  const { save, saving } = useEditVehicle();
  const [plate, setPlate] = useState(vehicle.plate);
  const [branchId, setBranchId] = useState(vehicle.branchId);
  const [inspectionExpiresAt, setInspectionExpiresAt] = useState(vehicle.inspectionExpiresAt);
  const [licenseExpiresAt, setLicenseExpiresAt] = useState(driver?.licenseExpiresAt ?? "");
  const [medicalExamExpiresAt, setMedicalExamExpiresAt] = useState(driver?.medicalExamExpiresAt ?? "");
  const [snils, setSnils] = useState(driver?.snils ?? "");

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!driver) return;
    await save(vehicle.id, {
      plate,
      branchId,
      inspectionExpiresAt,
      expectedDriverId: driver.id,
      ...(driver.id === "d-unassigned" ? {} : { licenseExpiresAt, medicalExamExpiresAt, snils }),
    });
  }

  if (!driver) {
    return <p className={ui.muted}>Сначала назначьте водителя — без него карточку не сохранить.</p>;
  }

  return (
    <form onSubmit={handleSubmit} className={styles.form}>
      <h3>Правка</h3>
      <label className={ui.formField}>
        Госномер
        <input
          required
          minLength={3}
          maxLength={40}
          value={plate}
          onChange={(event) => setPlate(event.target.value)}
        />
      </label>
      {canChangeBranch && branches.length > 1 && (
        <SelectField
          label="Подразделение"
          value={branchId}
          onChange={setBranchId}
          options={branches.map((item) => ({ value: item.id, label: item.name }))}
        />
      )}
      <label className={ui.formField}>
        Техосмотр до
        <input
          required
          type="date"
          readOnly={Boolean(vehicle.inspectionId)}
          value={inspectionExpiresAt}
          onChange={(event) => setInspectionExpiresAt(event.target.value)}
        />
      </label>
      {driver.id !== "d-unassigned" && (
        <>
          <label className={ui.formField}>
            Права до
            <input
              required
              type="date"
              value={licenseExpiresAt}
              onChange={(event) => setLicenseExpiresAt(event.target.value)}
            />
          </label>
          <label className={ui.formField}>
            Медосмотр до
            <input
              required
              type="date"
              value={medicalExamExpiresAt}
              onChange={(event) => setMedicalExamExpiresAt(event.target.value)}
            />
          </label>
          <label className={ui.formField}>
            СНИЛС
            <input
              required
              minLength={11}
              maxLength={20}
              value={snils}
              placeholder="000-000-000 00"
              onChange={(event) => setSnils(event.target.value)}
            />
          </label>
          <p className={ui.muted}>
            Сроки прав, медосмотр и СНИЛС общие для {driver.fullName}.
            {canChangeBranch && branches.length > 1
              ? " Филиал меняется, пока техника свободна от заявок."
              : ""}
          </p>
        </>
      )}
      <button className={`${ui.primaryButton} ${ui.wide}`} type="submit" disabled={saving}>
        {saving ? "Сохраняем…" : "Сохранить карточку"}
      </button>
    </form>
  );
}
