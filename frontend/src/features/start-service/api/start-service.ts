import type { GarageSnapshot } from "@/entities/garage";
import { apiRequest } from "@/shared/api";

export function startService(vehicleId: string) {
  return apiRequest<GarageSnapshot>(`/api/fleet/${encodeURIComponent(vehicleId)}/start-service`, {
    method: "POST",
  });
}
