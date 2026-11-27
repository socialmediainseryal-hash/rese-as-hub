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
  type FichaOption,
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
  // `loadConnectedFichas` ya las devuelve ordenadas con su `tier`.
  const principal = stats.find((f) => f.tier === "principal") ?? null;
  const preferred = stats.filter((f) => f.tier === "preferred");
  const others = stats.filter((f) => f.tier !== "principal" && f.tier !== "preferred");
  const rowProps = {
    appBase,
    salesName: profile.full_name,
    salesSlug: profile.slug,
    templates: profile.message_templates,
    fichaOptions: stats.map(({ id, name, brand, tier }) => ({ id, name, brand, tier })),
  };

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
        <p style={{ margin: "0 0 14px", fontSize: 13.5, color: "var(--ink-3)" }}>
          Usa primero los centros principales. El resto, solo si corresponde.
        </p>

        {stats.length === 0 ? (
          <Card padding={28}>
            <div style={{ fontSize: 13.5, color: "var(--ink-3)" }}>
              No hay ninguna ficha conectada ahora mismo.
            </div>
          </Card>
        ) : (
          <div style={{ display: "grid", gap: 14 }}>
            {principal && <FichaRow f={principal} badge="Principal" featured {...rowProps} />}
            {preferred.length > 0 && (
              <Card padding={0}>
                {preferred.map((f, i) => (
                  <FichaRow key={f.id} f={f} badge="Preferente" first={i === 0} {...rowProps} />
                ))}
              </Card>
            )}
            {others.length > 0 && (
              <details>
                <summary
                  style={{
                    cursor: "pointer",
                    fontSize: 13.5,
                    fontWeight: 600,
                    color: "var(--ink-2)",
                    padding: "6px 2px",
                  }}
                >
                  Otros centros ({others.length})
                </summary>
                <div style={{ marginTop: 8 }}>
                  <Card padding={0}>
                    {others.map((f, i) => (
                      <FichaRow key={f.id} f={f} first={i === 0} {...rowProps} />
                    ))}
                  </Card>
                </div>
              </details>
            )}
          </div>
        )}
      </div>
    </>
  );
}

function FichaRow({
  f,
  badge,
  featured = false,
  first = true,
  appBase,
  salesName,
  salesSlug,
  templates,
  fichaOptions,
}: {
  f: FichaWithStats;
  badge?: "Principal" | "Preferente";
  featured?: boolean;
  first?: boolean;
  appBase: string;
  salesName: string;
  salesSlug: string;
  templates: SavedTemplates;
  fichaOptions: FichaOption[];
}) {
  const row = (
    <div
      className="m-review-row"
      style={{
        padding: featured ? "20px 24px" : "16px 22px",
        borderTop: featured || first ? "none" : "1px solid var(--line)",
        display: "grid",
        gridTemplateColumns: "1fr auto auto",
        gap: 18,
        alignItems: "center",
        ...(featured
          ? {
              border: "2px solid var(--ink)",
              borderRadius: 14,
              background: "var(--surface)",
            }
          : {}),
      }}
    >
      <div style={{ minWidth: 0 }}>
        <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
          <span
            style={{
              fontWeight: 600,
              fontSize: featured ? 17 : undefined,
              letterSpacing: "-0.005em",
            }}
          >
            {f.name}
          </span>
          {badge && (
            <span
              style={{
                fontSize: 11,
                fontWeight: 600,
                padding: "2px 8px",
                borderRadius: 999,
                background: featured ? "var(--ink)" : "var(--line)",
                color: featured ? "var(--surface)" : "var(--ink-2)",
              }}
            >
              {badge}
            </span>
          )}
        </div>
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
        salesName={salesName}
        salesSlug={salesSlug}
        brand={f.brand}
        templates={templates}
        crossLocation
        fichaOptions={fichaOptions}
        defaultLocationId={f.id}
        label="Crear enlace"
        secondary={!featured}
      />
    </div>
  );
  return featured ? <Card padding={0}>{row}</Card> : row;
}
