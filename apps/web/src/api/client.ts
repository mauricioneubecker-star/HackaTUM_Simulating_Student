/**
 * HTTP client for the server API (CONTRACTS §4, base path /api; Vite proxies it in dev).
 * Health, cases, text sessions, the turn stream (SSE over POST) and diagnostic orders. Every non-2xx answer becomes
 * an ApiRequestError; the turn stream never retries on its own.
 */
import { fetchEventSource } from "@microsoft/fetch-event-source";
import type {
  ApiError,
  CaseFactoryCatalogResponse,
  CaseFactoryDiseasesResponse,
  CaseFactoryDrawResponse,
  CaseFactoryRecipeRequest,
  CaseFactoryExplainRequest,
  CaseFactoryExplainResponse,
  CaseFactoryGenerateRequest,
  CaseFactoryGenerateForPersonRequest,
  CaseFactoryGenerateForPersonResponse,
  CaseFactoryGenerateResponse,
  CaseFactoryPersonOptionsResponse,
  CaseFactoryCachedResponse,
  CaseFactoryPersonasResponse,
  CaseFactoryPlayResponse,
  CaseFactoryVariantBasesResponse,
  CaseFactoryVariantRequest,
  CaseFactoryVariantResponse,
  CaseSummary,
  CreateSessionRequest,
  CreateSessionResponse,
  DiagnosticMethod,
  ImagingRegion,
  DiagnosticResult,
  HealthResponse,
  OrderRequest,
  PersonaId,
  ScoreCardResponse,
  ScriptedStudent,
  SetDebugResponse,
  TextTurnEvent,
  TextTurnRequest,
} from "@vip/shared";
import { parseTextTurnEvent, toDiagnosticResult } from "../protocol/parse.js";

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

/** Server error codes of the lab routes and what to tell the person (one text per code, shared by every lab component). */
const LAB_ERROR_TEXT: Record<string, string> = {
  live_disabled: "Live generation is off on this server.",
  not_in_replay_cache: "This combination is not cached; pick one marked ready.",
  budget_exceeded: "The live spend cap is reached. Choose a free (cached) patient, or ask the team to raise the cap.",
  generation_failed: "Generation failed.",
  rejected_by_constraints: "The checks rejected this combination.",
  upstream_unavailable: "The model provider could not be reached; try again.",
  unknown_disease: "Unknown disease.",
  unknown_case: "That case no longer exists.",
  unknown_persona: "That person no longer exists.",
  invalid_body: "Invalid choice (check row and seed).",
};

/**
 * Readable text of a failed Case lab request: the one place that turns an error into a sentence (replaces the per-component copies).
 * A server message wins where it explains more (a generation failure keeps its reason; a budget stop adds what to do about it).
 * @param error What the call rejected with.
 * @returns One or two sentences.
 */
export function labErrorMessage(error: unknown): string {
  if (error instanceof ApiRequestError) {
    const detail = (error.details as { message?: unknown } | undefined)?.message;
    const text = typeof detail === "string" ? detail : undefined;
    const known = error.code ? LAB_ERROR_TEXT[error.code] : undefined;
    if (error.code === "generation_failed") return `The generated case did not pass its checks (nothing was saved). ${text ?? ""}`.trim();
    if (error.code === "budget_exceeded") return [text, known].filter(Boolean).join(" ");
    return text ?? known ?? error.message;
  }
  return error instanceof Error ? error.message : String(error);
}

/** The Case lab calls (#142, D-MN5); the routes exist only when the server runs with CASE_FACTORY=1. */
export interface CaseLabApi {
  /** GET /api/case-factory/diseases. */
  getDiseases(signal?: AbortSignal): Promise<CaseFactoryDiseasesResponse>;
  /** Everything the Generate patient form offers (since §4 0.2.32). */
  getCatalog(signal?: AbortSignal): Promise<CaseFactoryCatalogResponse>;
  /** Free, deterministic draw of a recipe (no LLM). */
  draw(req: CaseFactoryRecipeRequest): Promise<CaseFactoryDrawResponse>;
  /** GET /api/case-factory/personas. */
  getPersonas(signal?: AbortSignal): Promise<CaseFactoryPersonasResponse>;
  /** Combinations the replay cache can generate (since §4 0.2.7). */
  getCached(signal?: AbortSignal): Promise<CaseFactoryCachedResponse>;
  /** POST /api/case-factory/explain (free). */
  explain(req: CaseFactoryExplainRequest): Promise<CaseFactoryExplainResponse>;
  /** POST /api/case-factory/generate; `mode: "replay"` is free. */
  generate(req: CaseFactoryGenerateRequest): Promise<CaseFactoryGenerateResponse>;
  /** GET /api/case-factory/person-options: which diseases an authored person can get, and why not (since §4 0.2.31, #208). */
  getPersonOptions(caseId: string, personaId: PersonaId, signal?: AbortSignal): Promise<CaseFactoryPersonOptionsResponse>;
  /** POST /api/case-factory/generate-for-person: the same person with another disease (since §4 0.2.31, #208). */
  generateForPerson(req: CaseFactoryGenerateForPersonRequest): Promise<CaseFactoryGenerateForPersonResponse>;
  /** POST /api/case-factory/play: makes the generated case startable. */
  play(caseId: string): Promise<CaseFactoryPlayResponse>;
  /** GET /api/case-factory/variant-bases: authored cases, their personas' personality and the presets (since §4 0.2.12). */
  getVariantBases(signal?: AbortSignal): Promise<CaseFactoryVariantBasesResponse>;
  /** POST /api/case-factory/variant: writes a personality variant of a persona and returns it ready to play. */
  createVariant(req: CaseFactoryVariantRequest): Promise<CaseFactoryVariantResponse>;
  /** GET /api/case-factory/script: the scripted student for a case and persona (since §4 0.2.13, #205). */
  getScript(caseId: string, personaId: PersonaId, signal?: AbortSignal): Promise<ScriptedStudent>;
}

/** The API calls the web app makes. */
export interface ApiClient {
  /** GET /api/health. */
  getHealth(signal?: AbortSignal): Promise<HealthResponse>;
  /** GET /api/cases. */
  getCases(signal?: AbortSignal): Promise<CaseSummary[]>;
  /** POST /api/sessions. */
  createSession(req: CreateSessionRequest): Promise<CreateSessionResponse>;
  /**
   * POST /api/sessions/:id/turns and deliver each SSE event. Resolves when the stream ends or the
   * signal aborts (the caller checks `signal.aborted`); rejects with ApiRequestError on a failed
   * request or a broken stream. No automatic retries.
   */
  streamTurn(
    sessionId: string,
    req: TextTurnRequest,
    onEvent: (event: TextTurnEvent) => void,
    signal: AbortSignal,
  ): Promise<void>;
  /** POST /api/sessions/:id/end; the response (snapshot only in tutor mode) is ignored. */
  endSession(sessionId: string): Promise<void>;
  /** POST /api/sessions/:id/debug (#129, §4 0.2.4): tutor view on/off in a running text session. */
  setSessionDebug(sessionId: string, debug: boolean): Promise<SetDebugResponse>;
  /** GET /api/sessions/:id/score (#119): the score card, or `{ pending: true }` while the log has no turns yet. */
  getScore(sessionId: string, signal?: AbortSignal): Promise<ScoreCardResponse>;
  /**
   * POST /api/sessions/:id/order (text mode, OD-10): the case's fixed result for one diagnostic method, copied field
   * by field by the lenient parser. Rejects with ApiRequestError on a non-2xx answer or a malformed result.
   * `region` (X-ray / MRI, #132 / #133) is sent as `OrderRequest.region`; omitted, the server picks the case's entry.
   */
  order(sessionId: string, method: DiagnosticMethod, region?: ImagingRegion): Promise<DiagnosticResult>;
  /** Case lab calls; absent in fakes that do not need them. The page is shown only when health says `caseFactory`. */
  caseLab?: CaseLabApi;
}

const JSON_POST = { "content-type": "application/json", accept: "application/json" };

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

  /**
   * POST JSON and return the response if it is 2xx.
   * @param path Path below the base.
   * @param body Request body (already serialised).
   * @returns The response.
   */
  async function postJson(path: string, body: string): Promise<Response> {
    let response: Response;
    try {
      response = await doFetch(`${base}${path}`, { method: "POST", headers: JSON_POST, body });
    } catch {
      throw new ApiRequestError(0, "Server not reachable");
    }
    if (!response.ok) throw await toRequestError(response);
    return response;
  }

  /**
   * POST JSON and parse a JSON object answer.
   * @param path Path below the base.
   * @param payload Request body.
   * @returns The parsed body.
   */
  async function postForJson<T>(path: string, payload: unknown): Promise<T> {
    const response = await postJson(path, JSON.stringify(payload));
    const body: unknown = await response.json().catch(() => null);
    if (typeof body !== "object" || body === null) throw new ApiRequestError(response.status, "Unexpected response from the server");
    return body as T;
  }

  /**
   * GET a JSON object.
   * @param path Path below the base.
   * @param signal Abort signal.
   * @returns The parsed body.
   */
  async function getObject<T>(path: string, signal?: AbortSignal): Promise<T> {
    const body = await getJson(path, signal);
    if (typeof body !== "object" || body === null) throw new ApiRequestError(200, "Unexpected response from the server");
    return body as T;
  }

  return {
    caseLab: {
      getDiseases: (signal) => getObject<CaseFactoryDiseasesResponse>("/case-factory/diseases", signal),
      getCatalog: (signal) => getObject<CaseFactoryCatalogResponse>("/case-factory/catalog", signal),
      draw: (req) => postForJson<CaseFactoryDrawResponse>("/case-factory/draw", req),
      getPersonas: (signal) => getObject<CaseFactoryPersonasResponse>("/case-factory/personas", signal),
      getCached: (signal) => getObject<CaseFactoryCachedResponse>("/case-factory/cached", signal),
      explain: (req) => postForJson<CaseFactoryExplainResponse>("/case-factory/explain", req),
      generate: (req) => postForJson<CaseFactoryGenerateResponse>("/case-factory/generate", req),
      getPersonOptions: (caseId, personaId, signal) =>
        getObject<CaseFactoryPersonOptionsResponse>(`/case-factory/person-options?caseId=${encodeURIComponent(caseId)}&personaId=${encodeURIComponent(personaId)}`, signal),
      generateForPerson: (req) => postForJson<CaseFactoryGenerateForPersonResponse>("/case-factory/generate-for-person", req),
      play: (caseId) => postForJson<CaseFactoryPlayResponse>("/case-factory/play", { caseId }),
      getVariantBases: (signal) => getObject<CaseFactoryVariantBasesResponse>("/case-factory/variant-bases", signal),
      createVariant: (req) => postForJson<CaseFactoryVariantResponse>("/case-factory/variant", req),
      getScript: (caseId, personaId, signal) =>
        getObject<ScriptedStudent>(`/case-factory/script?caseId=${encodeURIComponent(caseId)}&personaId=${encodeURIComponent(personaId)}`, signal),
    },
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

    async createSession(req) {
      const response = await postJson("/sessions", JSON.stringify(req));
      const body = (await response.json().catch(() => null)) as Partial<CreateSessionResponse> | null;
      if (typeof body?.sessionId !== "string") {
        throw new ApiRequestError(response.status, "Unexpected response from the server");
      }
      return body as CreateSessionResponse;
    },

    async streamTurn(sessionId, req, onEvent, signal) {
      // fetchEventSource never settles for a signal that is already aborted.
      if (signal.aborted) return;
      /**
       * fetch for the stream: a network failure becomes ApiRequestError(0); an abort passes through.
       * @param input Request URL.
       * @param init Request options (carry the library's own abort signal).
       * @returns The response.
       */
      const streamFetch: typeof fetch = async (input, init) => {
        try {
          return await doFetch(input, init);
        } catch (error) {
          if (error instanceof Error && error.name === "AbortError") throw error;
          throw new ApiRequestError(0, "Server not reachable");
        }
      };
      await fetchEventSource(`${base}/sessions/${encodeURIComponent(sessionId)}/turns`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(req),
        signal,
        openWhenHidden: true,
        fetch: streamFetch,
        async onopen(response) {
          if (!response.ok) throw await toRequestError(response);
          if (!response.headers.get("content-type")?.startsWith("text/event-stream")) {
            throw new ApiRequestError(response.status, "Unexpected response from the server");
          }
        },
        onmessage(message) {
          // A fetch that ignores the abort may keep delivering; nothing reaches the caller after it.
          if (signal.aborted || !message.data) return;
          const event = parseTextTurnEvent(message.data);
          if (event) onEvent(event);
        },
        onerror(error: unknown) {
          // Throwing stops fetchEventSource's retry loop and rejects its promise.
          if (error instanceof ApiRequestError) throw error;
          throw new ApiRequestError(0, "Connection to the server lost", undefined, String(error));
        },
      });
    },

    async getScore(sessionId, signal) {
      const body = await getJson(`/sessions/${encodeURIComponent(sessionId)}/score`, signal);
      if (typeof body !== "object" || body === null || !("card" in body || "pending" in body)) {
        throw new ApiRequestError(200, "Unexpected response from the server");
      }
      return body as ScoreCardResponse;
    },

    async setSessionDebug(sessionId, debug) {
      const response = await postJson(`/sessions/${encodeURIComponent(sessionId)}/debug`, JSON.stringify({ debug }));
      const body: unknown = await response.json().catch(() => null);
      if (typeof body !== "object" || body === null || typeof (body as { debug?: unknown }).debug !== "boolean") {
        throw new ApiRequestError(200, "Unexpected response from the server");
      }
      return body as SetDebugResponse;
    },

    async endSession(sessionId) {
      const response = await postJson(`/sessions/${encodeURIComponent(sessionId)}/end`, "{}");
      await response.body?.cancel().catch(() => undefined);
    },

    async order(sessionId, method, region) {
      const req: OrderRequest = region ? { method, region } : { method };
      const response = await postJson(`/sessions/${encodeURIComponent(sessionId)}/order`, JSON.stringify(req));
      const body = (await response.json().catch(() => null)) as { result?: unknown } | null;
      const result = body === null || typeof body !== "object" ? undefined : toDiagnosticResult(body.result);
      if (!result) throw new ApiRequestError(response.status, "Unexpected response from the server");
      return result;
    },
  };
}
