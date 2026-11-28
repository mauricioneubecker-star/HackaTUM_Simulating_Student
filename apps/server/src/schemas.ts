/** Request body validation (zod). Unknown keys are stripped, so newer clients with extra fields still work. */
import { z } from "zod";
import { DIAGNOSTIC_METHODS, IMAGING_REGIONS } from "@vip/shared";
import type { CreateSessionRequest, OrderRequest, PersonaId, SetDebugRequest, TextTurnRequest } from "@vip/shared";
import { ApiHttpError } from "./errors.js";

/** Longest student utterance accepted in one text turn (characters, after trimming). */
export const MAX_STUDENT_TEXT = 2000;

const CreateSessionSchema = z.object({
  caseId: z.string().min(1),
  personaId: z.string().regex(/^P-.+/, "must start with P-"),
  mode: z.enum(["voice", "text"]),
  debug: z.boolean().optional(),
  pipeline: z.enum(["cascade", "realtime"]).optional(),
});

const TextTurnSchema = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("open") }),
  z.object({ kind: z.literal("student"), text: z.string().trim().min(1).max(MAX_STUDENT_TEXT) }),
]);

const SetDebugSchema = z.object({ debug: z.boolean() });

const OrderSchema = z.object({ method: z.enum(DIAGNOSTIC_METHODS), region: z.enum(IMAGING_REGIONS).optional() });

/**
 * Validate a body against a schema.
 * @param schema Zod schema.
 * @param body Parsed request body.
 * @returns The parsed value.
 * @throws ApiHttpError 400 `invalid_body` with the issues (path + message) as details.
 */
function parseBody<T>(schema: z.ZodType<T>, body: unknown): T {
  const parsed = schema.safeParse(body);
  if (!parsed.success) {
    const issues = parsed.error.issues.map((issue) => ({ path: issue.path.join("."), message: issue.message }));
    throw new ApiHttpError(400, "invalid_body", issues);
  }
  return parsed.data;
}

/**
 * Validate `POST /api/sessions`.
 * @param body Parsed request body.
 * @returns The request: caseId non-empty, personaId `P-…`, mode voice|text, optional debug and pipeline.
 * @throws ApiHttpError 400 `invalid_body`.
 */
export function parseCreateSession(body: unknown): CreateSessionRequest {
  const parsed = parseBody(CreateSessionSchema, body);
  return { ...parsed, personaId: parsed.personaId as PersonaId };
}

/**
 * Validate `POST /api/sessions/:id/turns`.
 * @param body Parsed request body.
 * @returns `{ kind: "open" }` or `{ kind: "student", text }` with the text trimmed (1..MAX_STUDENT_TEXT chars).
 * @throws ApiHttpError 400 `invalid_body`.
 */
export function parseTextTurn(body: unknown): TextTurnRequest {
  return parseBody(TextTurnSchema, body);
}

/**
 * Validate `POST /api/sessions/:id/order` (OD-10, #77): only a known `DiagnosticMethod` passes, so an unchecked string
 * never reaches `lookupDiagnostic`. Since §4 0.2.5 (#132): an optional `region` from `IMAGING_REGIONS`.
 * @param body Parsed request body.
 * @returns `{ method }`, plus `region` when the body has one.
 * @throws ApiHttpError 400 `invalid_body` (missing body, unknown method, unknown region).
 */
export function parseOrder(body: unknown): OrderRequest {
  const { method, region } = parseBody(OrderSchema, body);
  return region === undefined ? { method } : { method, region };
}

/**
 * Validate `POST /api/sessions/:id/debug` (#129): `{ debug: boolean }`.
 * @param body Parsed request body.
 * @returns `{ debug }`.
 * @throws ApiHttpError 400 `invalid_body` (missing body, non-boolean debug).
 */
export function parseSetDebug(body: unknown): SetDebugRequest {
  return parseBody(SetDebugSchema, body);
}
