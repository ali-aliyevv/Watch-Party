import { errorText, getT } from "../i18n";
import { toast } from "../store/ui";
import { RequestError, request } from "./socket";

/** Sends a room action. A refusal becomes a toast in the person's language and the result is null. */
export async function act<T = Record<string, unknown>>(event: string, payload?: unknown): Promise<T | null> {
  try {
    return await request<T>(event, payload);
  } catch (err) {
    const t = getT();
    const e = err instanceof RequestError ? err : new RequestError("server");
    if (e.code === "slow") toast(t.slowWait(Number(e.data.wait ?? 1)), "error");
    else toast(errorText(t, e.code), "error");
    return null;
  }
}
