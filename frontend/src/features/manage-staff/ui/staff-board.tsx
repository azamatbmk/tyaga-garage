"use client";

import { type FormEvent, useState } from "react";
import type { Branch, StaffUser } from "@/entities/garage";
import { useGarage } from "@/entities/garage";
import { useRole } from "@/entities/session";
import {
  GUP_SCOPE_ID,
  ROLE_LABEL,
  STAFF_ROLES,
  TRANSPORT_UNIT_SHORT,
  isTransportUnitRole,
  type StaffRole,
} from "@/shared/config";
import { apiRequest, garageRequest } from "@/shared/api";
import { Modal, SelectField, ui } from "@/shared/ui";
import { panels as styles } from "@/shared/styles";
import { overlays as formStyles } from "@/shared/styles";

const ROLES = STAFF_ROLES.map((value) => ({ value, label: ROLE_LABEL[value] }));

export function StaffBoard({
  staff,
  branches,
  canManage,
}: {
  staff: StaffUser[];
  branches: Branch[];
  canManage: boolean;
}) {
  const { persona } = useRole();
  const { setSnapshot } = useGarage();
  const [open, setOpen] = useState(false);
  const [role, setRole] = useState<StaffRole>("dispatcher");
  const [branchId, setBranchId] = useState(branches[0]?.id ?? "");
  const [resetId, setResetId] = useState<string | null>(null);
  const [error, setError] = useState("");
  const [pending, setPending] = useState(false);
  const apparatus = isTransportUnitRole(role);
  const resetting = staff.find((person) => person.id === resetId) ?? null;

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    setPending(true);
    setError("");
    try {
      const snapshot = await garageRequest("/api/auth/staff", {
        method: "POST",
        body: JSON.stringify({
          name: String(form.get("name") ?? ""),
          role,
          branchId: apparatus ? undefined : branchId,
          password: String(form.get("password") ?? ""),
        }),
      });
      setSnapshot(snapshot);
      setOpen(false);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Не удалось добавить сотрудника");
    } finally {
      setPending(false);
    }
  }

  async function resetPassword(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!resetting) return;
    const form = new FormData(event.currentTarget);
    setPending(true);
    setError("");
    try {
      await apiRequest(`/api/auth/staff/${encodeURIComponent(resetting.id)}/password`, {
        method: "POST",
        body: JSON.stringify({ password: String(form.get("password") ?? "") }),
      });
      setResetId(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Не удалось сменить пароль");
    } finally {
      setPending(false);
    }
  }

  return (
    <section className={styles.panel}>
      <div className={styles.sectionTitle}>
        <h2>Сотрудники</h2>
        {canManage && (
          <button
            type="button"
            className={ui.primaryButton}
            onClick={() => {
              setError("");
              setResetId(null);
              setRole("dispatcher");
              setBranchId(branches[0]?.id ?? "");
              setOpen(true);
            }}
          >
            Добавить
          </button>
        )}
      </div>
      <table className={ui.table}>
        <thead>
            <tr>
              <th>Сотрудник</th>
              <th>Роль</th>
              <th>Филиал</th>
              {canManage && (
                <th>
                  <span className={ui.srOnly}>Пароль</span>
                </th>
              )}
            </tr>
        </thead>
        <tbody>
          {staff.map((person) => (
            <tr key={person.id}>
              <td>{person.name}</td>
              <td>{ROLE_LABEL[person.role]}</td>
              <td>{branchName(person.branchId, branches)}</td>
              {canManage && (
                <td>
                  {person.id !== persona.staffId && (
                    <button
                      type="button"
                      className={ui.textButton}
                      onClick={() => {
                        setError("");
                        setOpen(false);
                        setResetId(person.id);
                      }}
                    >
                      Сбросить пароль
                    </button>
                  )}
                </td>
              )}
            </tr>
          ))}
        </tbody>
      </table>
      <Modal open={open} onClose={() => setOpen(false)}>
        <form className={formStyles.dialog} role="dialog" aria-modal="true" aria-labelledby="staff-title" onSubmit={submit}>
          <h2 id="staff-title">Новый сотрудник</h2>
          <label className={ui.formField}>
            Фамилия и имя
            <input name="name" autoComplete="off" required />
          </label>
          <SelectField
            label="Роль"
            value={role}
            options={ROLES}
            onChange={setRole}
          />
          {!apparatus && (
            <SelectField
              label="Подразделение"
              value={branchId}
              options={branches.map((branch) => ({ value: branch.id, label: branch.name }))}
              onChange={setBranchId}
            />
          )}
          <label className={ui.formField}>
            Временный пароль
            <input name="password" type="password" autoComplete="new-password" minLength={8} required />
          </label>
          <p className={ui.muted}>Пароль сообщите сотруднику. Он сменит его после входа.</p>
          {error && <p role="alert" className={ui.errorText}>{error}</p>}
          <button className={ui.secondaryButton} type="button" onClick={() => setOpen(false)} disabled={pending}>
            Отмена
          </button>
          <button className={ui.primaryButton} type="submit" disabled={pending}>
            {pending ? "Сохраняем…" : "Добавить сотрудника"}
          </button>
        </form>
      </Modal>
      <Modal open={resetting !== null} onClose={() => setResetId(null)}>
        <form className={formStyles.dialog} role="dialog" aria-modal="true" aria-labelledby="reset-title" onSubmit={resetPassword}>
          <h2 id="reset-title">Пароль для {resetting?.name}</h2>
          <label className={ui.formField}>
            Новый пароль
            <input name="password" type="password" autoComplete="new-password" minLength={8} required />
          </label>
          <p className={ui.muted}>Старый вход этого сотрудника закроется.</p>
          {error && <p role="alert" className={ui.errorText}>{error}</p>}
          <button className={ui.secondaryButton} type="button" onClick={() => setResetId(null)} disabled={pending}>
            Отмена
          </button>
          <button className={ui.primaryButton} type="submit" disabled={pending}>
            {pending ? "Сохраняем…" : "Сохранить пароль"}
          </button>
        </form>
      </Modal>
    </section>
  );
}

function branchName(branchId: string, branches: Branch[]) {
  if (branchId === GUP_SCOPE_ID) return TRANSPORT_UNIT_SHORT;
  return branches.find((item) => item.id === branchId)?.name ?? branchId;
}
