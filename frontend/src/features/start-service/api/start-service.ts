import { garageRequest } from "@/shared/api";

export function startService(vehicleId: string) {
  return garageRequest(`/api/fleet/${encodeURIComponent(vehicleId)}/start-service`, {
    method: "POST",
  });
}
