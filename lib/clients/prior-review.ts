import { sameGoogleAuthor } from "@/lib/matching/attribute-review";
import { transliterateCyrillic } from "@/lib/utils";

/**
 * Aviso "ya opinó en esta ficha" (no bloqueante): Google solo deja una reseña
 * por cuenta y ficha, así que si la persona ya escribió una, el enlace que se
 * le va a mandar no le servirá.
 *
 * Criterio prudente para no avisar por homónimos:
 *   - el nombre del cliente debe tener al menos DOS palabras (con "María" a
 *     secas casaría con cualquier "María …");
 *   - el autor debe tener nombre legible (los anónimos no se comparan: para
 *     `sameGoogleAuthor` "sin nombre" equivale a "misma cuenta" y avisaría de
 *     todo);
 *   - la similitud es la de la misma cuenta de Google (`sameGoogleAuthor`,
 *     ≥ 90, con transliteración cirílico→latino).
 */
export type PriorReviewCandidate = {
  author_name: string;
  google_created_at: string;
  /** Nombre del comercial al que se atribuyó, o null si es huérfana. */
  sales_name: string | null;
};

const ANON = new Set(["", "anonimo", "anónimo", "a google user", "usuario de google"]);

function wordCount(s: string): number {
  return transliterateCyrillic(s).trim().split(/\s+/).filter(Boolean).length;
}

export function findPriorReviews(
  clientName: string,
  candidates: ReadonlyArray<PriorReviewCandidate>,
): PriorReviewCandidate[] {
  if (wordCount(clientName) < 2) return [];
  return candidates
    .filter((c) => !ANON.has(c.author_name.trim().toLowerCase()))
    .filter((c) => sameGoogleAuthor(clientName, c.author_name))
    .sort((a, b) => b.google_created_at.localeCompare(a.google_created_at));
}
