"use client";

import { type FormEvent, useState } from "react";
import { useSession } from "@/entities/session";
import { ui } from "@/shared/ui";
import styles from "./login-screen.module.css";

export function LoginScreen() {
  const { login } = useSession();
  const [error, setError] = useState("");
  const [pending, setPending] = useState(false);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    setPending(true);
    setError("");
    try {
      await login(String(form.get("name") ?? ""), String(form.get("password") ?? ""));
    } catch (err) {
      setError(err instanceof Error ? err.message : "Не удалось войти");
    } finally {
      setPending(false);
    }
  }

  return (
    <main className={styles.page}>
      <form className={styles.card} onSubmit={submit}>
        <p className={styles.kicker}>ТЯГА</p>
        <h1>Вход</h1>
        <p className={styles.lead}>Вход для сотрудников ГУП РПВВ</p>
        <label className={styles.field}>
          <span>Сотрудник</span>
          <input name="name" autoComplete="username" required />
        </label>
        <label className={styles.field}>
          <span>Пароль</span>
          <input name="password" type="password" autoComplete="current-password" required />
        </label>
        {error && <p className={styles.error}>{error}</p>}
        <button className={ui.primaryButton} type="submit" disabled={pending}>
          {pending ? "Входим…" : "Войти"}
        </button>
      </form>
    </main>
  );
}
