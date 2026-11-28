/**
 * Lenient zod parsers for the LiveKit room protocol (CONTRACTS §2): dispatch metadata (strict, throws)
 * and `vip.control` messages (lenient, never throws).
 */
import { z } from "zod";
import { DIAGNOSTIC_METHODS, IMAGING_REGIONS } from "@vip/shared";
import type { DispatchMetadata, ImagingRegion, PersonaId, VipControlMessage } from "@vip/shared";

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
  // Since §2 0.3.13 (#132): `region` is read apart from this schema (see `orderRegion`), so an unknown region drops
  // only the region, never the order.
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

const regionSchema = z.enum(IMAGING_REGIONS);

/**
 * Read the optional `region` of an order (CONTRACTS §2 0.3.13, #132). Lenient: a region this agent does not know
 * is dropped with a log line and the order goes through without it.
 * @param raw The parsed message object.
 * @param log Called once when a region is dropped.
 * @returns The region, or undefined when absent or unknown.
 */
function orderRegion(raw: unknown, log?: (line: string) => void): ImagingRegion | undefined {
  const region = (raw as { region?: unknown }).region;
  if (region === undefined) return undefined;
  const r = regionSchema.safeParse(region);
  if (r.success) return r.data;
  log?.(`vip.control order: unknown region ${JSON.stringify(region)} dropped, order placed without a region`);
  return undefined;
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
  if (r.success) {
    if (r.data.type !== "order") return r.data;
    const region = orderRegion(raw, log);
    return region ? { ...r.data, region } : r.data;
  }
  const type = typeof raw === "object" && raw !== null ? (raw as { type?: unknown }).type : undefined;
  log?.(`vip.control ignored: unknown or invalid message type ${JSON.stringify(type)}`);
  return undefined;
}
