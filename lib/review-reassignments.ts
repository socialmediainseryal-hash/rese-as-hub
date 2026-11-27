import type { SupabaseClient } from "@supabase/supabase-js";

// Los clientes de service-role llevan genéricos (Database) que aquí no importan.
type AnySupabase = SupabaseClient<any, any, any>;

export type ReassignmentRecord = {
  review_id: string;
  actor_id: string;
  actor_role: string;
  from_sales_id: string | null;
  to_sales_id: string;
  from_client_id: string | null;
  to_client_id: string | null;
  reason: string | null;
};

/**
 * Apunta la reasignación en `review_reassignments` (mig 035). Traza
 * secundaria, igual que `recordAudit`: NUNCA lanza ni propaga el fallo, porque
 * se llama DESPUÉS de que la reasignación ya se haya escrito en `reviews` y
 * bloquearla (o devolver error al usuario) por un fallo del historial dejaría
 * la acción hecha pero comunicada como fallida. El fallo se registra en logs
 * con el id de la reseña y el motivo perdido. Devuelve true si se guardó.
 */
export async function recordReassignment(
  admin: AnySupabase,
  record: ReassignmentRecord,
): Promise<boolean> {
  try {
    const { error } = await admin.from("review_reassignments").insert(record as never);
    if (error) {
      console.error("[verificacion] review_reassignments insert failed:", error, record);
      return false;
    }
    return true;
  } catch (err) {
    console.error("[verificacion] review_reassignments insert threw:", err, record);
    return false;
  }
}
