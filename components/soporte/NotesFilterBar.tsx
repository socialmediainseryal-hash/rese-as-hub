import Link from "next/link";
import { StickyNote } from "lucide-react";
import type { NotesFilter } from "@/lib/support-notes";

type Props = {
  filter: NotesFilter;
  /** Autores de notas (admin/gestor) para el desplegable. */
  authors: { id: string; name: string }[];
};

const field = {
  padding: "6px 10px",
  border: "1px solid var(--note-border)",
  borderRadius: 8,
  background: "var(--surface)",
  color: "var(--ink)",
  fontSize: 13,
} as const;

const label = { display: "flex", flexDirection: "column", gap: 3, fontSize: 11, fontWeight: 600, color: "var(--note-ink-2)" } as const;

/**
 * Filtros por notas internas de la lista de soporte (solo admin y gestor).
 * Formulario GET sin JavaScript: los filtros viven en la URL (notas, autor,
 * desde, hasta). No se reutiliza RangePicker: está atado a los parámetros
 * from/to del resto de pantallas y a sus atajos de periodo, y aquí el rango
 * es de la fecha de la nota, no del periodo global.
 */
export function NotesFilterBar({ filter, authors }: Props) {
  const active = filter.withNotes || filter.authorId || filter.from || filter.to;
  return (
    <form
      method="get"
      style={{
        display: "flex",
        flexWrap: "wrap",
        alignItems: "flex-end",
        gap: 12,
        padding: "10px 14px",
        marginBottom: 16,
        background: "color-mix(in srgb, var(--note-bg) 40%, var(--surface))",
        border: "1px solid var(--note-border)",
        borderRadius: 12,
      }}
    >
      <span
        style={{
          display: "flex",
          alignItems: "center",
          gap: 6,
          fontSize: 12,
          fontWeight: 700,
          color: "var(--note-ink)",
          alignSelf: "center",
        }}
      >
        <StickyNote size={14} aria-hidden /> Notas internas
      </span>
      <label style={{ ...label, flexDirection: "row", alignItems: "center", gap: 6, alignSelf: "center" }}>
        <input type="checkbox" name="notas" value="1" defaultChecked={filter.withNotes} />
        <span style={{ fontSize: 13, fontWeight: 500, color: "var(--ink)" }}>Con notas</span>
      </label>
      <label style={label}>
        Autor de la nota
        <select name="autor" defaultValue={filter.authorId ?? ""} style={field}>
          <option value="">Cualquiera</option>
          {authors.map((a) => (
            <option key={a.id} value={a.id}>
              {a.name}
            </option>
          ))}
        </select>
      </label>
      <label style={label}>
        Desde
        <input type="date" name="desde" defaultValue={filter.from ?? ""} style={field} />
      </label>
      <label style={label}>
        Hasta
        <input type="date" name="hasta" defaultValue={filter.to ?? ""} style={field} />
      </label>
      <button type="submit" className="sn-btn">
        Filtrar
      </button>
      {active && (
        <Link href="/soporte" style={{ fontSize: 12.5, color: "var(--ink-3)", alignSelf: "center" }}>
          Quitar filtros
        </Link>
      )}
    </form>
  );
}
