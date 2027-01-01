import { garageRequest } from "@/shared/api";

export function getGarage() {
  return garageRequest("/api/garage");
}
