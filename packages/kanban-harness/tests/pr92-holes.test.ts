/** Focused closure tests for the 8 holes left open after PR #92 (H3-H10; H10 is test-scaffolding dedupe in runtime-wiring.test.ts). */
import { describe, it, expect, vi } from "vitest";
import { parseRoleAssignments } from "../src/compliance/RoleAssignments";
import { withAudit, type AuditEvent, type AuditSink } from "../src/compliance/AuditLog";
import { ForbiddenError, ROLES, isRole } from "../src/compliance/Rbac";
import { createHarnessServer } from "../src/server/HarnessServer";

const input = { correlationId: "c1", subject: "eve", action: "task:create", resource: "/tasks" };

describe("PR92 remaining holes", () => {
  it("H3: __proto__ subject cannot pollute the role map prototype", () => {
    const warn = vi.fn();
    const out = parseRoleAssignments('{"__proto__":["admin"],"remy":["operator"]}', warn)!;
    expect(Object.getPrototypeOf(out)).toBeNull();
    expect(Object.hasOwn(out, "__proto__")).toBe(false);
    expect(({} as Record<string, unknown>).admin).toBeUndefined();
    expect(out.remy).toEqual(["operator"]);
    expect(warn).toHaveBeenCalledWith(expect.stringContaining("__proto__"));
  });

  it("H4: top-level JSON array config is rejected, granting nothing to subject 0", () => {
    const warn = vi.fn();
    expect(parseRoleAssignments('[["admin"]]', warn)).toBeUndefined();
    expect(parseRoleAssignments('"admin"', warn)).toBeUndefined();
    expect(parseRoleAssignments("null", warn)).toBeUndefined();
    expect(warn).toHaveBeenCalled();
  });

  it("H5: failing audit append does not mask the original denial", async () => {
    const sink: AuditSink = { append: () => { throw new Error("sink down"); } };
    await expect(withAudit(sink, input, async () => { throw new ForbiddenError("task:write"); }))
      .rejects.toBeInstanceOf(ForbiddenError);
  });

  it("H6: ForbiddenError from success-event append is not misclassified as denied", async () => {
    const events: AuditEvent[] = [];
    const sink: AuditSink = { append: (e) => { events.push(e); throw new ForbiddenError("audit:read"); } };
    await expect(withAudit(sink, input, async () => "ok")).resolves.toBe("ok");
    expect(events.map(e => e.outcome)).toEqual(["allowed"]);
  });

  it("H7: role names have one source of truth", () => {
    expect([...ROLES]).toEqual(["viewer", "operator", "auditor", "admin"]);
    expect(ROLES.every(isRole)).toBe(true);
    expect(isRole("superuser")).toBe(false);
    // parser and server both validate via isRole/ROLES from Rbac.ts
    expect(parseRoleAssignments('{"a":["admin","nope"]}', vi.fn())!.a).toEqual(["admin"]);
  });

  it("H8: invalid roles/subjects are dropped loudly, not silently", () => {
    const warn = vi.fn();
    const out = parseRoleAssignments('{"a":["admn"],"b":"admin","c":["bogus"],"d":["viewer"]}', warn)!;
    expect(out).toEqual({ d: ["viewer"] });
    expect(warn.mock.calls.length).toBeGreaterThanOrEqual(3);
  });

  it("H9: trustProxyHeaders + roleAssignments warns that headers win", () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    const server = createHarnessServer({} as never, { getTickCount: () => 0 } as never, 0, undefined,
      { trustProxyHeaders: true, roleAssignments: { remy: ["admin"] } });
    expect(warn).toHaveBeenCalledWith(expect.stringContaining("roleAssignments is ignored"));
    server.close(); warn.mockRestore();
  });
});
