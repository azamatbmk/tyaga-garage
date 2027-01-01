import { z } from "zod";
import { garageSchema } from "./garage";

const errorSchema = z.object({ message: z.union([z.string(), z.array(z.string())]) });
export const SESSION_EXPIRED = "tyaga:session-expired";

// Используется только клиентскими компонентами. Идентификатор не заменяет cookie.
let currentActor: string | null = null;
let generation = 0;

export function bindApiSession(staffId: string | null) {
  currentActor = staffId;
  generation++;
}

export async function apiResponse(path: string, init?: RequestInit) {
  const headers = new Headers(init?.headers);
  const started = generation;
  if (currentActor !== null) headers.set("X-Tyaga-Actor", encodeURIComponent(currentActor));
  if (!(init?.body instanceof FormData) && !headers.has("Content-Type")) headers.set("Content-Type", "application/json");
  const response = await fetch(path, { ...init, credentials: "same-origin", cache: "no-store", headers });
  if (started !== generation) throw new Error("Сеанс изменился");
  if (response.ok) return response;

  if (response.status === 401 && path !== "/api/auth/login") {
    window.dispatchEvent(new Event(SESSION_EXPIRED));
  }
  const parsed = errorSchema.safeParse(await response.json().catch(() => null));
  const message = parsed.success ? parsed.data.message : "";
  throw new Error((Array.isArray(message) ? message.join(". ") : message) || "Не удалось выполнить запрос");
}

export async function apiRequest(path: string, init?: RequestInit): Promise<unknown> {
  const response = await apiResponse(path, init);
  return response.json();
}

export async function garageRequest(path: string, init?: RequestInit) {
  const result = garageSchema.safeParse(await apiRequest(path, init));
  if (!result.success) throw new Error("Сервер вернул некорректные данные гаража");
  return result.data;
}
