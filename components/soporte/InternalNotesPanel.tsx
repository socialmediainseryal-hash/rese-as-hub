"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { ChevronDown, Lock, StickyNote, User } from "lucide-react";
import { Avatar } from "@/components/ui/Avatar";
import {
  createInternalNote,
  deleteInternalNote,
  updateInternalNote,
} from "@/app/(profile)/soporte/notas-actions";
import {
  NOTE_MAX_LENGTH,
  buildThreads,
  fullDateEs,
  relativeTimeEs,
  type NoteRow,
} from "@/lib/support-notes";

export type NoteView = NoteRow & {
  /** "Usuario eliminado" cuando author_id es null. */
  authorName: string;
  authorAvatarUrl: string | null;
  /** null cuando el autor está eliminado (no se pinta la etiqueta de rol). */
  authorRole: string | null;
};

/** Avatar genérico (silueta) para autores eliminados. */
function GenericAvatar({ size }: { size: number }) {
  return (
    <span
      aria-hidden
      style={{
        width: size,
        height: size,
        borderRadius: 999,
        flexShrink: 0,
        display: "grid",
        placeItems: "center",
        background: "var(--line)",
        color: "var(--ink-4)",
      }}
    >
      <User size={Math.round(size * 0.55)} />
    </span>
  );
}

type Props = {
  conversationId: string;
  currentUserId: string;
  notes: NoteView[];
};

type ActionResult = { ok: true } | { ok: false; error: string };

function roleLabel(role: string): string {
  if (role === "admin") return "Admin";
  if (role === "reviews_manager") return "Gestor";
  return "Equipo";
}

/**
 * Columna "Notas internas" de la vista de una consulta. Solo se monta para
 * admin y gestor (la página no la renderiza para nadie más, y la RLS de la
 * mig 033 impide leer la tabla a sales y office_director aunque lo intentaran).
 * Funciona con la consulta cerrada: no depende de su estado.
 */
export function InternalNotesPanel({ conversationId, currentUserId, notes }: Props) {
  const router = useRouter();
  // Solo aplica en móvil: en escritorio el CSS muestra siempre el cuerpo.
  const [open, setOpen] = useState(false);
  const [isPending, startTransition] = useTransition();
  const [draft, setDraft] = useState("");
  const [replyTo, setReplyTo] = useState<string | null>(null);
  const [replyDraft, setReplyDraft] = useState("");
  const [editing, setEditing] = useState<string | null>(null);
  const [editDraft, setEditDraft] = useState("");
  const [error, setError] = useState<string | null>(null);

  const threads = buildThreads(notes);

  function run(action: () => Promise<ActionResult>, done: () => void) {
    setError(null);
    startTransition(async () => {
      const res = await action();
      if (!res.ok) {
        setError(res.error);
        return;
      }
      done();
      router.refresh();
    });
  }

  function submitRoot() {
    const body = draft.trim();
    if (!body) return;
    run(
      () => createInternalNote({ conversationId, body }),
      () => setDraft(""),
    );
  }

  function submitReply(parentId: string) {
    const body = replyDraft.trim();
    if (!body) return;
    run(
      () => createInternalNote({ conversationId, parentId, body }),
      () => {
        setReplyDraft("");
        setReplyTo(null);
      },
    );
  }

  function submitEdit(noteId: string) {
    const body = editDraft.trim();
    if (!body) return;
    run(
      () => updateInternalNote({ noteId, body }),
      () => setEditing(null),
    );
  }

  function remove(note: NoteView, replyCount: number) {
    // Con respuestas no se borran: la nota queda como "[nota borrada]".
    const message =
      replyCount > 0
        ? `Esta nota tiene ${replyCount} ${replyCount === 1 ? "respuesta" : "respuestas"}. ` +
          `Se borrará su texto y quedará como "[nota borrada]"; ` +
          `${replyCount === 1 ? "la respuesta se conserva" : "las respuestas se conservan"}. ` +
          `No se puede deshacer. ¿Continuar?`
        : "¿Borrar esta nota interna? No se puede deshacer.";
    if (!window.confirm(message)) return;
    run(
      () => deleteInternalNote({ noteId: note.id }),
      () => undefined,
    );
  }

  function renderNote(note: NoteView, opts: { reply: boolean; replyCount: number; tilt: number }) {
    // author_id null = autor eliminado: nunca es "mía".
    const mine = note.author_id !== null && note.author_id === currentUserId;
    const tombstone = note.deleted_at !== null;
    const isEditing = editing === note.id && !tombstone;
    const edited = new Date(note.updated_at).getTime() - new Date(note.created_at).getTime() > 1000;
    return (
      <div
        key={note.id}
        className={`sn-note${opts.reply ? " sn-reply" : ""}`}
        style={{ ["--sn-tilt" as string]: `${opts.tilt}deg` }}
      >
        {note.author_id === null ? (
          <GenericAvatar size={opts.reply ? 24 : 32} />
        ) : (
          <Avatar name={note.authorName} size={opts.reply ? 24 : 32} src={note.authorAvatarUrl} />
        )}
        <div className="sn-bubble" data-deleted={tombstone || undefined}>
          <div className="sn-meta">
            <strong>{note.authorName}</strong>
            {note.authorRole !== null && <span className="sn-role">{roleLabel(note.authorRole)}</span>}
            <span className="sn-time" title={fullDateEs(note.created_at)} suppressHydrationWarning>
              {relativeTimeEs(note.created_at)}
              {edited && !tombstone ? " · editada" : ""}
            </span>
          </div>
          {isEditing ? (
            <>
              <textarea
                className="sn-textarea"
                value={editDraft}
                maxLength={NOTE_MAX_LENGTH}
                onChange={(e) => setEditDraft(e.target.value)}
                disabled={isPending}
                aria-label="Editar nota interna"
              />
              <div className="sn-actions">
                <button
                  type="button"
                  className="sn-btn"
                  disabled={isPending || editDraft.trim().length === 0}
                  onClick={() => submitEdit(note.id)}
                >
                  Guardar
                </button>
                <button type="button" className="sn-btn sn-btn-ghost" onClick={() => setEditing(null)}>
                  Cancelar
                </button>
              </div>
            </>
          ) : (
            <>
              <div className="sn-text">{note.body}</div>
              <div className="sn-actions">
                {!opts.reply && !tombstone && (
                  <button
                    type="button"
                    className="sn-link"
                    onClick={() => {
                      setReplyTo(replyTo === note.id ? null : note.id);
                      setReplyDraft("");
                    }}
                  >
                    Responder
                  </button>
                )}
                {mine && !tombstone && (
                  <>
                    <button
                      type="button"
                      className="sn-link"
                      onClick={() => {
                        setEditing(note.id);
                        setEditDraft(note.body);
                      }}
                    >
                      Editar
                    </button>
                    <button
                      type="button"
                      className="sn-link"
                      data-danger="true"
                      disabled={isPending}
                      onClick={() => remove(note, opts.replyCount)}
                    >
                      Borrar
                    </button>
                  </>
                )}
              </div>
            </>
          )}
        </div>
      </div>
    );
  }

  return (
    <section className="sn-panel" data-open={open} aria-label="Notas internas">
      <button
        type="button"
        className="sn-head"
        onClick={() => setOpen((o) => !o)}
        aria-expanded={open}
      >
        <StickyNote size={16} aria-hidden />
        Notas internas
        <span style={{ fontWeight: 500, fontSize: 12, opacity: 0.8 }}>({notes.length})</span>
        <ChevronDown size={16} className="sn-chevron" aria-hidden />
      </button>
      <div className="sn-notice">
        <Lock size={11} style={{ verticalAlign: "-1px", marginRight: 4 }} aria-hidden />
        Solo lo ven admins y gestores
      </div>

      <div className="sn-body">
        {threads.length === 0 && (
          <p className="sn-empty">Aún no hay notas. Lo que escribas aquí no lo verá el comercial.</p>
        )}

        {threads.map(({ note, replies }, i) => (
          <div key={note.id}>
            {renderNote(note, {
              reply: false,
              replyCount: replies.length,
              tilt: i % 2 === 0 ? -0.4 : 0.4,
            })}
            {replies.map((r) => renderNote(r, { reply: true, replyCount: 0, tilt: 0 }))}
            {replyTo === note.id && (
              <div className="sn-reply" style={{ marginBottom: 16 }}>
                <div className="sn-compose" style={{ marginLeft: 34 }}>
                  <textarea
                    className="sn-textarea"
                    value={replyDraft}
                    maxLength={NOTE_MAX_LENGTH}
                    onChange={(e) => setReplyDraft(e.target.value)}
                    placeholder="Responder a esta nota…"
                    disabled={isPending}
                    autoFocus
                    aria-label="Responder a la nota interna"
                  />
                  <div className="sn-actions" style={{ marginTop: 8 }}>
                    <button
                      type="button"
                      className="sn-btn"
                      disabled={isPending || replyDraft.trim().length === 0}
                      onClick={() => submitReply(note.id)}
                    >
                      Responder
                    </button>
                    <button
                      type="button"
                      className="sn-btn sn-btn-ghost"
                      onClick={() => setReplyTo(null)}
                    >
                      Cancelar
                    </button>
                  </div>
                </div>
              </div>
            )}
          </div>
        ))}

        {error && (
          <div role="alert" style={{ color: "var(--note-danger)", fontSize: 12.5, marginBottom: 10 }}>
            {error}
          </div>
        )}

        <div className="sn-compose">
          <div className="sn-compose-title">
            <Lock size={13} aria-hidden /> Nueva nota interna
          </div>
          <textarea
            className="sn-textarea"
            value={draft}
            maxLength={NOTE_MAX_LENGTH}
            onChange={(e) => setDraft(e.target.value)}
            placeholder="Nota para el equipo. El comercial no la verá."
            disabled={isPending}
            aria-label="Escribir nota interna"
          />
          <div style={{ display: "flex", alignItems: "center", gap: 8, marginTop: 8 }}>
            <button
              type="button"
              className="sn-btn"
              disabled={isPending || draft.trim().length === 0}
              onClick={submitRoot}
            >
              <StickyNote size={14} aria-hidden /> Guardar nota
            </button>
            <span style={{ marginLeft: "auto", fontSize: 11, color: "var(--note-ink-2)" }}>
              {draft.length}/{NOTE_MAX_LENGTH}
            </span>
          </div>
        </div>
      </div>
    </section>
  );
}
