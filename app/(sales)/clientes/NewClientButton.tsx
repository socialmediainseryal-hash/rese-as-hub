"use client";

import { useEffect, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { GhostBtn } from "@/components/ui/GhostBtn";
import { FormField as Field, formInputStyle as inputStyle } from "@/components/ui/FormField";
import {
  checkPriorReviewInFicha,
  createClientRecord,
  findOrphanReviewsForClient,
  type ClientRow,
} from "./actions";
import { ClientLinkDialog } from "./ClientLinkDialog";
import { OrphanReviewsModal } from "@/components/clients/OrphanReviewsModal";
import type { OrphanReviewCandidate } from "@/lib/clients/orphan-reviews";
import type { SavedTemplates } from "@/lib/messaging";
import type { Brand } from "@/lib/supabase/types";

/** Ficha de Google que un comercial multi-oficina puede elegir (mig 031). */
export type { FichaOption } from "@/lib/clients/ficha-options";
import type { FichaOption } from "@/lib/clients/ficha-options";

type PriorMatch = { date: string; salesName: string | null };

function formatPriorDate(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "—";
  return d.toLocaleDateString("es-ES", { day: "2-digit", month: "2-digit", year: "numeric" });
}

type NewClientButtonProps = {
  appBase: string;
  salesName: string;
  salesSlug: string;
  brand: Brand;
  templates?: SavedTemplates;
  /** Comercial multi-oficina ("escrituradora"): pide elegir la ficha destino. */
  crossLocation?: boolean;
  /** Fichas seleccionables (solo cuando crossLocation). */
  fichaOptions?: FichaOption[];
  /** Ficha preseleccionada en el selector (multi-oficina): la de "Mis centros"
   *  o, si no, la ficha por defecto configurada. */
  defaultLocationId?: string | null;
  /** Ficha del propio productor (no multi-oficina): sirve para el aviso "ya
   *  opinó en esta ficha". Los multi-oficina usan la que eligen. */
  ownLocationId?: string | null;
  /** Texto del botón. Por defecto "+ Nuevo cliente". */
  label?: string;
  /** Botón secundario (para listas): sin el estilo primario. */
  secondary?: boolean;
};

export function NewClientButton({
  appBase,
  salesName,
  salesSlug,
  brand,
  templates,
  crossLocation = false,
  fichaOptions = [],
  defaultLocationId = null,
  ownLocationId = null,
  label = "+ Nuevo cliente",
  secondary = false,
}: NewClientButtonProps) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [created, setCreated] = useState<ClientRow | null>(null);
  const [pickedLocationId, setPickedLocationId] = useState<string | null>(null);
  const [orphanCandidates, setOrphanCandidates] = useState<OrphanReviewCandidate[]>([]);
  const [autoLinkedCount, setAutoLinkedCount] = useState(0);
  const [showOrphans, setShowOrphans] = useState(false);
  const [isPending, startTransition] = useTransition();
  // Aviso "ya opinó en esta ficha" (no bloqueante).
  const [typedName, setTypedName] = useState("");
  const [selectedLocationId, setSelectedLocationId] = useState<string>(defaultLocationId ?? "");
  const [priorMatches, setPriorMatches] = useState<PriorMatch[]>([]);

  // Ficha sobre la que se avisa: la elegida (multi-oficina) o la propia.
  const warnLocationId = crossLocation ? selectedLocationId : ownLocationId ?? "";

  useEffect(() => {
    if (!open || !warnLocationId || typedName.trim().length < 2) {
      setPriorMatches([]);
      return;
    }
    let cancelled = false;
    const t = setTimeout(() => {
      checkPriorReviewInFicha({ locationId: warnLocationId, fullName: typedName }).then((r) => {
        if (!cancelled) setPriorMatches(r.ok ? r.matches : []);
      });
    }, 400);
    return () => {
      cancelled = true;
      clearTimeout(t);
    };
  }, [open, warnLocationId, typedName]);

  function close() {
    // Si se llegó a crear un cliente, refrescamos la lista AHORA (al cerrar),
    // no durante la creación: createClientRecord ya no revalida para no
    // desmontar este botón + el diálogo mientras está abierto (ver actions.ts).
    const createdClient = created !== null;
    setOpen(false);
    setError(null);
    setCreated(null);
    setPickedLocationId(null);
    setTypedName("");
    setSelectedLocationId(defaultLocationId ?? "");
    setPriorMatches([]);
    setOrphanCandidates([]);
    setAutoLinkedCount(0);
    setShowOrphans(false);
    if (createdClient) router.refresh();
  }

  function handleSubmit(formData: FormData) {
    setError(null);
    const locationId = crossLocation ? String(formData.get("locationId") ?? "") : "";
    startTransition(async () => {
      const input = {
        fullName: String(formData.get("fullName") ?? ""),
        email: String(formData.get("email") ?? ""),
        phone: String(formData.get("phone") ?? ""),
        ...(crossLocation ? { locationId: locationId || null } : {}),
      };
      const result = await createClientRecord(input);
      if (!result.ok) {
        setError(result.error);
        return;
      }
      setCreated(result.client);
      if (crossLocation) setPickedLocationId(locationId || null);

      // Buscar reseñas huérfanas del comercial que se parezcan al cliente
      // recién creado. Las casi-exactas (≥90) se vinculan solas dentro de
      // findOrphanReviewsForClient; solo abrimos el modal si quedan dudosas
      // (50-89) que el humano deba revisar. Si todo fue auto-vínculo (o no
      // hubo nada), pasamos directo al ClientLinkDialog (compartir enlace) —
      // sin fricción. Las auto-vinculadas se ven al refrescar al cerrar.
      const orphans = await findOrphanReviewsForClient(result.client.id);
      if (orphans.ok && orphans.candidates.length > 0) {
        setOrphanCandidates(orphans.candidates);
        setAutoLinkedCount(orphans.autoLinked);
        setShowOrphans(true);
      }
    });
  }

  return (
    <>
      <GhostBtn primary={!secondary} onClick={() => setOpen(true)}>
        {label}
      </GhostBtn>

      {open && !created && (
        <div
          style={modalBackdrop}
          onClick={(e) => {
            if (e.target === e.currentTarget) close();
          }}
        >
          <div style={modalCard}>
            <div style={modalHeader}>
              <div style={{ fontSize: 12.5, color: "var(--ink-3)", fontWeight: 500 }}>
                Nuevo cliente
              </div>
              <div
                style={{
                  fontFamily: "var(--font-display)",
                  fontSize: 20,
                  fontWeight: 600,
                  letterSpacing: "-0.025em",
                  marginTop: 2,
                }}
              >
                Genera un enlace personalizado
              </div>
            </div>

            <form action={handleSubmit}>
              <div
                style={{
                  padding: "18px 22px",
                  display: "flex",
                  flexDirection: "column",
                  gap: 14,
                }}
              >
                <Field label="Nombre completo" hint="Aparecerá en el enlace, p.ej. /maria-gonzalez">
                  <input
                    name="fullName"
                    required
                    minLength={2}
                    maxLength={120}
                    autoFocus
                    value={typedName}
                    onChange={(e) => setTypedName(e.target.value)}
                    style={inputStyle}
                  />
                </Field>
                {crossLocation && (
                  <Field
                    label="Oficina"
                    hint="A qué ficha de Google irá la reseña del cliente (según la promoción que ha comprado)."
                  >
                    <select
                      name="locationId"
                      required
                      value={selectedLocationId}
                      onChange={(e) => setSelectedLocationId(e.target.value)}
                      style={inputStyle}
                    >
                      <option value="" disabled>
                        Elige la oficina…
                      </option>
                      {/* Mismo orden que "Mis centros": principal, preferentes y,
                          aparte, el resto. Las fichas llegan ya ordenadas con su
                          `tier` (lib/clients/ficha-options.ts). */}
                      {fichaOptions.some((f) => f.tier === "principal" || f.tier === "preferred") && (
                        <optgroup label="Centros principales">
                          {fichaOptions
                            .filter((f) => f.tier === "principal" || f.tier === "preferred")
                            .map((f) => (
                              <option key={f.id} value={f.id}>
                                {f.tier === "principal" ? `${f.name} (principal)` : f.name}
                              </option>
                            ))}
                        </optgroup>
                      )}
                      {fichaOptions.some((f) => f.tier === "other") && (
                        <optgroup label="Otros centros">
                          {fichaOptions
                            .filter((f) => f.tier === "other")
                            .map((f) => (
                              <option key={f.id} value={f.id}>
                                {f.name}
                              </option>
                            ))}
                        </optgroup>
                      )}
                      {/* Fichas sin `tier` (no ordenadas): lista plana. */}
                      {fichaOptions
                        .filter((f) => !f.tier)
                        .map((f) => (
                          <option key={f.id} value={f.id}>
                            {f.name}
                          </option>
                        ))}
                    </select>
                  </Field>
                )}
                {priorMatches.length > 0 && (
                  <div
                    role="status"
                    style={{
                      padding: "8px 10px",
                      background: "var(--warn-bg)",
                      color: "var(--warn)",
                      borderRadius: 8,
                      fontSize: 12.5,
                      lineHeight: 1.5,
                    }}
                  >
                    Puede que esta persona ya haya opinado en esta ficha y Google no le deje
                    escribir otra:{" "}
                    {priorMatches
                      .map(
                        (m) =>
                          `reseña del ${formatPriorDate(m.date)}${
                            m.salesName ? ` (${m.salesName})` : " (sin comercial)"
                          }`,
                      )
                      .join("; ")}
                    . Puedes crear el enlace igualmente.
                  </div>
                )}
                <Field
                  label="Teléfono (opcional)"
                  hint="Para WhatsApp y SMS. Escribe el prefijo del país (ej. +34 España, +40 Rumanía)."
                >
                  <input
                    name="phone"
                    type="tel"
                    maxLength={40}
                    placeholder="+34 666 123 456"
                    style={inputStyle}
                  />
                </Field>
                <Field label="Email (opcional)">
                  <input
                    name="email"
                    type="email"
                    maxLength={120}
                    autoComplete="off"
                    style={{ ...inputStyle, fontFamily: "var(--font-mono)" }}
                  />
                </Field>
                {error && (
                  <div
                    role="alert"
                    style={{
                      padding: "8px 10px",
                      background: "var(--warn-bg)",
                      color: "var(--warn)",
                      borderRadius: 8,
                      fontSize: 12.5,
                    }}
                  >
                    {error}
                  </div>
                )}
              </div>
              <div
                style={{
                  padding: "14px 22px",
                  borderTop: "1px solid var(--line)",
                  display: "flex",
                  justifyContent: "flex-end",
                  gap: 8,
                }}
              >
                <GhostBtn type="button" onClick={close} disabled={isPending}>
                  Cancelar
                </GhostBtn>
                <GhostBtn primary type="submit" disabled={isPending}>
                  {isPending ? "Creando…" : "Crear y ver enlace"}
                </GhostBtn>
              </div>
            </form>
          </div>
        </div>
      )}

      {created && showOrphans && (
        <OrphanReviewsModal
          open={true}
          onClose={() => setShowOrphans(false)}
          clientId={created.id}
          clientName={created.full_name}
          candidates={orphanCandidates}
          autoLinkedCount={autoLinkedCount}
        />
      )}

      {created && !showOrphans && (
        <ClientLinkDialog
          open={true}
          onClose={close}
          appBase={appBase}
          salesName={salesName}
          salesSlug={salesSlug}
          clientName={created.full_name}
          clientSlug={created.slug}
          clientEmail={created.email}
          clientPhone={created.phone}
          // Para multi-oficina, la marca del mensaje es la de la ficha elegida
          // (cada cliente puede ser de una marca distinta), no la del perfil.
          brand={
            crossLocation && pickedLocationId
              ? fichaOptions.find((f) => f.id === pickedLocationId)?.brand ?? brand
              : brand
          }
          templates={templates}
        />
      )}
    </>
  );
}

const modalBackdrop: React.CSSProperties = {
  position: "fixed",
  inset: 0,
  zIndex: 50,
  background: "rgba(20,20,22,0.32)",
  backdropFilter: "blur(2px)",
  display: "flex",
  alignItems: "center",
  justifyContent: "center",
  padding: 24,
};

const modalCard: React.CSSProperties = {
  width: 520,
  maxWidth: "100%",
  background: "var(--surface)",
  border: "1px solid var(--line)",
  borderRadius: 18,
  boxShadow: "0 24px 60px rgba(0,0,0,0.18), 0 8px 20px rgba(0,0,0,0.08)",
  overflow: "hidden",
};

const modalHeader: React.CSSProperties = {
  padding: "20px 22px 14px",
  borderBottom: "1px solid var(--line)",
};

// inputStyle (formInputStyle) y Field (FormField) viven en components/ui/FormField.tsx
