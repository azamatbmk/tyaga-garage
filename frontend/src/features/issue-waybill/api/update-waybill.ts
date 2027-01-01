import { garageRequest } from "@/shared/api";
import type { WaybillWriteBody } from "./create-waybill";

export function updateWaybill(
  id: string,
  body: Omit<WaybillWriteBody, "requestId"> & {
    expectedOdometerStart: number;
    expectedOdometerEnd: number | null;
  },
) {
  return garageRequest(`/api/waybills/${encodeURIComponent(id)}`, {
    method: "PATCH",
    body: JSON.stringify(body),
  });
}
