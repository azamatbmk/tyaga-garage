"use client";

import { useEffect, useEffectEvent, useRef } from "react";
import { overlays as styles } from "@/shared/styles";

type OverlayProps = {
  open: boolean;
  onClose: () => void;
  children: React.ReactNode;
};

function useOverlay(open: boolean, onClose: () => void) {
  const ref = useRef<HTMLDivElement>(null);
  const close = useEffectEvent(onClose);
  useEffect(() => {
    const panel = ref.current;
    if (!open || !panel) return;
    const previous = document.activeElement;
    const focusable = () => panel.querySelectorAll<HTMLElement>(
      "button:enabled, input:enabled:not([type=hidden]), select:enabled, textarea:enabled, a[href]",
    );
    focusable()[0]?.focus({ preventScroll: true });
    function onKey(event: KeyboardEvent) {
      if (event.key === "Escape") close();
      if (event.key !== "Tab") return;
      const items = focusable();
      const first = items[0];
      const last = items[items.length - 1];
      if (!first || !last) return;
      if (document.activeElement === (event.shiftKey ? first : last)) {
        event.preventDefault();
        (event.shiftKey ? last : first).focus();
      }
    }
    window.addEventListener("keydown", onKey);
    return () => {
      window.removeEventListener("keydown", onKey);
      if (previous instanceof HTMLElement) previous.focus({ preventScroll: true });
    };
  }, [open]);
  return ref;
}

export function Modal({ open, onClose, children }: OverlayProps) {
  const ref = useOverlay(open, onClose);
  if (!open) return null;
  return (
    <div className={styles.dialogWrap}>
      <button type="button" tabIndex={-1} className={styles.backdrop} aria-label="Закрыть" onClick={onClose} />
      <div ref={ref} className={styles.dialogLayer}>{children}</div>
    </div>
  );
}

export function SidePanel({ open, onClose, children, label }: OverlayProps & { label: string }) {
  const ref = useOverlay(open, onClose);
  if (!open) return null;
  return (
    <>
      <button type="button" tabIndex={-1} className={styles.backdrop} aria-label="Закрыть" onClick={onClose} />
      <div ref={ref} role="dialog" aria-modal="true" aria-label={label} className={styles.sheet}>
        {children}
      </div>
    </>
  );
}
