import { redirect } from "next/navigation";
import Link from "next/link";
import { Plus } from "lucide-react";
import { Topbar } from "@/components/layout/Topbar";
import { GhostBtn } from "@/components/ui/GhostBtn";
import { ConversationRow } from "@/components/soporte/ConversationRow";
import { SupportHoursNotice } from "@/components/soporte/SupportHoursNotice";
import { NotesFilterBar } from "@/components/soporte/NotesFilterBar";
import {
  madridDayStartIso,
  madridNextDayStartIso,
  notesFilterActive,
  parseNotesFilter,
} from "@/lib/support-notes";
import { createClient } from "@/lib/supabase/server";
import { isSupabaseConfigured } from "@/lib/supabase/config";
import type { Role, SupportCategory, SupportStatus } from "@/lib/supabase/types";

export const dynamic = "force-dynamic";

type SoporteSearchParams = { notas?: string; autor?: string; desde?: string; hasta?: string };

export default async function SoportePage({
  searchParams,
}: {
  searchParams: Promise<SoporteSearchParams>;
}) {
  const sp = await searchParams;
  if (!isSupabaseConfigured()) {
    return <div style={{ padding: 32 }}>Supabase no configurado.</div>;
  }

  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) redirect("/login");

  const { data: profile } = await supabase
    .from("profiles")
    .select("role")
    .eq("id", user.id)
    .maybeSingle<{ role: Role }>();

  const role = profile?.role ?? null;
  const isResponder = role === "admin" || role === "reviews_manager";

  type ConvRow = {
    id: string;
    subject: string;
    category: string;
    status: string;
    opener_id: string;
    last_message_at: string;
    created_at: string;
    closed_at: string | null;
  };

  // Notas internas (mig 033). Solo admin y gestor: para el resto ni se
  // consulta la tabla ni se aplican los filtros de la URL.
  const filter = isResponder
    ? parseNotesFilter(sp)
    : { withNotes: false, authorId: null, from: null, to: null };
  const filterActive = notesFilterActive(filter);

  let restrictIds: string[] | null = null;
  if (isResponder && filterActive) {
    let q = supabase
      .from("support_internal_notes")
      .select("conversation_id")
      .limit(2000);
    if (filter.authorId) q = q.eq("author_id", filter.authorId);
    if (filter.from) q = q.gte("created_at", madridDayStartIso(filter.from));
    // "Hasta" incluye el día completo: tope exclusivo al día siguiente.
    if (filter.to) q = q.lt("created_at", madridNextDayStartIso(filter.to));
    const { data: hits } = await q.returns<{ conversation_id: string }[]>();
    restrictIds = [...new Set((hits ?? []).map((h) => h.conversation_id))];
  }

  // Fetch conversations — RLS scopes by role automatically
  let conversations: ConvRow[] | null = [];
  if (restrictIds === null || restrictIds.length > 0) {
    let convQuery = supabase
      .from("support_conversations")
      .select(
        "id, subject, category, status, opener_id, last_message_at, created_at, closed_at",
      )
      .order("last_message_at", { ascending: false })
      .limit(200);
    if (restrictIds !== null) convQuery = convQuery.in("id", restrictIds);
    const { data } = await convQuery.returns<ConvRow[]>();
    conversations = data;
  }

  // Nº de notas por consulta y autores disponibles para el filtro.
  const noteCountMap = new Map<string, number>();
  let noteAuthors: { id: string; name: string }[] = [];
  if (isResponder) {
    const shownIds = (conversations ?? []).map((c) => c.id);
    if (shownIds.length > 0) {
      const { data: counts } = await supabase
        .from("support_internal_notes")
        .select("conversation_id")
        .in("conversation_id", shownIds)
        .limit(5000)
        .returns<{ conversation_id: string }[]>();
      for (const n of counts ?? []) {
        noteCountMap.set(n.conversation_id, (noteCountMap.get(n.conversation_id) ?? 0) + 1);
      }
    }
    const { data: authorRows } = await supabase
      .from("support_internal_notes")
      .select("author_id")
      .limit(5000)
      .returns<{ author_id: string | null }[]>();
    // Autores eliminados (null) no se pueden filtrar: fuera del desplegable.
    const authorIds = [
      ...new Set((authorRows ?? []).flatMap((r) => (r.author_id ? [r.author_id] : []))),
    ];
    if (authorIds.length > 0) {
      const { data: profs } = await supabase
        .from("profiles")
        .select("id, full_name")
        .in("id", authorIds)
        .returns<{ id: string; full_name: string }[]>();
      noteAuthors = (profs ?? [])
        .map((p) => ({ id: p.id, name: p.full_name }))
        .sort((a, b) => a.name.localeCompare(b.name, "es"));
    }
  }

  // Fetch opener profiles for display
  const openerIds = [...new Set((conversations ?? []).map((c) => c.opener_id))];
  let openerMap = new Map<string, { full_name: string; avatar_url: string | null }>();
  if (openerIds.length > 0) {
    const { data: openers } = await supabase
      .from("profiles")
      .select("id, full_name, avatar_url")
      .in("id", openerIds)
      .returns<{ id: string; full_name: string; avatar_url: string | null }[]>();
    if (openers) {
      openerMap = new Map(openers.map((o) => [o.id, { full_name: o.full_name, avatar_url: o.avatar_url }]));
    }
  }

  // Fetch last message preview per conversation
  const convIds = (conversations ?? []).map((c) => c.id);
  let lastMessageMap = new Map<string, string>();
  if (convIds.length > 0) {
    // Get the latest message per conversation
    const { data: messages } = await supabase
      .from("support_messages")
      .select("conversation_id, body")
      .in("conversation_id", convIds)
      .order("created_at", { ascending: false })
      .limit(200)
      .returns<{ conversation_id: string; body: string }[]>();
    if (messages) {
      for (const msg of messages) {
        if (!lastMessageMap.has(msg.conversation_id)) {
          lastMessageMap.set(msg.conversation_id, msg.body.slice(0, 120));
        }
      }
    }
  }

  // Fetch read receipts for unread detection
  const { data: receipts } = await supabase
    .from("support_read_receipts")
    .select("conversation_id, last_read_at")
    .eq("user_id", user.id)
    .returns<{ conversation_id: string; last_read_at: string }[]>();
  const readMap = new Map(
    (receipts ?? []).map((r) => [r.conversation_id, r.last_read_at]),
  );

  const rows = (conversations ?? []).map((c) => {
    const opener = openerMap.get(c.opener_id);
    const lastReadAt = readMap.get(c.id);
    const isUnread = !lastReadAt || new Date(c.last_message_at) > new Date(lastReadAt);
    return {
      id: c.id,
      subject: c.subject,
      category: c.category as SupportCategory,
      status: c.status as SupportStatus,
      openerName: opener?.full_name ?? "Usuario",
      openerAvatarUrl: opener?.avatar_url ?? null,
      lastMessagePreview: lastMessageMap.get(c.id) ?? null,
      lastMessageAt: c.last_message_at,
      isUnread,
      internalNoteCount: isResponder ? (noteCountMap.get(c.id) ?? 0) : undefined,
    };
  });

  const openCount = rows.filter((r) => r.status === "open").length;
  const closedCount = rows.filter((r) => r.status === "closed").length;

  return (
    <>
      <Topbar
        title="Soporte"
        subtitle={isResponder ? `${openCount} abiertas · ${closedCount} cerradas` : undefined}
        range={null}
        compact
        right={
          <Link href="/soporte/nueva" style={{ textDecoration: "none" }}>
            <GhostBtn primary>
              <span style={{ display: "flex", alignItems: "center", gap: 6 }}>
                <Plus size={15} />
                Nueva consulta
              </span>
            </GhostBtn>
          </Link>
        }
      />
      <div style={{ padding: "24px 32px", maxWidth: 800 }} className="m-page-pad">
        <div style={{ marginBottom: 16 }}>
          <SupportHoursNotice />
        </div>
        {isResponder && <NotesFilterBar filter={filter} authors={noteAuthors} />}
        {rows.length === 0 && filterActive ? (
          <div style={{ textAlign: "center", padding: "36px 24px", color: "var(--ink-3)", fontSize: 14 }}>
            Ninguna consulta cumple los filtros de notas.
          </div>
        ) : rows.length === 0 ? (
          <div
            style={{
              textAlign: "center",
              padding: "48px 24px",
              color: "var(--ink-3)",
            }}
          >
            <div style={{ fontSize: 15, fontWeight: 600, marginBottom: 8 }}>
              {isResponder ? "Sin consultas pendientes" : "No has abierto ninguna consulta"}
            </div>
            <div style={{ fontSize: 13 }}>
              {isResponder
                ? "Cuando un comercial o responsable abra una consulta, aparecerá aquí."
                : "Si tienes alguna duda o problema, abre una consulta y te responderemos."}
            </div>
          </div>
        ) : (
          <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
            {rows.map((row) => (
              <ConversationRow key={row.id} {...row} />
            ))}
          </div>
        )}
      </div>
    </>
  );
}
