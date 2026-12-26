import type { State } from "../shared/types.ts";

export class ApiError extends Error {
  constructor(public status: number, message: string, public setup = false) { super(message); }
}
export type Call = (method: string, path: string, body?: unknown) => Promise<any>;

export const isDemo = import.meta.env.MODE === "demo";

const server: Call = async (method, path, body) => {
  let res: Response;
  try {
    res = await fetch(`/api/${path}`, {
      method, headers: body === undefined ? {} : { "content-type": "application/json" },
      body: body === undefined ? undefined : JSON.stringify(body), signal: AbortSignal.timeout(15000),
    });
  } catch {
    throw new ApiError(0, "Keine Verbindung. Deine Eingaben sind noch da, versuch es gleich noch einmal.");
  }
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new ApiError(res.status, data.error ?? "Das hat nicht geklappt.", data.setup);
  return data;
};

// Der Demo-Code landet nur im Demo-Build.
const demo = isDemo ? import("./demo.ts") : null;
export const call: Call = async (...args) => (demo ? (await demo).call(...args) : server(...args));
export const getState = () => call("GET", "state") as Promise<State>;
