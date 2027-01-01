import { garageRequest } from "@/shared/api";

export function assignDriver(vehicleId: string, driverId: string) {
  return garageRequest(`/api/fleet/${encodeURIComponent(vehicleId)}/assign-driver`, {
    method: "POST",
    body: JSON.stringify({ driverId }),
  });
}
