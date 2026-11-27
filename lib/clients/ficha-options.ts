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
export type FichaOption = { id: string; name: string; brand: Brand };

/** Ficha con las cifras de nuestra BD, para el panel "Mis centros". */
export type FichaWithStats = FichaOption & {
  reviewCount: number;
  averageRating: number | null;
};

/**
 * Texto (sin acentos, minúsculas) que identifica la ficha por defecto en el
 * selector. Configurable SIN migración con la variable de entorno
 * `CROSS_LOCATION_DEFAULT_FICHA` (p.ej. "oropesa"); si no está, Castellón.
 * Si ninguna ficha lo contiene, el selector queda sin preseleccionar.
 */
export const DEFAULT_FICHA_HINT = "castellon";

function fold(s: string): string {
  return s
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .trim();
}

export function defaultFichaHint(): string {
  const fromEnv = process.env.CROSS_LOCATION_DEFAULT_FICHA;
  return fromEnv && fromEnv.trim() !== "" ? fromEnv : DEFAULT_FICHA_HINT;
}

/** Id de la ficha por defecto entre las opciones, o null si ninguna casa. Pura. */
export function pickDefaultFichaId(
  options: ReadonlyArray<{ id: string; name: string }>,
  hint: string = defaultFichaHint(),
): string | null {
  const h = fold(hint);
  if (h === "") return null;
  return options.find((o) => fold(o.name).includes(h))?.id ?? null;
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
  return data ?? [];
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
