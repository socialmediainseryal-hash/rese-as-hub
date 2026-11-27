import type { SupabaseClient } from "@supabase/supabase-js";

// Los clientes de sesión y service-role llevan genéricos distintos (Database);
// estas funciones solo hacen `.from()` y devuelven filas con su propio tipo.
type AnySupabase = SupabaseClient<any, any, any>;
import type { Brand } from "@/lib/supabase/types";

/**
 * Fichas de Google que un productor multi-oficina ("escrituradora", mig 031)
 * puede elegir al dar de alta un cliente.
 *
 * Desde 2026-11: cualquier ficha CONECTADA (`oauth_status = 'connected'`), no
 * solo las marcadas `escrituracion_target`. Una ficha desconectada no trae
 * reseñas, así que un enlace hacia ella no atribuiría nunca nada.
 *
 * `escrituracion_target` sigue vivo, pero solo para "reclamar huérfanas"
 * (mig 032): ese alcance NO se ha tocado.
 */
export type FichaTier = "principal" | "preferred" | "other";

/** `tier` lo pone `orderFichas` (principal, preferentes y otros). */
export type FichaOption = { id: string; name: string; brand: Brand; tier?: FichaTier };

/** Ficha con las cifras de nuestra BD, para el panel "Mis centros". */
export type FichaWithStats = FichaOption & {
  reviewCount: number;
  averageRating: number | null;
};

/**
 * Orden de fichas preferentes (la primera es la PRINCIPAL). Configurable SIN
 * migración con la variable de entorno `CROSS_LOCATION_FICHA_ORDER`, lista
 * separada por comas de textos que deben estar contenidos en el nombre de la
 * ficha (sin acentos ni mayúsculas), p.ej. "oropesa,castellon,valencia". Vacía
 * o ausente: ese valor por defecto. Las preferentes no conectadas se omiten.
 */
export const DEFAULT_FICHA_ORDER = "oropesa,castellon,valencia";

function fold(s: string): string {
  return s
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .trim();
}

/** Lista de textos preferentes, en orden. Nunca vacía. */
export function fichaOrderHints(raw: string | undefined = process.env.CROSS_LOCATION_FICHA_ORDER): string[] {
  const parse = (v: string) =>
    v
      .split(",")
      .map(fold)
      .filter((h) => h !== "");
  const fromEnv = raw ? parse(raw) : [];
  return fromEnv.length > 0 ? fromEnv : parse(DEFAULT_FICHA_ORDER);
}

/**
 * Ordena las fichas conectadas: principal (la primera coincidencia del primer
 * texto preferente), preferentes en el orden de la lista y, después, el resto
 * (`other`) por orden alfabético. Un texto puede casar con varias fichas (se
 * toman todas las aún sin usar, alfabéticas entre sí); una ficha solo se usa
 * una vez. Textos sin ninguna ficha conectada se omiten. Pura.
 */
export function orderFichas<T extends { id: string; name: string }>(
  options: ReadonlyArray<T>,
  hints: ReadonlyArray<string> = fichaOrderHints(),
): Array<T & { tier: FichaTier }> {
  const byName = (a: T, b: T) => a.name.localeCompare(b.name, "es");
  const used = new Set<string>();
  const preferred: T[] = [];
  for (const raw of hints) {
    const h = fold(raw);
    if (h === "") continue;
    const hits = options
      .filter((o) => !used.has(o.id) && fold(o.name).includes(h))
      .sort(byName);
    for (const o of hits) {
      used.add(o.id);
      preferred.push(o);
    }
  }
  const others = options.filter((o) => !used.has(o.id)).sort(byName);
  return [
    ...preferred.map((o, i) => ({ ...o, tier: (i === 0 ? "principal" : "preferred") as FichaTier })),
    ...others.map((o) => ({ ...o, tier: "other" as FichaTier })),
  ];
}

/**
 * Ficha preseleccionada en el alta: la PRINCIPAL. `CROSS_LOCATION_DEFAULT_FICHA`
 * queda como override opcional (texto contenido en el nombre; si no casa con
 * ninguna ficha conectada, se usa la principal). null si no hay fichas.
 */
export function pickDefaultFichaId(
  options: ReadonlyArray<{ id: string; name: string; tier?: FichaTier }>,
  override: string | undefined = process.env.CROSS_LOCATION_DEFAULT_FICHA,
): string | null {
  const h = override ? fold(override) : "";
  if (h !== "") {
    const hit = options.find((o) => fold(o.name).includes(h));
    if (hit) return hit.id;
  }
  return options.find((o) => o.tier === "principal")?.id ?? null;
}

/**
 * Lista las fichas conectadas. Con el cliente de sesión del productor: la RLS
 * `locations_select_others` deja leer `locations` a `sales`.
 */
export async function loadConnectedFichas(
  supabase: AnySupabase,
): Promise<FichaOption[]> {
  const { data } = await supabase
    .from("locations")
    .select("id, name, brand")
    .eq("oauth_status", "connected")
    .order("name")
    .returns<FichaOption[]>();
  return orderFichas(data ?? []);
}

/**
 * Cuenta reseñas (de NUESTRA BD, no eliminadas ni duplicadas) y valoración
 * media por ficha. Se pasa un cliente con permiso para leer todas las reseñas
 * (service-role): la RLS de un `sales` solo le deja ver las suyas.
 */
export async function loadFichaStats(
  admin: AnySupabase,
  fichas: FichaOption[],
): Promise<FichaWithStats[]> {
  if (fichas.length === 0) return [];
  const { data } = await admin
    .from("reviews")
    .select("location_id, rating")
    .in(
      "location_id",
      fichas.map((f) => f.id),
    )
    .is("removed_at", null)
    .eq("is_duplicate", false)
    .limit(20000)
    .returns<{ location_id: string; rating: number }[]>();
  return aggregateFichaStats(fichas, data ?? []);
}

/** Agregado puro (testeable). */
export function aggregateFichaStats(
  fichas: FichaOption[],
  rows: ReadonlyArray<{ location_id: string; rating: number }>,
): FichaWithStats[] {
  const acc = new Map<string, { n: number; sum: number }>();
  for (const r of rows) {
    const a = acc.get(r.location_id) ?? { n: 0, sum: 0 };
    a.n += 1;
    a.sum += r.rating;
    acc.set(r.location_id, a);
  }
  return fichas.map((f) => {
    const a = acc.get(f.id);
    return {
      ...f,
      reviewCount: a?.n ?? 0,
      averageRating: a && a.n > 0 ? a.sum / a.n : null,
    };
  });
}
