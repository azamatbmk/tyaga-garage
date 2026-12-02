import type { GarageSnapshot } from "@/entities/garage";
import { apiRequest } from "@/shared/api";

export type UpdateVehicleBody = {
  plate: string;
  branchId: string;
  inspectionExpiresAt: string;
  licenseExpiresAt: string;
  medicalExamExpiresAt: string;
  snils: string;
};

export function updateVehicle(vehicleId: string, body: UpdateVehicleBody) {
  return apiRequest<GarageSnapshot>(`/api/fleet/${encodeURIComponent(vehicleId)}`, {
    method: "PATCH",
    body: JSON.stringify(body),
  });
}
