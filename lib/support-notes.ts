/**
 * Notas internas de soporte (mig 033). Funciones puras, sin I/O: validación
 * (Zod), regla de un solo nivel, agrupado en hilos, fecha relativa y rangos de
 * fechas de los filtros. Las usan la server action, el panel y la lista.
 */
import { z } from "zod";

export const NOTE_MAX_LENGTH = 4000;

export const noteBodySchema = z
  .string()
  .transform((s) => s.trim())
  .pipe(
    z
      .string()
      .min(1, "La nota no puede estar vacía.")
      .max(NOTE_MAX_LENGTH, `La nota no puede superar los ${NOTE_MAX_LENGTH} caracteres.`),
  );

export const createNoteSchema = z.object({
  conversationId: z.string().uuid(),
  /** Solo para responder a una nota de primer nivel (ver checkReplyTarget). */
  parentId: z.string().uuid().nullable().optional(),
  body: noteBodySchema,
});

export const updateNoteSchema = z.object({
  noteId: z.string().uuid(),
  body: noteBodySchema,
});

export const deleteNoteSchema = z.object({ noteId: z.string().uuid() });

/** Texto fijo de la "lápida": nota raíz borrada que conserva respuestas (mig 033). */
export const NOTE_DELETED_BODY = "[nota borrada]";

export type NoteParent = {
  conversation_id: string;
  parent_id: string | null;
  /** Lápida: no admite respuestas nuevas. */
  deleted_at?: string | null;
};

/**
 * Regla de UN nivel: una respuesta solo puede colgar de una nota de primer
 * nivel (parent_id null) y de la misma conversación. Devuelve el mensaje de
 * error o null si es válido. La misma regla la impone el trigger de la mig 033;
 * aquí sirve para dar un error claro antes de llegar a la BD.
 */
export function checkReplyTarget(
  parent: NoteParent | null | undefined,
  conversationId: string,
): string | null {
  if (!parent) return "La nota a la que respondes no existe.";
  if (parent.conversation_id !== conversationId) {
    return "La nota a la que respondes es de otra consulta.";
  }
  if (parent.parent_id !== null) {
    return "No se puede responder a una respuesta (solo un nivel).";
  }
  if (parent.deleted_at) return "No se puede responder a una nota borrada.";
  return null;
}

export type NoteRow = {
  id: string;
  conversation_id: string;
  /** null = autor eliminado (on delete set null). */
  author_id: string | null;
  parent_id: string | null;
  body: string;
  /** Lápida: raíz borrada con respuestas (body = NOTE_DELETED_BODY). */
  deleted_at: string | null;
  created_at: string;
  updated_at: string;
};

export type NoteThread<T extends NoteRow = NoteRow> = { note: T; replies: T[] };

/**
 * Agrupa notas planas en hilos de un nivel: las raíces por fecha descendente
 * (lo último arriba) y sus respuestas por fecha ascendente (se leen en orden).
 * Una respuesta cuyo padre no está en la lista (no debería pasar: el FK impide
 * borrar una raíz con respuestas) se trata como raíz para no perderla.
 */
export function buildThreads<T extends NoteRow>(notes: T[]): NoteThread<T>[] {
  const ids = new Set(notes.map((n) => n.id));
  const roots = notes.filter((n) => n.parent_id === null || !ids.has(n.parent_id));
  const byParent = new Map<string, T[]>();
  for (const n of notes) {
    if (n.parent_id !== null && ids.has(n.parent_id)) {
      const list = byParent.get(n.parent_id) ?? [];
      list.push(n);
      byParent.set(n.parent_id, list);
    }
  }
  const time = (n: T) => new Date(n.created_at).getTime();
  return roots
    .slice()
    .sort((a, b) => time(b) - time(a))
    .map((note) => ({
      note,
      replies: (byParent.get(note.id) ?? []).slice().sort((a, b) => time(a) - time(b)),
    }));
}

/** "hace 2 h", "hace 3 d"… Pasados 30 días, la fecha corta. */
export function relativeTimeEs(dateStr: string, now: number = Date.now()): string {
  const diff = now - new Date(dateStr).getTime();
  const mins = Math.floor(diff / 60000);
  if (mins < 1) return "ahora";
  if (mins < 60) return `hace ${mins} min`;
  const hrs = Math.floor(mins / 60);
  if (hrs < 24) return `hace ${hrs} h`;
  const days = Math.floor(hrs / 24);
  if (days < 30) return `hace ${days} d`;
  return new Date(dateStr).toLocaleDateString("es-ES", {
    day: "numeric",
    month: "short",
    year: "numeric",
    timeZone: "Europe/Madrid",
  });
}

/** Fecha completa para el tooltip ("12 de noviembre de 2026, 14:03"). */
export function fullDateEs(dateStr: string): string {
  return new Date(dateStr).toLocaleString("es-ES", {
    day: "numeric",
    month: "long",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    timeZone: "Europe/Madrid",
  });
}

const YMD = /^\d{4}-\d{2}-\d{2}$/;

/** yyyy-mm-dd válido (calendario real) o null. */
export function parseYmd(value: string | undefined | null): string | null {
  if (!value || !YMD.test(value)) return null;
  const d = new Date(`${value}T00:00:00Z`);
  if (Number.isNaN(d.getTime()) || d.toISOString().slice(0, 10) !== value) return null;
  return value;
}

/** Instante ISO (UTC) en que EMPIEZA ese día en Europe/Madrid. */
export function madridDayStartIso(ymd: string): string {
  const utcMidnight = new Date(`${ymd}T00:00:00Z`);
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: "Europe/Madrid",
    timeZoneName: "longOffset",
  }).formatToParts(utcMidnight);
  const tz = parts.find((p) => p.type === "timeZoneName")?.value ?? "GMT+00:00";
  const m = /GMT([+-])(\d{2}):?(\d{2})?/.exec(tz);
  const sign = m?.[1] === "-" ? -1 : 1;
  const offsetMin = m ? sign * (Number(m[2]) * 60 + Number(m[3] ?? 0)) : 0;
  return new Date(utcMidnight.getTime() - offsetMin * 60000).toISOString();
}

/** Instante ISO (exclusivo) del día siguiente al indicado, en Madrid. */
export function madridNextDayStartIso(ymd: string): string {
  const next = new Date(`${ymd}T00:00:00Z`);
  next.setUTCDate(next.getUTCDate() + 1);
  return madridDayStartIso(next.toISOString().slice(0, 10));
}

export type NotesFilter = {
  withNotes: boolean;
  authorId: string | null;
  from: string | null;
  to: string | null;
};

/** Filtros de la lista a partir de los query params. Valores inválidos se ignoran. */
export function parseNotesFilter(sp: {
  notas?: string;
  autor?: string;
  desde?: string;
  hasta?: string;
}): NotesFilter {
  const authorOk = z.string().uuid().safeParse(sp.autor);
  return {
    withNotes: sp.notas === "1",
    authorId: authorOk.success ? authorOk.data : null,
    from: parseYmd(sp.desde),
    to: parseYmd(sp.hasta),
  };
}

/** ¿Hay algún filtro de notas activo? Implica "con notas". */
export function notesFilterActive(f: NotesFilter): boolean {
  return f.withNotes || f.authorId !== null || f.from !== null || f.to !== null;
}
