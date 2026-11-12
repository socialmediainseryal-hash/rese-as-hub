"use server";

/**
 * Notas internas de soporte (mig 033). Solo admin y reviews_manager.
 *
 * INVARIANTE: estas acciones NO notifican a nadie. Deliberadamente no importan
 * `@/lib/email/notify-support`, no actualizan `support_conversations.last_message_at`
 * y no escriben en `support_read_receipts`: así una nota nunca cuenta como
 * "no leído" (support_unread_count) ni llega por correo al comercial. Lo vigila
 * lib/__tests__/support-notes-rls.test.ts.
 *
 * Todo el acceso va con el cliente de cookies: la RLS de la mig 033 es la que
 * decide quién puede leer, crear, editar y borrar. El service-client solo se
 * usa en recordAudit (audit_log no admite INSERT desde contexto de usuario).
 */

import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";
import { recordAudit } from "@/lib/audit";
import {
  checkReplyTarget,
  createNoteSchema,
  deleteNoteSchema,
  NOTE_DELETED_BODY,
  updateNoteSchema,
  type NoteParent,
} from "@/lib/support-notes";
import type { Role } from "@/lib/supabase/types";

type Result = { ok: true } | { ok: false; error: string };

async function getResponder(): Promise<{ id: string; role: Role } | null> {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return null;
  const { data } = await supabase
    .from("profiles")
    .select("role")
    .eq("id", user.id)
    .maybeSingle<{ role: Role }>();
  if (!data || (data.role !== "admin" && data.role !== "reviews_manager")) return null;
  return { id: user.id, role: data.role };
}

export async function createInternalNote(input: {
  conversationId: string;
  parentId?: string | null;
  body: string;
}): Promise<Result> {
  const parsed = createNoteSchema.safeParse(input);
  if (!parsed.success) {
    return { ok: false, error: parsed.error.issues[0]?.message ?? "Datos inválidos." };
  }
  const me = await getResponder();
  if (!me) return { ok: false, error: "No autorizado." };

  const supabase = await createClient();
  const { conversationId, parentId, body } = parsed.data;

  // Un solo nivel: error claro antes de llegar al trigger de la BD.
  if (parentId) {
    const { data: parent } = await supabase
      .from("support_internal_notes")
      .select("conversation_id, parent_id, deleted_at")
      .eq("id", parentId)
      .maybeSingle<NoteParent>();
    const problem = checkReplyTarget(parent, conversationId);
    if (problem) return { ok: false, error: problem };
  }

  const { data: created, error } = await supabase
    .from("support_internal_notes")
    .insert({
      conversation_id: conversationId,
      author_id: me.id,
      parent_id: parentId ?? null,
      body,
    } as never)
    .select("id")
    .single<{ id: string }>();

  if (error || !created) {
    console.error("[support-notes] create failed:", error);
    return { ok: false, error: "No se pudo guardar la nota." };
  }

  // Sin el texto de la nota en la traza: basta con quién, dónde y cuánto.
  await recordAudit({
    entityType: "conversation",
    entityId: conversationId,
    action: "internal_note_created",
    actorId: me.id,
    payload: {
      note_id: created.id,
      parent_id: parentId ?? null,
      actor_role: me.role,
      length: body.length,
    },
  });

  revalidatePath(`/soporte/${conversationId}`);
  return { ok: true };
}

export async function updateInternalNote(input: {
  noteId: string;
  body: string;
}): Promise<Result> {
  const parsed = updateNoteSchema.safeParse(input);
  if (!parsed.success) {
    return { ok: false, error: parsed.error.issues[0]?.message ?? "Datos inválidos." };
  }
  const me = await getResponder();
  if (!me) return { ok: false, error: "No autorizado." };

  const supabase = await createClient();
  // RLS: solo el autor. Si no es suyo, no actualiza ninguna fila.
  const { data, error } = await supabase
    .from("support_internal_notes")
    .update({ body: parsed.data.body } as never)
    .eq("id", parsed.data.noteId)
    .eq("author_id", me.id)
    .is("deleted_at", null) // una nota borrada (lápida) no se edita
    .select("conversation_id")
    .maybeSingle<{ conversation_id: string }>();

  if (error) {
    console.error("[support-notes] update failed:", error);
    return { ok: false, error: "No se pudo editar la nota." };
  }
  if (!data) return { ok: false, error: "Solo puedes editar tus propias notas." };

  revalidatePath(`/soporte/${data.conversation_id}`);
  return { ok: true };
}

export async function deleteInternalNote(input: { noteId: string }): Promise<Result> {
  const parsed = deleteNoteSchema.safeParse(input);
  if (!parsed.success) return { ok: false, error: "Datos inválidos." };
  const me = await getResponder();
  if (!me) return { ok: false, error: "No autorizado." };

  const supabase = await createClient();

  // La nota (RLS: solo la ve un respondedor) y cuántas respuestas tiene.
  const { data: note } = await supabase
    .from("support_internal_notes")
    .select("conversation_id, parent_id, author_id, deleted_at")
    .eq("id", parsed.data.noteId)
    .maybeSingle<{
      conversation_id: string;
      parent_id: string | null;
      author_id: string | null;
      deleted_at: string | null;
    }>();
  if (!note) return { ok: false, error: "La nota no existe." };
  if (note.author_id !== me.id) {
    return { ok: false, error: "Solo puedes borrar tus propias notas." };
  }
  if (note.deleted_at) return { ok: false, error: "Esta nota ya está borrada." };

  const { count: replyCount } = await supabase
    .from("support_internal_notes")
    .select("id", { count: "exact", head: true })
    .eq("parent_id", parsed.data.noteId);
  const replies = replyCount ?? 0;

  // Con respuestas: NO se borran. La raíz se convierte en lápida (texto fijo y
  // deleted_at) y las respuestas se quedan. Sin respuestas: borrado real.
  // (La BD lo refuerza: el FK parent_id impide borrar una raíz con respuestas.)
  const soft = replies > 0;
  const mutation = soft
    ? supabase
        .from("support_internal_notes")
        .update({ body: NOTE_DELETED_BODY, deleted_at: new Date().toISOString() } as never)
        .eq("id", parsed.data.noteId)
        .eq("author_id", me.id)
        .is("deleted_at", null)
        .select("id")
    : supabase
        .from("support_internal_notes")
        .delete()
        .eq("id", parsed.data.noteId)
        .eq("author_id", me.id)
        .select("id");
  const { data: touched, error } = await mutation;

  if (error) {
    console.error("[support-notes] delete failed:", error);
    return { ok: false, error: "No se pudo borrar la nota." };
  }
  if (!touched || touched.length === 0) {
    return { ok: false, error: "Solo puedes borrar tus propias notas." };
  }

  const data = note;
  await recordAudit({
    entityType: "conversation",
    entityId: data.conversation_id,
    action: "internal_note_deleted",
    actorId: me.id,
    payload: {
      note_id: parsed.data.noteId,
      parent_id: data.parent_id,
      actor_role: me.role,
      // "soft": lápida, las respuestas se conservan. "hard": borrado real.
      mode: soft ? "soft" : "hard",
      replies_kept: replies,
    },
  });

  revalidatePath(`/soporte/${data.conversation_id}`);
  return { ok: true };
}
