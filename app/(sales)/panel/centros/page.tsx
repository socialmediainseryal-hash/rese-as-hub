import { redirect } from "next/navigation";
import { Topbar } from "@/components/layout/Topbar";
import { Card } from "@/components/ui/Card";
import { Stars } from "@/components/ui/Stars";
import { createClient } from "@/lib/supabase/server";
import { createServiceClient } from "@/lib/supabase/service";
import { isSupabaseConfigured } from "@/lib/supabase/config";
import { NewClientButton } from "../../clientes/NewClientButton";
import {
  loadConnectedFichas,
  loadFichaStats,
  type FichaWithStats,
} from "@/lib/clients/ficha-options";
import { DEFAULT_BRAND, getBrandBreadcrumb } from "@/lib/branding";
import type { SavedTemplates } from "@/lib/messaging";

export const dynamic = "force-dynamic";

type Profile = {
  full_name: string;
  slug: string;
  cross_location: boolean;
  message_templates: SavedTemplates;
};

/**
 * "Mis centros": solo para el productor multi-oficina (escrituradora, mig 031).
 * Lista TODAS las fichas conectadas con sus cifras (de nuestra BD) y un botón
 * "Crear enlace" que abre el alta de cliente con esa ficha preseleccionada.
 */
export default async function CentrosPage() {
  if (!isSupabaseConfigured()) redirect("/panel");

  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) redirect("/login");

  const { data: profile } = await supabase
    .from("profiles")
    .select("full_name, slug, cross_location, message_templates")
    .eq("id", user.id)
    .maybeSingle<Profile>();
  if (!profile || !profile.cross_location) redirect("/panel");

  const fichas = await loadConnectedFichas(supabase);
  // Cifras de toda la ficha (no solo las del productor): service-role, porque la
  // RLS de un `sales` solo le deja ver sus reseñas. Solo agregados, nada de texto.
  const stats: FichaWithStats[] = await loadFichaStats(createServiceClient(), fichas);

  const appBase = process.env.NEXT_PUBLIC_APP_URL ?? "https://reseñahub.es";

  return (
    <>
      <Topbar
        title="Mis centros"
        subtitle="Elige la ficha y crea el enlace del cliente"
        breadcrumb={getBrandBreadcrumb(DEFAULT_BRAND)}
        breadcrumbHref="/panel"
        range={null}
        compact
      />
      <div className="m-page-pad" style={{ flex: 1, padding: "24px 32px 32px", overflow: "auto" }}>
        <Card padding={0}>
          {stats.length === 0 ? (
            <div style={{ padding: 28, fontSize: 13.5, color: "var(--ink-3)" }}>
              No hay ninguna ficha conectada ahora mismo.
            </div>
          ) : (
            stats.map((f, i) => (
              <div
                key={f.id}
                className="m-review-row"
                style={{
                  padding: "16px 22px",
                  borderTop: i === 0 ? "none" : "1px solid var(--line)",
                  display: "grid",
                  gridTemplateColumns: "1fr auto auto",
                  gap: 18,
                  alignItems: "center",
                }}
              >
                <div style={{ minWidth: 0 }}>
                  <div style={{ fontWeight: 600, letterSpacing: "-0.005em" }}>{f.name}</div>
                  <div style={{ marginTop: 2, fontSize: 12, color: "var(--ink-4)" }}>
                    Marca: {f.brand === "marina_dor_construcciones" ? "Marina d'Or Construcciones" : "Inseryal"}
                  </div>
                </div>
                <div style={{ textAlign: "right", fontSize: 13, color: "var(--ink-3)" }}>
                  <div>
                    <strong style={{ color: "var(--ink)" }}>{f.reviewCount}</strong>{" "}
                    {f.reviewCount === 1 ? "reseña" : "reseñas"}
                  </div>
                  <div style={{ marginTop: 3, display: "inline-flex", alignItems: "center", gap: 6 }}>
                    {f.averageRating === null ? (
                      "—"
                    ) : (
                      <>
                        <Stars value={Math.round(f.averageRating)} />
                        {f.averageRating.toFixed(2).replace(".", ",")}
                      </>
                    )}
                  </div>
                </div>
                <NewClientButton
                  appBase={appBase}
                  salesName={profile.full_name}
                  salesSlug={profile.slug}
                  brand={f.brand}
                  templates={profile.message_templates}
                  crossLocation
                  fichaOptions={stats.map(({ id, name, brand }) => ({ id, name, brand }))}
                  defaultLocationId={f.id}
                  label="Crear enlace"
                  secondary
                />
              </div>
            ))
          )}
        </Card>
      </div>
    </>
  );
}
