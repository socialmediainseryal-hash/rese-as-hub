import type { SupabaseClient } from "@supabase/supabase-js";
import { sameGoogleAuthor } from "@/lib/matching/attribute-review";

// Los clientes de sesión y service-role llevan genéricos distintos (Database);
// aquí solo se hace `.from()` y las filas llevan su propio tipo.
type AnySupabase = SupabaseClient<any, any, any>;

/**
 * Una reseña pagable por persona y comercial, ENTRE FICHAS DISTINTAS.
 *
 * Reglas (CLAUDE.md §4.65):
 *   1. Solo se aplica entre reseñas de FICHAS DISTINTAS. Dos reseñas del mismo
 *      autor en la misma ficha son siempre pagables: Google solo permite una
 *      por cuenta y ficha, así que son personas distintas que se llaman igual.
 *   2. Los anónimos (sin nombre legible) no se agrupan con nadie: siempre
 *      pagables (salvo la dedupe por cliente que ya existe, §4.61).
 *   3. Se mira TODO el historial `counted` del comercial, no solo el periodo:
 *      una reseña es NO pagable si el mismo autor ya tiene con ese comercial una
 *      reseña anterior PAGABLE en OTRA ficha, aunque sea de un periodo previo.
 *
 * Las no pagables siguen contando para producción y ranking (los `counted` no se
 * tocan); solo dejan de sumar en `payableCount` / € / Excel. Reseñas del mismo
 * autor a comerciales distintos se pagan a cada uno: se calcula siempre con las
 * reseñas de UN comercial.
 */
export const NOT_PAYABLE_SAME_PERSON = "No pagable: misma persona";

export type PayabilityInput = {
  id: string;
  author_name: string | null | undefined;
  google_created_at: string;
  location_id: string;
};

const ANON = new Set(["", "anonimo", "anónimo", "a google user", "usuario de google"]);

function isAnonymous(name: string | null | undefined): boolean {
  return ANON.has((name ?? "").trim().toLowerCase());
}

/**
 * `id → pagable` para TODAS las reseñas recibidas (historial completo del
 * comercial, solo `counted` no duplicadas ni eliminadas). Pura.
 * Se recorre de la más antigua a la más reciente (desempate: orden de entrada);
 * cada una se compara solo con las anteriores que resultaron pagables.
 */
export function computePayability(
  history: ReadonlyArray<PayabilityInput>,
): Map<string, boolean> {
  const order = history
    .map((r, i) => ({ r, i }))
    .sort(
      (x, y) =>
        x.r.google_created_at.localeCompare(y.r.google_created_at) || x.i - y.i,
    );
  const out = new Map<string, boolean>();
  const payableNamed: PayabilityInput[] = [];
  for (const { r } of order) {
    if (isAnonymous(r.author_name)) {
      out.set(r.id, true);
      continue;
    }
    const clash = payableNamed.some(
      (p) =>
        p.location_id !== r.location_id &&
        sameGoogleAuthor(p.author_name, r.author_name),
    );
    out.set(r.id, !clash);
    if (!clash) payableNamed.push(r);
  }
  return out;
}

/**
 * Carga el historial `counted` de UN comercial hasta `beforeIso` (exclusive) y
 * devuelve la pagabilidad de cada reseña. UNA consulta paginada por comercial
 * (no por reseña): 1.000 filas por página, solo cuatro columnas.
 */
export async function loadPayability(
  client: AnySupabase,
  salesId: string,
  beforeIso: string,
): Promise<Map<string, boolean>> {
  const PAGE = 1000;
  const rows: PayabilityInput[] = [];
  for (let from = 0; ; from += PAGE) {
    const { data, error } = await client
      .from("reviews")
      .select("id, author_name, google_created_at, location_id")
      .eq("sales_id", salesId)
      .eq("match_state", "counted")
      .eq("is_duplicate", false)
      .is("removed_at", null)
      .lt("google_created_at", beforeIso)
      .order("google_created_at", { ascending: true })
      .order("id", { ascending: true })
      .range(from, from + PAGE - 1)
      .returns<PayabilityInput[]>();
    if (error || !data) break;
    rows.push(...data);
    if (data.length < PAGE) break;
  }
  return computePayability(rows);
}

/** Nº de reseñas pagables de la lista (las ausentes del mapa cuentan como pagables). */
export function countPayable(
  rows: ReadonlyArray<{ id: string }>,
  payability: ReadonlyMap<string, boolean>,
): number {
  return rows.filter((r) => payability.get(r.id) !== false).length;
}

/**
 * Nota para la UI cuando hay reseñas `counted` no pagables. null si no hay
 * ninguna (no se pinta nada).
 */
export function samePersonNote(counted: number, payable: number): string | null {
  const n = counted - payable;
  if (n <= 0) return null;
  return n === 1
    ? "1 reseña no pagable: misma persona"
    : `${n} reseñas no pagables: misma persona`;
}
