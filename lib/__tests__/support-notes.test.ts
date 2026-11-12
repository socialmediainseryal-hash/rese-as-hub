import { describe, expect, it } from "vitest";
import {
  buildThreads,
  checkReplyTarget,
  createNoteSchema,
  madridDayStartIso,
  madridNextDayStartIso,
  NOTE_DELETED_BODY,
  notesFilterActive,
  parseNotesFilter,
  parseYmd,
  relativeTimeEs,
  updateNoteSchema,
  type NoteRow,
} from "@/lib/support-notes";

const U = "11111111-1111-4111-8111-111111111111";
const C = "22222222-2222-4222-8222-222222222222";

describe("createNoteSchema / updateNoteSchema", () => {
  it("acepta una nota normal y recorta espacios", () => {
    const r = createNoteSchema.parse({ conversationId: C, body: "  hola  " });
    expect(r.body).toBe("hola");
  });
  it("rechaza vacío o solo espacios", () => {
    expect(createNoteSchema.safeParse({ conversationId: C, body: "   " }).success).toBe(false);
    expect(updateNoteSchema.safeParse({ noteId: U, body: "" }).success).toBe(false);
  });
  it("límite 4000: 4000 vale, 4001 no", () => {
    expect(createNoteSchema.safeParse({ conversationId: C, body: "a".repeat(4000) }).success).toBe(true);
    expect(createNoteSchema.safeParse({ conversationId: C, body: "a".repeat(4001) }).success).toBe(false);
  });
  it("ids deben ser uuid", () => {
    expect(createNoteSchema.safeParse({ conversationId: "x", body: "a" }).success).toBe(false);
    expect(createNoteSchema.safeParse({ conversationId: C, parentId: "x", body: "a" }).success).toBe(false);
    expect(createNoteSchema.safeParse({ conversationId: C, parentId: null, body: "a" }).success).toBe(true);
  });
});

describe("checkReplyTarget · un solo nivel", () => {
  it("permite responder a una nota raíz de la misma consulta", () => {
    expect(checkReplyTarget({ conversation_id: C, parent_id: null }, C)).toBeNull();
  });
  it("no permite responder a una respuesta", () => {
    expect(checkReplyTarget({ conversation_id: C, parent_id: U }, C)).toMatch(/solo un nivel/);
  });
  it("no permite responder a una nota borrada (lápida)", () => {
    expect(
      checkReplyTarget({ conversation_id: C, parent_id: null, deleted_at: "2026-11-12T10:00:00Z" }, C),
    ).toMatch(/nota borrada/);
    expect(checkReplyTarget({ conversation_id: C, parent_id: null, deleted_at: null }, C)).toBeNull();
  });
  it("no permite padre de otra consulta ni inexistente", () => {
    expect(checkReplyTarget({ conversation_id: U, parent_id: null }, C)).toMatch(/otra consulta/);
    expect(checkReplyTarget(null, C)).toMatch(/no existe/);
  });
});

function note(id: string, parent: string | null, at: string): NoteRow {
  return {
    id,
    conversation_id: C,
    author_id: U,
    parent_id: parent,
    body: id,
    deleted_at: null,
    created_at: at,
    updated_at: at,
  };
}

describe("buildThreads", () => {
  it("raíces de más nuevas a más viejas y respuestas en orden de lectura", () => {
    const t = buildThreads([
      note("a", null, "2026-11-01T10:00:00Z"),
      note("b", null, "2026-11-02T10:00:00Z"),
      note("a2", "a", "2026-11-01T12:00:00Z"),
      note("a1", "a", "2026-11-01T11:00:00Z"),
    ]);
    expect(t.map((x) => x.note.id)).toEqual(["b", "a"]);
    expect(t[1]!.replies.map((r) => r.id)).toEqual(["a1", "a2"]);
    expect(t[0]!.replies).toEqual([]);
  });
  it("una respuesta huérfana no se pierde: sale como raíz", () => {
    const t = buildThreads([note("r", "no-existe", "2026-11-01T10:00:00Z")]);
    expect(t).toHaveLength(1);
    expect(t[0]!.note.id).toBe("r");
  });
  it("una raíz borrada (lápida) conserva sus respuestas", () => {
    const tomb = { ...note("a", null, "2026-11-01T10:00:00Z"), body: NOTE_DELETED_BODY, deleted_at: "2026-11-02T00:00:00Z" };
    const t = buildThreads([tomb, note("a1", "a", "2026-11-01T11:00:00Z")]);
    expect(t).toHaveLength(1);
    expect(t[0]!.note.body).toBe("[nota borrada]");
    expect(t[0]!.replies.map((r) => r.id)).toEqual(["a1"]);
  });
  it("un autor eliminado (author_id null) no rompe el agrupado", () => {
    const orphan = { ...note("o", null, "2026-11-01T10:00:00Z"), author_id: null };
    expect(buildThreads([orphan])[0]!.note.author_id).toBeNull();
  });
  it("lista vacía", () => {
    expect(buildThreads([])).toEqual([]);
  });
});

describe("relativeTimeEs", () => {
  const now = new Date("2026-11-12T12:00:00Z").getTime();
  it.each([
    ["2026-11-12T11:59:40Z", "ahora"],
    ["2026-11-12T11:30:00Z", "hace 30 min"],
    ["2026-11-12T10:00:00Z", "hace 2 h"],
    ["2026-11-09T12:00:00Z", "hace 3 d"],
  ])("%s da %s", (iso, expected) => {
    expect(relativeTimeEs(iso, now)).toBe(expected);
  });
});

describe("fechas de los filtros (Europe/Madrid)", () => {
  it("parseYmd valida calendario real", () => {
    expect(parseYmd("2026-11-12")).toBe("2026-11-12");
    expect(parseYmd("2026-02-30")).toBeNull();
    expect(parseYmd("12/11/2026")).toBeNull();
    expect(parseYmd("")).toBeNull();
    expect(parseYmd(undefined)).toBeNull();
  });
  it("inicio de día en invierno (UTC+1) y verano (UTC+2)", () => {
    expect(madridDayStartIso("2026-11-12")).toBe("2026-11-11T23:00:00.000Z");
    expect(madridDayStartIso("2026-07-01")).toBe("2026-06-30T22:00:00.000Z");
  });
  it("cambios de hora: 29/03/2026 (primavera) y 25/10/2026 (otoño)", () => {
    expect(madridDayStartIso("2026-03-29")).toBe("2026-03-28T23:00:00.000Z");
    expect(madridNextDayStartIso("2026-03-29")).toBe("2026-03-29T22:00:00.000Z");
    expect(madridDayStartIso("2026-10-25")).toBe("2026-10-24T22:00:00.000Z");
    expect(madridNextDayStartIso("2026-10-25")).toBe("2026-10-25T23:00:00.000Z");
  });
});

describe("parseNotesFilter", () => {
  it("sin parámetros no hay filtro", () => {
    expect(notesFilterActive(parseNotesFilter({}))).toBe(false);
  });
  it("cualquier parámetro válido activa el filtro", () => {
    expect(parseNotesFilter({ notas: "1" }).withNotes).toBe(true);
    expect(notesFilterActive(parseNotesFilter({ autor: U }))).toBe(true);
    expect(notesFilterActive(parseNotesFilter({ desde: "2026-11-01" }))).toBe(true);
  });
  it("valores inválidos se ignoran (no rompen ni filtran)", () => {
    const f = parseNotesFilter({ notas: "si", autor: "no-uuid", desde: "ayer", hasta: "2026-13-40" });
    expect(f).toEqual({ withNotes: false, authorId: null, from: null, to: null });
  });
});
