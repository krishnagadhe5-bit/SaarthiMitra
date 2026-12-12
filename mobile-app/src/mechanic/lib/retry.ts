import * as api from "./api";
import { errorCode } from "./errors";
import type { RequestView } from "../types";

const says = (e: unknown, re: RegExp) => re.test((e as Error)?.message ?? "");

/**
 * Accept a request. If the answer was lost and a retry says "already accepted", check the job: when it is
 * already mine, that is a success, not an error.
 */
export async function acceptSafely(id: string): Promise<RequestView> {
  try { return await api.acceptRequest(id); }
  catch (e) {
    if (errorCode(e) === "REQUEST_TAKEN" || says(e, /already accepted/i)) {
      const mine = await api.getJob(id).catch(() => null);
      if (mine && (mine.status === "accepted" || mine.status === "completed")) return mine;
    }
    throw e;
  }
}

/** Complete a job; "already closed" is a success when the job was in fact completed by me. */
export async function completeSafely(id: string, input: Parameters<typeof api.completeJob>[1]): Promise<RequestView> {
  try { return await api.completeJob(id, input); }
  catch (e) {
    if (errorCode(e) === "CLOSED" || says(e, /already closed/i)) {
      const mine = await api.getJob(id).catch(() => null);
      if (mine && mine.status === "completed" && mine.completion) return mine;
    }
    throw e;
  }
}
