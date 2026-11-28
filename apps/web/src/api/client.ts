/**
 * HTTP client for the server API (CONTRACTS §4, base path /api; Vite proxies it in dev).
 * Picker part: health and cases. Every non-2xx answer becomes an ApiRequestError.
 */
import type { ApiError, CaseSummary, HealthResponse } from "@vip/shared";

/** A failed API request. `status` 0 = the server was not reached at all. */
export class ApiRequestError extends Error {
  /**
   * @param status HTTP status, or 0 when no response arrived.
   * @param message Human-readable message.
   * @param code `ApiError.error` of a JSON error body, if any.
   * @param details `ApiError.details` of a JSON error body, if any.
   */
  constructor(
    readonly status: number,
    message: string,
    readonly code?: string,
    readonly details?: unknown,
  ) {
    super(message);
    this.name = "ApiRequestError";
  }
}

/** The API calls the web app makes. */
export interface ApiClient {
  /** GET /api/health. */
  getHealth(signal?: AbortSignal): Promise<HealthResponse>;
  /** GET /api/cases. */
  getCases(signal?: AbortSignal): Promise<CaseSummary[]>;
}

/**
 * Turn a non-2xx response into an ApiRequestError. A JSON `ApiError` body gives message and code;
 * anything else (e.g. the Vite proxy's plain-text 502 when the server is down) means "not reachable".
 * @param response The failed response.
 * @returns The error to throw.
 */
async function toRequestError(response: Response): Promise<ApiRequestError> {
  const text = await response.text().catch(() => "");
  try {
    const body = JSON.parse(text) as Partial<ApiError>;
    if (typeof body.error === "string") {
      return new ApiRequestError(response.status, body.error, body.error, body.details);
    }
  } catch {
    // not JSON: handled below
  }
  return new ApiRequestError(response.status, `Server not reachable (${response.status})`);
}

/**
 * Create the API client.
 * @param fetchImpl fetch implementation (tests inject a fake; default: the global fetch).
 * @param base API base path.
 * @returns The client.
 */
export function createApiClient(fetchImpl?: typeof fetch, base = "/api"): ApiClient {
  const doFetch: typeof fetch = fetchImpl ?? ((input, init) => fetch(input, init));

  /**
   * GET a JSON resource.
   * @param path Path below the base.
   * @param signal Abort signal; an abort rejects with the AbortError.
   * @returns The parsed body.
   */
  async function getJson(path: string, signal?: AbortSignal): Promise<unknown> {
    let response: Response;
    try {
      response = await doFetch(`${base}${path}`, { headers: { accept: "application/json" }, signal });
    } catch (error) {
      if (error instanceof Error && error.name === "AbortError") throw error;
      throw new ApiRequestError(0, "Server not reachable");
    }
    if (!response.ok) throw await toRequestError(response);
    try {
      return (await response.json()) as unknown;
    } catch {
      throw new ApiRequestError(response.status, "Unexpected response from the server");
    }
  }

  return {
    async getHealth(signal) {
      const body = await getJson("/health", signal);
      if (typeof body !== "object" || body === null) {
        throw new ApiRequestError(200, "Unexpected response from the server");
      }
      return body as HealthResponse;
    },
    async getCases(signal) {
      const body = await getJson("/cases", signal);
      if (!Array.isArray(body)) throw new ApiRequestError(200, "Unexpected response from the server");
      return body as CaseSummary[];
    },
  };
}
