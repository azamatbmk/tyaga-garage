import { garageRequest } from "@/shared/api";

export type WaybillWriteBody = {
  requestId: number;
  validFrom: string;
  validTo: string;
  odometerStart: number;
  odometerEnd?: number | null;
  messageKind?: "городское" | "пригородное" | "междугородное";
};

export function createWaybill(body: WaybillWriteBody & { expectedMileage: number | null }) {
  return garageRequest("/api/waybills", {
    method: "POST",
    body: JSON.stringify(body),
  });
}
