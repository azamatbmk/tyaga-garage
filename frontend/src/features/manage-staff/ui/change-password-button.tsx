"use client";

import { type FormEvent, useState } from "react";
import { apiRequest } from "@/shared/api";
import { Modal, ui } from "@/shared/ui";
import styles from "@/shared/styles/layout.module.css";
import formStyles from "@/shared/styles/overlays.module.css";

export function ChangePasswordButton() {
  const [open, setOpen] = useState(false);
  const [error, setError] = useState("");
  const [pending, setPending] = useState(false);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    setPending(true);
    setError("");
    try {
      await apiRequest("/api/auth/password", {
        method: "POST",
        body: JSON.stringify({
          currentPassword: String(form.get("current") ?? ""),
          nextPassword: String(form.get("next") ?? ""),
        }),
      });
      setOpen(false);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Не удалось сменить пароль");
    } finally {
      setPending(false);
    }
  }

  return (
    <>
      <button
        type="button"
        className={styles.roleSwitcher}
        onClick={() => {
          setError("");
          setOpen(true);
        }}
      >
        Пароль
      </button>
      <Modal open={open} onClose={() => setOpen(false)}>
        <form className={formStyles.dialog} role="dialog" aria-labelledby="password-title" onSubmit={submit}>
          <h2 id="password-title">Новый пароль</h2>
          <label className={ui.formField}>
            Текущий пароль
            <input name="current" type="password" autoComplete="current-password" required />
          </label>
          <label className={ui.formField}>
            Новый пароль
            <input name="next" type="password" autoComplete="new-password" minLength={8} required />
          </label>
          {error && <p className={ui.errorText}>{error}</p>}
          <button className={ui.primaryButton} type="submit" disabled={pending}>
            {pending ? "Сохраняем…" : "Сменить пароль"}
          </button>
        </form>
      </Modal>
    </>
  );
}
