import { garageRequest } from "@/shared/api";

export type CreateVehicleBody = {
  name: string;
  category: string;
  plate: string;
  branchId: string;
  capacity?: string;
  driverId?: string;
  driverName?: string;
  fuel?: number;
  hours?: number;
  inspectionExpiresAt: string;
  licenseExpiresAt?: string;
  medicalExamExpiresAt?: string;
};

export function createVehicle(body: CreateVehicleBody) {
  return garageRequest("/api/fleet", {
    method: "POST",
    body: JSON.stringify(body),
  });
}
