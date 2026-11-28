/**
 * Lenient zod parsers for the LiveKit room protocol (CONTRACTS §2): dispatch metadata (strict, throws)
 * and `vip.control` messages (lenient, never throws).
 */
import { z } from "zod";
import { DIAGNOSTIC_METHODS } from "@vip/shared";
import type { DispatchMetadata, PersonaId, VipControlMessage } from "@vip/shared";

const dispatchSchema = z.object({
  sessionId: z.string().min(1),
  caseId: z.string().min(1),
  personaId: z.string().regex(/^P-.+/, 'personaId must look like "P-..."'),
  debug: z.boolean(),
  pipeline: z.enum(["cascade", "realtime"]).optional(),
});

const controlSchema = z.discriminatedUnion("type", [
  z.object({ type: z.literal("end_session") }),
  z.object({ type: z.literal("set_debug"), debug: z.boolean() }),
  // Since §2 0.3.10 (OD-10, #77): an unknown method (e.g. "ct") fails here and is dropped with a log line.
  z.object({ type: z.literal("order"), method: z.enum(DIAGNOSTIC_METHODS) }),
]);

/**
 * Parse the dispatch metadata JSON of a job.
 * @param json Raw `ctx.job.metadata` string.
 * @returns The validated metadata.
 * @throws If the JSON is malformed or does not match `DispatchMetadata`.
 */
export function parseDispatchMetadata(json: string): DispatchMetadata {
  let raw: unknown;
  try {
    raw = JSON.parse(json);
  } catch {
    throw new Error("dispatch metadata is not valid JSON");
  }
  const r = dispatchSchema.safeParse(raw);
  if (!r.success) throw new Error(`invalid dispatch metadata: ${r.error.issues.map((i) => i.path.join(".") + " " + i.message).join("; ")}`);
  const meta: DispatchMetadata = {
    sessionId: r.data.sessionId,
    caseId: r.data.caseId,
    personaId: r.data.personaId as PersonaId,
    debug: r.data.debug,
  };
  if (r.data.pipeline) meta.pipeline = r.data.pipeline;
  return meta;
}

/**
 * Parse a `vip.control` message leniently (forward compatibility, CONTRACTS §2 0.3.1).
 * @param text Raw text of the stream.
 * @param log Called once with a short line when the message is ignored (default: none).
 * @returns The message, or undefined for malformed JSON, an unknown `type` or invalid fields.
 */
export function parseControlMessage(text: string, log?: (line: string) => void): VipControlMessage | undefined {
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    log?.("vip.control ignored: malformed JSON");
    return undefined;
  }
  const r = controlSchema.safeParse(raw);
  if (r.success) return r.data;
  const type = typeof raw === "object" && raw !== null ? (raw as { type?: unknown }).type : undefined;
  log?.(`vip.control ignored: unknown or invalid message type ${JSON.stringify(type)}`);
  return undefined;
}
