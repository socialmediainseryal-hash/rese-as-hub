import { describe, it, expect, vi, afterEach } from "vitest";
import { recordReassignment, type ReassignmentRecord } from "../review-reassignments";

const record: ReassignmentRecord = {
  review_id: "rev-1",
  actor_id: "admin-1",
  actor_role: "admin",
  from_sales_id: "a",
  to_sales_id: "b",
  from_client_id: null,
  to_client_id: null,
  reason: "Pidió a Victoria, no a Viktoria",
};

afterEach(() => vi.restoreAllMocks());

describe("recordReassignment: el historial nunca bloquea la reasignación", () => {
  it("si el insert devuelve error: no lanza, devuelve false y lo registra en logs", async () => {
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    const admin: any = {
      from: () => ({ insert: async () => ({ error: { message: "boom" } }) }),
    };
    await expect(recordReassignment(admin, record)).resolves.toBe(false);
    expect(log).toHaveBeenCalledTimes(1);
    expect(String(log.mock.calls[0]![0])).toContain("review_reassignments");
  });

  it("si el insert LANZA (red, etc.): no lanza, devuelve false y lo registra", async () => {
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    const admin: any = {
      from: () => ({
        insert: async () => {
          throw new Error("network down");
        },
      }),
    };
    await expect(recordReassignment(admin, record)).resolves.toBe(false);
    expect(log).toHaveBeenCalledTimes(1);
  });

  it("si va bien: true y escribe la fila con el motivo", async () => {
    const insert = vi.fn(async () => ({ error: null }));
    const from = vi.fn(() => ({ insert }));
    await expect(recordReassignment({ from } as any, record)).resolves.toBe(true);
    expect(from).toHaveBeenCalledWith("review_reassignments");
    expect(insert).toHaveBeenCalledWith(record);
  });
});
