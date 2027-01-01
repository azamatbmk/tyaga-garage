import type { RequestItem } from "@/shared/api";

export type { RequestItem };

export function pendingRequests(requests: RequestItem[]) {
  return requests.filter((request) => !request.assigned);
}

export function requestsByCreator(requests: RequestItem[], creatorId: string) {
  return requests.filter((request) => request.creatorId === creatorId);
}
