import { isRole, type Role } from "./Rbac";

/**
 * Parse HARNESS_ROLE_ASSIGNMENTS (subject -> roles JSON object).
 * H3: result is a null-prototype map and "__proto__"/"constructor"/"prototype"
 *     subjects are rejected, so config cannot pollute Object.prototype.
 * H4: top-level value must be a plain JSON object; arrays/scalars/null are
 *     rejected wholesale (an array previously granted its roles to subject "0").
 * H8: every dropped subject/role is reported via `warn`, never silent.
 * Returns undefined when unset or invalid (viewer-only safe default).
 */
const FORBIDDEN_SUBJECTS = new Set(["__proto__", "constructor", "prototype"]);
export function parseRoleAssignments(
  raw: string | undefined,
  warn: (msg: string) => void = (m) => console.error(m),
): Record<string, readonly Role[]> | undefined {
  if (!raw) return undefined;
  let parsed: unknown;
  try { parsed = JSON.parse(raw); }
  catch { warn("[harness] Ignoring invalid HARNESS_ROLE_ASSIGNMENTS (must be JSON object)"); return undefined; }
  if (parsed === null || typeof parsed !== "object" || Array.isArray(parsed)) {
    warn("[harness] Ignoring HARNESS_ROLE_ASSIGNMENTS: top-level value must be a JSON object, not an array or scalar");
    return undefined;
  }
  const out: Record<string, readonly Role[]> = Object.create(null);
  for (const [subject, roles] of Object.entries(parsed as Record<string, unknown>)) {
    if (FORBIDDEN_SUBJECTS.has(subject)) { warn(`[harness] Dropping forbidden role-assignment subject "${subject}"`); continue; }
    if (!Array.isArray(roles)) { warn(`[harness] Dropping role assignment for "${subject}": value is not an array of roles`); continue; }
    const kept: Role[] = [];
    for (const r of roles) {
      if (isRole(r)) kept.push(r);
      else warn(`[harness] Dropping unknown role ${JSON.stringify(r)} for subject "${subject}"`);
    }
    if (kept.length) out[subject] = kept;
    else warn(`[harness] Dropping role assignment for "${subject}": no valid roles`);
  }
  return out;
}
