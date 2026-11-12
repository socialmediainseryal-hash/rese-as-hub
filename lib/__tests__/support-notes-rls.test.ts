import { describe, expect, it } from "vitest";
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { NOTE_DELETED_BODY } from "@/lib/support-notes";

/**
 * Guard de regresión de las notas internas de soporte (mig 033), mismo estilo
 * que rls-self-update.test.ts: no ejecuta RLS (no hay BD en los unit tests),
 * lee el SQL de las migraciones y falla si alguien abre la tabla a sales /
 * office_director o hace que una nota cuente como "no leído" o avise por correo.
 *
 * Mira TODAS las migraciones, no solo la 033: una migración posterior que
 * añada una policy permisiva sobre la tabla también debe hacer fallar el test.
 */

const ROOT = process.cwd();
const MIGRATIONS_DIR = join(ROOT, "supabase", "migrations");
const TABLE = "support_internal_notes";

const migrations = readdirSync(MIGRATIONS_DIR)
  .filter((f) => f.endsWith(".sql"))
  .sort()
  .map((f) => ({ file: f, sql: readFileSync(join(MIGRATIONS_DIR, f), "utf8") }));

/** Quita comentarios SQL de línea para no casar texto de documentación. */
function stripComments(sql: string): string {
  return sql
    .split("\n")
    .map((l) => l.replace(/--.*$/, ""))
    .join("\n");
}

type Policy = { file: string; name: string; command: string; body: string };

function policiesOnNotes(): Policy[] {
  const out: Policy[] = [];
  for (const m of migrations) {
    const sql = stripComments(m.sql);
    const re = /create\s+policy\s+(\w+)\s+on\s+(?:public\.)?(\w+)\s+([\s\S]*?);/gi;
    let match: RegExpExecArray | null;
    while ((match = re.exec(sql))) {
      const [, name, table, body] = match;
      if (table !== TABLE) continue;
      const cmd = /for\s+(select|insert|update|delete|all)/i.exec(body!)?.[1]?.toLowerCase() ?? "all";
      out.push({ file: m.file, name: name!, command: cmd, body: body! });
    }
  }
  return out;
}

const policies = policiesOnNotes();
const ROLE_CHECK =
  /\(\s*select\s+role\s+from\s+(?:public\.)?profiles\s+where\s+id\s*=\s*auth\.uid\(\)\s*\)\s*in\s*\(\s*'admin'\s*,\s*'reviews_manager'\s*\)/i;
const AUTHOR_SELF = /author_id\s*=\s*auth\.uid\(\)/i;

describe("RLS support_internal_notes · sin acceso para sales ni office_director", () => {
  it("la tabla tiene RLS activada", () => {
    const all = migrations.map((m) => stripComments(m.sql)).join("\n");
    expect(
      new RegExp(`alter\\s+table\\s+(?:public\\.)?${TABLE}\\s+enable\\s+row\\s+level\\s+security`, "i").test(all),
    ).toBe(true);
  });

  it("define exactamente select, insert, update y delete (sin 'for all')", () => {
    expect(policies.map((p) => p.command).sort()).toEqual(["delete", "insert", "select", "update"]);
  });

  it.each(["select", "insert", "update", "delete"])(
    "la policy de %s exige rol admin o reviews_manager",
    (cmd) => {
      const p = policies.find((x) => x.command === cmd)!;
      expect(ROLE_CHECK.test(p.body), `${p.name} (${p.file}) no comprueba el rol`).toBe(true);
    },
  );

  it("ninguna policy menciona sales ni office_director ni anon ni abre con true", () => {
    for (const p of policies) {
      expect(/'sales'/i.test(p.body), `${p.name} menciona sales`).toBe(false);
      expect(/office_director/i.test(p.body), `${p.name} menciona office_director`).toBe(false);
      expect(/\bto\s+anon\b|\bto\s+public\b/i.test(p.body), `${p.name} abre a anon/public`).toBe(false);
      expect(
        /using\s*\(\s*true\s*\)|with\s+check\s*\(\s*true\s*\)/i.test(p.body),
        `${p.name} es permisiva`,
      ).toBe(false);
    }
  });

  it("insert fuerza author_id = auth.uid()", () => {
    const p = policies.find((x) => x.command === "insert")!;
    expect(AUTHOR_SELF.test(p.body)).toBe(true);
  });

  it.each(["update", "delete"])("%s solo para el autor", (cmd) => {
    const p = policies.find((x) => x.command === cmd)!;
    expect(AUTHOR_SELF.test(p.body)).toBe(true);
  });

  it("update lleva el mismo control en WITH CHECK (no se puede reasignar a otro)", () => {
    const p = policies.find((x) => x.command === "update")!;
    const withCheck = /with\s+check\s*\(([\s\S]*)\)\s*$/i.exec(p.body)?.[1] ?? "";
    expect(AUTHOR_SELF.test(withCheck)).toBe(true);
    expect(ROLE_CHECK.test(withCheck)).toBe(true);
  });

  it("ninguna migración da permisos a anon sobre la tabla", () => {
    for (const m of migrations) {
      const sql = stripComments(m.sql);
      expect(
        new RegExp(
          `grant\\s+[\\w\\s,]+\\s+on\\s+(?:table\\s+)?(?:public\\.)?${TABLE}\\s+to\\s+(anon|public)`,
          "i",
        ).test(sql),
        `${m.file} concede permisos a anon`,
      ).toBe(false);
    }
  });

  // Control del propio test: un caso que DEBE detectarse (evita un verde vacío).
  it("el detector de policies encuentra las 4 de la 033 (no está ciego)", () => {
    expect(policies.length).toBe(4);
    expect(policies.every((p) => p.file.startsWith("033"))).toBe(true);
  });
});

describe("Hilos de un solo nivel en BD", () => {
  const sql = stripComments(migrations.find((m) => m.file.startsWith("033"))!.sql);

  it("hay un trigger que impide responder a una respuesta", () => {
    expect(/before\s+insert\s+or\s+update\s+on\s+public\.support_internal_notes/i.test(sql)).toBe(true);
    expect(/parent_row\.parent_id\s+is\s+not\s+null/i.test(sql)).toBe(true);
  });
  it("la respuesta debe ser de la misma conversación y el padre inmutable", () => {
    expect(/parent_row\.conversation_id\s*<>\s*new\.conversation_id/i.test(sql)).toBe(true);
    expect(/new\.parent_id\s+is\s+distinct\s+from\s+old\.parent_id/i.test(sql)).toBe(true);
  });
  it("body entre 1 y 4000 caracteres", () => {
    expect(/char_length\(body\)\s+between\s+1\s+and\s+4000/i.test(sql)).toBe(true);
  });
});

describe("Autor eliminado y borrado con lápida", () => {
  const sql = stripComments(migrations.find((m) => m.file.startsWith("033"))!.sql);
  const table = /create\s+table\s+public\.support_internal_notes\s*\(([\s\S]*?)\n\);/i.exec(sql)?.[1] ?? "";

  it("author_id es nullable y pasa a NULL al borrar el perfil", () => {
    const col = /\n\s*author_id\s+uuid([\s\S]*?),\n/i.exec(table)?.[0] ?? "";
    expect(col.length).toBeGreaterThan(0);
    expect(/not\s+null/i.test(col), "author_id no puede ser NOT NULL").toBe(false);
    expect(/on\s+delete\s+set\s+null/i.test(col)).toBe(true);
  });

  it("el trigger solo permite que author_id cambie hacia NULL", () => {
    expect(/new\.author_id\s+is\s+distinct\s+from\s+old\.author_id\s+and\s+new\.author_id\s+is\s+not\s+null/i.test(sql)).toBe(
      true,
    );
  });

  it("una nota huérfana no la puede editar ni borrar nadie por la API (author_id = auth.uid())", () => {
    for (const cmd of ["update", "delete"]) {
      const p = policies.find((x) => x.command === cmd)!;
      // NULL = auth.uid() nunca es verdadero; si alguien lo cambia a 'is null' abre la puerta.
      expect(/author_id\s+is\s+null/i.test(p.body), `${p.name} abre las notas huérfanas`).toBe(false);
    }
  });

  it("borrar una raíz NO borra sus respuestas: el FK parent_id no es cascade", () => {
    const col = /\n\s*parent_id\s+uuid([\s\S]*?),\n/i.exec(table)?.[0] ?? "";
    expect(col.length).toBeGreaterThan(0);
    expect(/on\s+delete\s+cascade/i.test(col), "parent_id en cascada borraría las respuestas").toBe(false);
  });

  it("la lápida existe, es solo de raíces y su texto coincide con el de la app", () => {
    expect(/deleted_at\s+timestamptz/i.test(table)).toBe(true);
    expect(sql.includes(`body = '${NOTE_DELETED_BODY}'`)).toBe(true);
    expect(/deleted_at\s+is\s+null\s+or\s+parent_id\s+is\s+null/i.test(table)).toBe(true);
  });

  it("la lápida es inmutable y no admite respuestas nuevas", () => {
    expect(/old\.deleted_at\s+is\s+not\s+null/i.test(sql)).toBe(true);
    expect(/parent_row\.deleted_at\s+is\s+not\s+null/i.test(sql)).toBe(true);
  });

  it("INSERT: el trigger fuerza created_at, updated_at y deleted_at (el cliente no los decide)", () => {
    // Todo lo que sigue a "-- INSERT" en la función, hasta la comprobación del padre.
    // (los comentarios están quitados: el tramo INSERT empieza tras el primer `return new;`)
    const insert =
      /tg_op\s*=\s*'UPDATE'\s*then[\s\S]*?return\s+new;\s*end\s+if;([\s\S]*?)if\s+new\.parent_id\s+is\s+not\s+null/i.exec(
        sql,
      )?.[1] ?? "";
    expect(insert.length, "no se encontró el tramo INSERT del trigger").toBeGreaterThan(0);
    expect(/new\.created_at\s*:=\s*now\(\)/i.test(insert)).toBe(true);
    expect(/new\.updated_at\s*:=\s*now\(\)/i.test(insert)).toBe(true);
    expect(/new\.deleted_at\s*:=\s*null/i.test(insert)).toBe(true);
  });

  it("UPDATE: created_at siempre el original y updated_at solo avanza si cambia el body", () => {
    const update = /tg_op\s*=\s*'UPDATE'\s*then([\s\S]*?)return\s+new;/i.exec(sql)?.[1] ?? "";
    expect(update.length, "no se encontró el tramo UPDATE del trigger").toBeGreaterThan(0);
    expect(/new\.created_at\s*:=\s*old\.created_at/i.test(update)).toBe(true);
    // updated_at = now() únicamente dentro de `if new.body is distinct from old.body`.
    expect(
      /if\s+new\.body\s+is\s+distinct\s+from\s+old\.body\s+then\s+new\.updated_at\s*:=\s*now\(\)\s*;\s*else\s+new\.updated_at\s*:=\s*old\.updated_at\s*;\s*end\s+if/i.test(
        update,
      ),
    ).toBe(true);
    // Y ningún otro `updated_at := now()` suelto en el tramo UPDATE.
    expect((update.match(/new\.updated_at\s*:=\s*now\(\)/gi) ?? []).length).toBe(1);
  });

  it("la acción de borrar distingue lápida (con respuestas) y borrado real (sin ellas)", () => {
    const src = readFileSync(join(ROOT, "app", "(profile)", "soporte", "notas-actions.ts"), "utf8");
    expect(src.includes("NOTE_DELETED_BODY")).toBe(true);
    expect(/deleted_at:\s*new Date/.test(src)).toBe(true);
    expect(/replies\s*>\s*0/.test(src)).toBe(true);
    expect(/mode:\s*soft\s*\?\s*"soft"\s*:\s*"hard"/.test(src)).toBe(true);
    expect(/replies_deleted/.test(src), "ya no se borran respuestas").toBe(false);
  });
});

describe("El panel de notas sigue a la app (sin variante oscura propia)", () => {
  it("globals.css no define prefers-color-scheme (la app no tiene modo oscuro)", () => {
    const css = readFileSync(join(ROOT, "app", "globals.css"), "utf8");
    expect(/prefers-color-scheme/.test(css)).toBe(false);
  });
});

describe("Las notas no cuentan como no leído ni avisan al comercial", () => {
  it("support_unread_count() no referencia la tabla de notas en ninguna migración", () => {
    let revisadas = 0;
    for (const m of migrations) {
      const sql = stripComments(m.sql);
      const re =
        /create\s+(?:or\s+replace\s+)?function\s+(?:public\.)?support_unread_count[\s\S]*?\$\$[\s\S]*?\$\$/gi;
      let match: RegExpExecArray | null;
      while ((match = re.exec(sql))) {
        revisadas++;
        expect(match[0].includes(TABLE), `${m.file}: support_unread_count lee las notas`).toBe(false);
      }
    }
    // Si no encontró ninguna definición, el test no demostraba nada.
    expect(revisadas).toBeGreaterThan(0);
  });

  it("ninguna policy de support_messages / support_read_receipts toca las notas", () => {
    for (const m of migrations) {
      const sql = stripComments(m.sql);
      const re =
        /create\s+policy\s+\w+\s+on\s+(?:public\.)?(support_messages|support_read_receipts)\s+([\s\S]*?);/gi;
      let match: RegExpExecArray | null;
      while ((match = re.exec(sql))) {
        expect(match[2]!.includes(TABLE), `${m.file}: ${match[1]} referencia las notas`).toBe(false);
      }
    }
  });

  const actions = stripComments(
    readFileSync(join(ROOT, "app", "(profile)", "soporte", "notas-actions.ts"), "utf8")
      // Los comentarios de bloque documentan lo que NO hace; se quitan también.
      .replace(/\/\*[\s\S]*?\*\//g, ""),
  );

  it("las acciones de notas no importan ni llaman a notify-support", () => {
    expect(/notify-support|notifySupportMessage|resolveSupportRecipients/.test(actions)).toBe(false);
  });
  it("las acciones de notas no tocan last_message_at ni support_read_receipts", () => {
    expect(/last_message_at/.test(actions)).toBe(false);
    expect(/support_read_receipts|markConversationRead/.test(actions)).toBe(false);
  });
  it("las acciones de notas no usan el service-client (todo pasa por RLS)", () => {
    expect(/createServiceClient/.test(actions)).toBe(false);
  });
  it("crear y borrar dejan rastro con actorId", () => {
    expect(/internal_note_created/.test(actions)).toBe(true);
    expect(/internal_note_deleted/.test(actions)).toBe(true);
    expect((actions.match(/actorId:/g) ?? []).length).toBeGreaterThanOrEqual(2);
  });
});

describe("Las páginas solo piden las notas a admin y gestor", () => {
  it("la vista de consulta consulta la tabla dentro de if (isResponder)", () => {
    const src = readFileSync(join(ROOT, "app", "(profile)", "soporte", "[id]", "page.tsx"), "utf8");
    const idx = src.indexOf('from("support_internal_notes")');
    expect(idx).toBeGreaterThan(-1);
    const before = src.slice(0, idx);
    const open = before.lastIndexOf("if (isResponder) {");
    expect(open).toBeGreaterThan(-1);
    // Entre el `if` y la consulta no se ha cerrado el bloque (cierre a 2 espacios).
    expect(/\n  \}\n/.test(before.slice(open))).toBe(false);
  });
  it("la lista solo cuenta notas dentro de if (isResponder)", () => {
    const src = readFileSync(join(ROOT, "app", "(profile)", "soporte", "page.tsx"), "utf8");
    expect(src.includes("if (isResponder) {")).toBe(true);
    expect(src.includes("internalNoteCount: isResponder ?")).toBe(true);
  });
});
