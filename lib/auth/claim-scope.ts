/**
 * Alcance de "Reclamar" huérfanas para el rol `sales` (espejo en código de las
 * policies `reviews_unmatched_location_select` / `reviews_sales_claim_update`,
 * mig 032 + 034).
 *
 *   sales normal           → solo huérfanas de SU ficha.
 *   sales cross_location   → su ficha (no tiene), las `escrituracion_target`
 *                            (mig 032) y cualquier ficha donde tenga al menos
 *                            un cliente propio (mig 034).
 *
 * Función pura: el caller resuelve los dos flags con consultas.
 */
export type ClaimActor = {
  crossLocation: boolean;
  locationId: string | null;
};

export type ClaimScopeFlags = {
  /** La ficha de la reseña está marcada `escrituracion_target`. */
  isEscrituracionTarget: boolean;
  /** El actor tiene al menos un cliente con `location_id` = ficha de la reseña. */
  hasOwnClientThere: boolean;
};

export function canSalesClaimInLocation(
  actor: ClaimActor,
  reviewLocationId: string,
  flags: ClaimScopeFlags,
): boolean {
  if (actor.locationId && reviewLocationId === actor.locationId) return true;
  if (!actor.crossLocation) return false;
  return flags.isEscrituracionTarget || flags.hasOwnClientThere;
}
