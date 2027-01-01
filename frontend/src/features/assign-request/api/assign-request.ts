import { garageRequest } from "@/shared/api";

export function assignRequest(id: number, vehicleId: string) {
  return garageRequest(`/api/requests/${id}/assign`, {
    method: "POST",
    body: JSON.stringify({ vehicleId }),
  });
}
