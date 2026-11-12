import { beforeEach, describe, expect, it, vi } from "vitest";

// createInvitedProfile es server-only: se aíslan sus dependencias.
const recordAudit = vi.fn();
const insertProfile = vi.fn();
const deleteUser = vi.fn();

vi.mock("server-only", () => ({}));
vi.mock("next/headers", () => ({ headers: async () => new Map([["host", "x.test"]]) }));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("@/lib/audit", () => ({ recordAudit: (i: unknown) => recordAudit(i) }));
vi.mock("@/lib/supabase/service", () => ({
  createServiceClient: () => ({
    from: () => ({
      select: () => ({
        or: () => ({ limit: () => ({ maybeSingle: async () => ({ data: null }) }) }),
      }),
      insert: (row: unknown) => insertProfile(row),
    }),
    auth: {
      admin: {
        generateLink: async () => ({
          data: { user: { id: "new-user" }, properties: { hashed_token: "tok" } },
          error: null,
        }),
        deleteUser: (id: string) => deleteUser(id),
      },
    },
  }),
}));

import { createInvitedProfile } from "@/lib/invite";

const base = {
  fullName: "Gonzalo V",
  email: "g@x.test",
  phone: null,
  slug: "gonzalo-v",
  role: "sales" as const,
  extra: { commission_cap: 5 },
  nextPath: "/panel",
  revalidate: [],
  audit: {
    action: "invite_sales",
    actor: { id: "admin-1", role: "admin" },
    payload: { commission_cap: 5, commission_rate: 20, monthly_goal: 5 },
  },
};

describe("createInvitedProfile · auditoría de la alta", () => {
  beforeEach(() => {
    recordAudit.mockReset();
    insertProfile.mockReset();
    deleteUser.mockReset();
  });

  it("registra la alta con el actor real y el id del perfil creado", async () => {
    insertProfile.mockResolvedValue({ error: null });
    const r = await createInvitedProfile(base);
    expect(r.ok).toBe(true);
    expect(recordAudit).toHaveBeenCalledTimes(1);
    const call = recordAudit.mock.calls[0]![0];
    expect(call).toMatchObject({
      entityType: "profile",
      entityId: "new-user",
      action: "invite_sales",
      actorId: "admin-1",
    });
    expect(call.payload).toMatchObject({
      actor_id: "admin-1",
      actor_role: "admin",
      commission_cap: 5,
      commission_rate: 20,
      monthly_goal: 5,
      invited_role: "sales",
    });
  });

  it("NO registra nada si el insert del perfil falla (y deshace el usuario)", async () => {
    insertProfile.mockResolvedValue({ error: { message: "boom" } });
    const r = await createInvitedProfile(base);
    expect(r.ok).toBe(false);
    expect(recordAudit).not.toHaveBeenCalled();
    expect(deleteUser).toHaveBeenCalledWith("new-user");
  });

  it("sin `audit` no registra nada (compatibilidad con otros roles)", async () => {
    insertProfile.mockResolvedValue({ error: null });
    const { audit: _omit, ...sinAudit } = base;
    void _omit;
    const r = await createInvitedProfile(sinAudit);
    expect(r.ok).toBe(true);
    expect(recordAudit).not.toHaveBeenCalled();
  });
});
