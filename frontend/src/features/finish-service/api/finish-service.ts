import { garageRequest } from "@/shared/api";

export function finishService(vehicleId: string) {
  return garageRequest(`/api/fleet/${encodeURIComponent(vehicleId)}/finish-service`, {
    method: "POST",
  });
}
