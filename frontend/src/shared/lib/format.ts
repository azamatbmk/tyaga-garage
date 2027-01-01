export function formatTime(hours: number) {
  if (!Number.isFinite(hours)) return "—";
  const minutes = Math.round(hours * 60);
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  return `${h.toString().padStart(2, "0")}:${m.toString().padStart(2, "0")}`;
}

export function shortName(fullName: string) {
  const [first, last] = fullName.trim().split(/\s+/);
  return last ? `${first} ${last[0]}.` : fullName;
}
