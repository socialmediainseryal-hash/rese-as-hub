-- 033_support_internal_notes.sql
-- Notas internas en las conversaciones de soporte. Solo las ven y escriben
-- admin y reviews_manager (los respondedores). sales y office_director no
-- tienen ningún acceso, ni lectura ni escritura.
--
-- Las notas NO tocan support_conversations.last_message_at, no escriben en
-- support_read_receipts y no pasan por support_unread_count(), así que no
-- generan avisos de "no leído" ni correos al comercial (ver comentario al
-- final). Estructura independiente de support_messages a propósito: si las
-- notas vivieran en support_messages, la policy support_msg_select las
-- enseñaría al comercial.
--
-- Hilos de UN solo nivel: una nota puede tener respuestas (parent_id), pero
-- una respuesta no puede tener respuestas. Se valida en BD (trigger) y en la
-- app (Zod + comprobación previa en la server action).
--
-- Borrado:
--   · Nota sin respuestas  → DELETE real.
--   · Nota raíz CON respuestas → NO se borra: la app la sustituye por una
--     "lápida" (body = '[nota borrada]', deleted_at = now()) y las respuestas
--     se conservan. La BD refuerza esto: el FK parent_id es NO ACTION (un
--     DELETE de una raíz con respuestas falla) y la lápida es inmutable.
--
-- Autor eliminado: author_id es nullable y pasa a NULL (on delete set null) si
-- se borra el perfil. La nota se conserva y la UI muestra "Usuario eliminado".
-- Como NULL nunca es igual a auth.uid(), nadie puede editar ni borrar una nota
-- huérfana por la API; solo el service-role.
--
-- Patrón de policies de la mig 023: el rol se lee de profiles con subconsulta
-- sobre auth.uid().

-- ============================================================
-- 1. TABLA
-- ============================================================

create table public.support_internal_notes (
  id              uuid primary key default gen_random_uuid(),
  conversation_id uuid not null
    references public.support_conversations(id) on delete cascade,
  -- NULL = autor eliminado (el perfil se borró). La nota se conserva.
  author_id       uuid
    references public.profiles(id) on delete set null,
  -- Respuesta a otra nota. Sin ON DELETE CASCADE a propósito: borrar una raíz
  -- con respuestas está prohibido (se usa la lápida). Al borrar la CONVERSACIÓN
  -- sí caen todas sus notas (cascade desde conversation_id, en la misma
  -- sentencia, así que el FK no-action no estorba).
  parent_id       uuid
    references public.support_internal_notes(id),
  body            text not null
    check (char_length(body) between 1 and 4000),
  -- Lápida: nota raíz borrada que conserva respuestas.
  deleted_at      timestamptz,
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now(),
  constraint support_internal_notes_not_self_parent
    check (parent_id is null or parent_id <> id),
  -- Una lápida siempre tiene el texto fijo; el texto original no se conserva.
  constraint support_internal_notes_tombstone_body
    check (deleted_at is null or body = '[nota borrada]'),
  -- Solo las raíces pueden ser lápida (una respuesta sin hijos se borra de verdad).
  constraint support_internal_notes_tombstone_root
    check (deleted_at is null or parent_id is null)
);

create index support_internal_notes_thread_idx
  on public.support_internal_notes(conversation_id, created_at asc);
create index support_internal_notes_author_idx
  on public.support_internal_notes(author_id, created_at desc);
create index support_internal_notes_parent_idx
  on public.support_internal_notes(parent_id)
  where parent_id is not null;

-- ============================================================
-- 2. INTEGRIDAD: un solo nivel, pertenencia inmutable, lápida inmutable
-- ============================================================

create or replace function public.support_internal_notes_guard()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  parent_row public.support_internal_notes%rowtype;
begin
  if tg_op = 'UPDATE' then
    -- La única transición permitida de author_id es hacia NULL: es lo que hace
    -- el FK "on delete set null" al borrar el perfil del autor.
    if new.author_id is distinct from old.author_id and new.author_id is not null then
      raise exception 'support_internal_notes: author_id no se puede reasignar'
        using errcode = '23514';
    end if;
    -- Mover una nota de conversación o de padre rompería el invariante de un
    -- nivel (una nota con respuestas podría convertirse en respuesta).
    if new.conversation_id is distinct from old.conversation_id
       or new.parent_id is distinct from old.parent_id then
      raise exception 'support_internal_notes: conversation_id y parent_id no se pueden modificar'
        using errcode = '23514';
    end if;
    -- La lápida no se edita ni se "resucita".
    if old.deleted_at is not null
       and (new.deleted_at is distinct from old.deleted_at or new.body is distinct from old.body) then
      raise exception 'support_internal_notes: una nota borrada no se puede modificar'
        using errcode = '23514';
    end if;
    -- Las marcas de tiempo no las decide el cliente: created_at es inmutable y
    -- updated_at solo avanza si cambia el texto (así el FK set null o un
    -- UPDATE que no toca el body no la mueven).
    new.created_at := old.created_at;
    if new.body is distinct from old.body then
      new.updated_at := now();
    else
      new.updated_at := old.updated_at;
    end if;
    return new;
  end if;

  -- INSERT
  -- Las marcas de tiempo y la lápida no las decide el cliente: una nota nace
  -- con fecha de ahora y sin lápida (las lápidas solo nacen por UPDATE).
  new.created_at := now();
  new.updated_at := now();
  new.deleted_at := null;

  if new.parent_id is not null then
    select * into parent_row
    from public.support_internal_notes
    where id = new.parent_id;

    if not found then
      raise exception 'support_internal_notes: la nota padre % no existe', new.parent_id
        using errcode = '23503';
    end if;
    if parent_row.conversation_id <> new.conversation_id then
      raise exception 'support_internal_notes: la respuesta debe estar en la misma conversación que su nota padre'
        using errcode = '23514';
    end if;
    if parent_row.parent_id is not null then
      raise exception 'support_internal_notes: una respuesta no puede tener respuestas (solo un nivel)'
        using errcode = '23514';
    end if;
    if parent_row.deleted_at is not null then
      raise exception 'support_internal_notes: no se puede responder a una nota borrada'
        using errcode = '23514';
    end if;
  end if;
  return new;
end;
$$;

create trigger support_internal_notes_guard_trg
  before insert or update on public.support_internal_notes
  for each row execute function public.support_internal_notes_guard();

-- ============================================================
-- 3. RLS
-- ============================================================

alter table public.support_internal_notes enable row level security;

-- Sin acceso para anon (RLS ya lo bloquea; el revoke es defensa en profundidad).
revoke all on public.support_internal_notes from anon;

-- SELECT: solo admin y reviews_manager.
create policy support_notes_select
  on public.support_internal_notes for select to authenticated
  using (
    (select role from public.profiles where id = auth.uid())
      in ('admin', 'reviews_manager')
  );

-- INSERT: solo admin y reviews_manager, y siempre como ellos mismos.
-- La conversación debe ser visible para quien escribe (EXISTS pasa por RLS).
create policy support_notes_insert
  on public.support_internal_notes for insert to authenticated
  with check (
    author_id = auth.uid()
    and (select role from public.profiles where id = auth.uid())
      in ('admin', 'reviews_manager')
    and exists (
      select 1 from public.support_conversations c
      where c.id = support_internal_notes.conversation_id
    )
  );

-- UPDATE: solo el autor, y solo si sigue siendo admin o reviews_manager
-- (si lo degradan a sales/director pierde el acceso a sus propias notas).
-- Cubre editar el texto y convertir la nota en lápida. Con author_id NULL
-- (autor eliminado) la condición nunca se cumple: nota huérfana, inmutable.
create policy support_notes_update
  on public.support_internal_notes for update to authenticated
  using (
    author_id = auth.uid()
    and (select role from public.profiles where id = auth.uid())
      in ('admin', 'reviews_manager')
  )
  with check (
    author_id = auth.uid()
    and (select role from public.profiles where id = auth.uid())
      in ('admin', 'reviews_manager')
  );

-- DELETE: igual que UPDATE. Una raíz con respuestas no se puede borrar
-- (el FK parent_id lo impide); la app usa la lápida.
create policy support_notes_delete
  on public.support_internal_notes for delete to authenticated
  using (
    author_id = auth.uid()
    and (select role from public.profiles where id = auth.uid())
      in ('admin', 'reviews_manager')
  );

-- ============================================================
-- 4. NO AFECTA A "NO LEÍDO"
-- ============================================================
-- support_unread_count() (mig 023) solo mira support_conversations
-- (last_message_at) y support_read_receipts. Esta migración no los modifica y
-- el código de las notas no escribe en ninguno de los dos. Un test de
-- regresión (lib/__tests__/support-notes-rls.test.ts) vigila que la función
-- siga sin referenciar esta tabla.
