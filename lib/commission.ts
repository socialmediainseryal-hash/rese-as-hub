/**
 * Cálculo del importe de comisión con TOPE de reseñas bonificables
 * (mig 026, CLAUDE.md §4.49). Única fuente de verdad — reutilizado por el
 * panel del comercial, la ficha de gestión (ProducerSummary) y el Excel
 * individual. Funciones puras, sin I/O → testeables.
 *
 * Modelo: a un productor (sales / office_director) se le abona comisión por
 * un MÁXIMO de `cap` reseñas verificadas (counted) por periodo de comisión.
 * El comercial puede tener más abonables, pero solo se pagan hasta el tope.
 *
 * `cap`:
 *   • null → sin tope (paga todas las counted; comportamiento legacy).
 *   • int  → tope de reseñas bonificables por periodo.
 * `rate` (€/reseña):
 *   • null → tarifa no configurada → el € es null (la UI muestra "—").
 */

/** Reseñas que efectivamente se pagan: min(counted, cap), o counted si no hay tope. */
export function payableCount(counted: number, cap: number | null): number {
  if (cap === null) return counted;
  return Math.min(counted, Math.max(0, cap));
}

/** Importe de comisión abonable: rate × payableCount. null si no hay tarifa. */
export function commissionEuro(
  counted: number,
  rate: number | null,
  cap: number | null,
): number | null {
  if (rate === null) return null;
  return rate * payableCount(counted, cap);
}

/**
 * Importe MARGINAL que sumarían las `pending` si se verifican, respetando el
 * tope. Si ya se está en el tope con las counted, las pending no añaden nada.
 * null si no hay tarifa.
 */
export function pendingCommissionEuro(
  counted: number,
  pending: number,
  rate: number | null,
  cap: number | null,
): number | null {
  if (rate === null) return null;
  const incremental =
    payableCount(counted + pending, cap) - payableCount(counted, cap);
  return rate * Math.max(0, incremental);
}

/** True si hay reseñas abonables por encima del tope (excedente no pagado). */
export function isCapped(counted: number, cap: number | null): boolean {
  return cap !== null && counted > cap;
}

/** Tope estándar de reseñas bonificables por periodo (default de mig 026). */
export const DEFAULT_COMMISSION_CAP = 5;

/**
 * ¿El tope es sospechoso? Sirve para avisar en los formularios SIN bloquear
 * el guardado. Lo es si es 0 (no se paga nada) o menor que el objetivo
 * mensual (se paga por menos reseñas de las que se exigen).
 *
 * Acepta lo que hay en un <input>: texto o número. Vacío / null = sin tope
 * (se paga todo) → nunca es raro. Un objetivo ilegible solo permite detectar
 * el 0. Devuelve false para entradas que no son enteros ≥ 0 (la validación
 * del schema ya las rechaza al guardar).
 */
export function isSuspiciousCap(
  cap: string | number | null | undefined,
  goal: string | number | null | undefined,
): boolean {
  if (cap === null || cap === undefined) return false;
  const capStr = typeof cap === "number" ? String(cap) : cap.trim();
  if (capStr === "") return false;
  const capN = Number(capStr);
  if (!Number.isInteger(capN) || capN < 0) return false;
  if (capN === 0) return true;
  const goalStr = goal === null || goal === undefined ? "" : String(goal).trim();
  if (goalStr === "") return false;
  const goalN = Number(goalStr);
  return Number.isFinite(goalN) && capN < goalN;
}

/** Texto del aviso de tope raro (formularios invitar/editar). */
export const SUSPICIOUS_CAP_MESSAGE =
  "Atención: con este tope se pagan menos reseñas que el objetivo. ¿Es correcto?";

/**
 * Texto de «hay excedente sobre el tope»: se pagan `cap` de `counted`.
 * Único para la ficha de gestión, /panel y /panel/resenas. Sale junto al
 * anillo del objetivo, así que dice expresamente que el límite es del
 * periodo y no el objetivo.
 */
export function cappedPaymentText(counted: number, cap: number): string {
  return `Se pagan ${cap} de ${counted} (tope de ${cap} por periodo)`;
}
