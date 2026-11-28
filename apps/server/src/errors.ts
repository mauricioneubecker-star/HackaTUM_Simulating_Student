/**
 * HTTP errors as `ApiError` bodies. Codes are server-local strings (listed in the T-CM5 plan, issue #4):
 * invalid_body, unknown_case, unknown_persona, voice_unavailable, engine_unavailable, session_not_found,
 * not_a_text_session, open_first, already_open, turn_in_flight, session_ended, not_found, unsupported_media_type, internal.
 */
import type { ApiError } from "@vip/shared";

/** An error a route throws on purpose; the error handler turns it into `{ error: code, details? }`. */
export class ApiHttpError extends Error {
  /**
   * @param status HTTP status.
   * @param code `ApiError.error` code.
   * @param details Optional `ApiError.details` (sent to the client).
   */
  constructor(
    readonly status: number,
    readonly code: string,
    readonly details?: unknown,
  ) {
    super(code);
    this.name = "ApiHttpError";
  }
}

/**
 * Status code a Fastify error carries, if any.
 * @param err Thrown value.
 * @returns `statusCode` when it is a number.
 */
function statusOf(err: unknown): number | undefined {
  const status = typeof err === "object" && err !== null ? (err as { statusCode?: unknown }).statusCode : undefined;
  return typeof status === "number" ? status : undefined;
}

/**
 * Map any thrown value to an HTTP status and an ApiError body.
 * ApiHttpError keeps its status, code and details. Fastify's own 4xx errors (e.g. FST_ERR_CTP_INVALID_JSON_BODY)
 * become 400 `invalid_body`, 415 becomes `unsupported_media_type`. Everything else is 500 `internal` with no
 * details, so no message or stack reaches the client.
 * @param err Thrown value.
 * @returns Status and body.
 */
export function toApiError(err: unknown): { status: number; body: ApiError } {
  if (err instanceof ApiHttpError) {
    return { status: err.status, body: err.details === undefined ? { error: err.code } : { error: err.code, details: err.details } };
  }
  const status = statusOf(err);
  if (status === 415) return { status: 415, body: { error: "unsupported_media_type" } };
  if (status !== undefined && status >= 400 && status < 500) return { status: 400, body: { error: "invalid_body" } };
  return { status: 500, body: { error: "internal" } };
}
