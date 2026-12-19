import { randomUUID } from "node:crypto";
import { ForbiddenError } from "./Rbac";

export type AuditOutcome = "allowed" | "denied" | "error";
export interface AuditEvent {
  readonly id: string; readonly occurredAt: string; readonly correlationId: string;
  readonly subject: string; readonly action: string; readonly resource?: string;
  readonly outcome: AuditOutcome; readonly metadata?: Readonly<Record<string, unknown>>;
}
export interface AuditSink { append(event: AuditEvent): Promise<void> | void; }
export const auditEvent = (input: Omit<AuditEvent, "id" | "occurredAt">): AuditEvent => ({
  ...input, id: randomUUID(), occurredAt: new Date().toISOString(),
});
export const withAudit = async <T>(sink: AuditSink, input: Omit<AuditEvent, "id" | "occurredAt"|"outcome">, operation: () => Promise<T>): Promise<T> => {
  // Audit appends are best-effort and isolated from the operation (H5/H6):
  // a failing sink must neither mask the original error/denial (H5) nor be
  // misclassified as one (H6). Sink failures are logged, never thrown.
  const appendBestEffort = async (event: AuditEvent): Promise<void> => {
    try { await sink.append(event); }
    catch (sinkError) { console.error(`[audit] sink append failed (${event.outcome} ${event.action}): ${String(sinkError)}`); }
  };
  let result: T;
  try { result = await operation(); }
  catch (error) {
    const denied = error instanceof ForbiddenError;
    await appendBestEffort(auditEvent({
      ...input,
      outcome: denied ? "denied" : "error",
      metadata: denied ? { permission: error.permission } : { error: String(error) },
    }));
    throw error;
  }
  await appendBestEffort(auditEvent({ ...input, outcome: "allowed" }));
  return result;
};
