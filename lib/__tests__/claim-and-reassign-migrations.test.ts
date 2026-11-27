import { describe, expect, it } from "vitest";
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";

/**
 * Guards de regresión de las migraciones 034 (reclamar en fichas con cliente
 * propio) y 035 (historial de reasignaciones con motivo). Mismo estilo que
 * support-notes-rls.test.ts: no hay BD en los unit tests, se lee el SQL.
 */

const DIR = join(process.cwd(), "supabase", "migrations");
const files = readdirSync(DIR).filter((f) => f.endsWith(".sql")).sort();
const read = (prefix: string) =>
  readFileSync(join(DIR, files.find((f) => f.startsWith(prefix))!), "utf8");
const strip = (sql: string) =>
  sql.split("\n").map((l) => l.replace(/--.*$/, "")).join("\n");

function policies(sql: string, table: string) {
  const out: { name: string; cmd: string; body: string }[] = [];
  const re = /create\s+policy\s+(\w+)\s+on\s+(?:public\.)?(\w+)\s+([\s\S]*?);/gi;
  let m: RegExpExecArray | null;
  while ((m = re.exec(strip(sql)))) {
    if (m[2] !== table) continue;
    out.push({
      name: m[1]!,
      cmd: /for\s+(select|insert|update|delete|all)/i.exec(m[3]!)?.[1]?.toLowerCase() ?? "all",
      body: m[3]!,
    });
  }
  return out;
}

describe("mig 034 · reclamar huérfanas en fichas con cliente propio", () => {
  const sql = read("034");
  const ps = policies(sql, "reviews");
  const select = ps.find((p) => p.name === "reviews_unmatched_location_select")!;
  const update = ps.find((p) => p.name === "reviews_sales_claim_update")!;

  it("reescribe las dos policies de mig 032", () => {
    expect(select).toBeDefined();
    expect(update).toBeDefined();
  });

  it("la condición extra pasa por cross_location_can_claim (solo cross_location + escrituracion_target o cliente propio)", () => {
    const fn = /create\s+or\s+replace\s+function\s+public\.cross_location_can_claim[\s\S]*?\$\$;/i.exec(strip(sql))![0];
    expect(/is_cross_location_producer\(\)/i.test(fn)).toBe(true);
    expect(/escrituracion_target/i.test(fn)).toBe(true);
    expect(/c\.sales_id\s*=\s*auth\.uid\(\)\s+and\s+c\.location_id\s*=\s*loc/i.test(fn)).toBe(true);
  });

  it("un sales normal no cambia: sigue pudiendo solo en current_user_location()", () => {
    for (const p of [select, update]) {
      expect(/location_id\s*=\s*public\.current_user_location\(\)/i.test(p.body)).toBe(true);
    }
  });

  it("el WITH CHECK del claim NO se relaja", () => {
    const wc = /with\s+check\s*\(([\s\S]*)\)\s*$/i.exec(update.body)![1]!;
    expect(/sales_id\s*=\s*auth\.uid\(\)/i.test(wc)).toBe(true);
    expect(/match_state\s*=\s*'counted'/i.test(wc)).toBe(true);
    expect(/removed_at\s+is\s+null/i.test(wc)).toBe(true);
    expect(/current_role\(\)\s*=\s*'sales'/i.test(wc)).toBe(true);
  });

  it("no abre nada a anon ni con true", () => {
    for (const p of [select, update]) {
      expect(/\bto\s+anon\b|\bto\s+public\b/i.test(p.body)).toBe(false);
      expect(/using\s*\(\s*true\s*\)|with\s+check\s*\(\s*true\s*\)/i.test(p.body)).toBe(false);
    }
  });
});

describe("mig 035 · review_reassignments: motivo solo para admin y gestor", () => {
  const all = files.map((f) => strip(readFileSync(join(DIR, f), "utf8"))).join("\n");
  const ps = files.flatMap((f) => policies(readFileSync(join(DIR, f), "utf8"), "review_reassignments"));

  it("RLS activada", () => {
    expect(/alter\s+table\s+public\.review_reassignments\s+enable\s+row\s+level\s+security/i.test(all)).toBe(true);
  });

  it("una única policy: SELECT solo para admin y reviews_manager (sin escritura)", () => {
    expect(ps).toHaveLength(1);
    expect(ps[0]!.cmd).toBe("select");
    expect(/current_role\(\)\s+in\s*\(\s*'admin'\s*,\s*'reviews_manager'\s*\)/i.test(ps[0]!.body)).toBe(true);
  });

  it("ni sales ni office_director ni anon pueden leer los motivos", () => {
    for (const p of ps) {
      expect(/'sales'/i.test(p.body)).toBe(false);
      expect(/office_director/i.test(p.body)).toBe(false);
      expect(/\bto\s+anon\b|\bto\s+public\b/i.test(p.body)).toBe(false);
      expect(/using\s*\(\s*true\s*\)/i.test(p.body)).toBe(false);
    }
  });

  it("ninguna migración concede permisos de tabla a anon/public/authenticated sobre ella", () => {
    expect(
      /grant\s+[\w\s,]+\s+on\s+(?:table\s+)?(?:public\.)?review_reassignments\s+to/i.test(all),
    ).toBe(false);
  });

  it("el motivo NO vive en reviews (la leen los comerciales)", () => {
    expect(/alter\s+table\s+(?:public\.)?reviews\s[^;]*\breason\b/i.test(all)).toBe(false);
  });

  // Control: el detector encuentra la policy (evita un verde vacío).
  it("el detector no está ciego", () => {
    expect(ps[0]!.name).toBe("review_reassignments_admin_manager_select");
  });
});
