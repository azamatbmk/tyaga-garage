"use client";

import { useToast } from "@/shared/ui";
import { useRole } from "@/entities/session";
import { layout as styles } from "@/shared/styles";

export function LogoutButton() {
  const { logout } = useRole();
  const { showToast } = useToast();

  async function signOut() {
    try {
      await logout();
    } catch {
      showToast({ kind: "error", title: "Не удалось выйти. Проверьте соединение и повторите." });
    }
  }

  return (
    <button type="button" className={styles.roleSwitcher} onClick={signOut}>
      Выйти
    </button>
  );
}
