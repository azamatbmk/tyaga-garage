import { garageRequest } from "@/shared/api";

export type UpdateVehicleBody = {
  plate: string;
  branchId: string;
  inspectionExpiresAt: string;
  expectedDriverId: string;
  licenseExpiresAt?: string;
  medicalExamExpiresAt?: string;
  snils?: string;
};

export function updateVehicle(vehicleId: string, body: UpdateVehicleBody) {
  return garageRequest(`/api/fleet/${encodeURIComponent(vehicleId)}`, {
    method: "PATCH",
    body: JSON.stringify(body),
  });
}
