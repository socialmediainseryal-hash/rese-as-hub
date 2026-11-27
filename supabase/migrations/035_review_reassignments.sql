-- ReseñaHub — migration 035  (ESCRITA, NO APLICADA)
-- Historial de reasignaciones de reseñas con motivo opcional.
--
-- ¿Por qué una tabla propia y no `audit_log`? `audit_log` solo tiene SELECT
-- para `admin` (mig 002): el `reviews_manager` no podría leer los motivos. Y
-- tampoco va en `reviews`, que los comerciales leen (sales_self_select).
--
-- Lectura: SOLO admin y reviews_manager. Comerciales y responsables
-- (office_director) no ven nada: no hay policy para ellos.
-- Escritura: ninguna policy de INSERT/UPDATE/DELETE → solo service-role
-- (la server action `reassignReview`), igual que `audit_log` tras mig 030.
--
-- Deshacer: drop table public.review_reassignments;

create table if not exists public.review_reassignments (
  id                uuid primary key default gen_random_uuid(),
  review_id         uuid not null references public.reviews(id) on delete cascade,
  created_at        timestamptz not null default now(),
  actor_id          uuid references public.profiles(id) on delete set null,
  actor_role        text not null,
  from_sales_id     uuid references public.profiles(id) on delete set null,
  to_sales_id       uuid references public.profiles(id) on delete set null,
  from_client_id    uuid references public.clients(id) on delete set null,
  to_client_id      uuid references public.clients(id) on delete set null,
  reason            text check (reason is null or char_length(reason) <= 500)
);

create index if not exists review_reassignments_review_idx
  on public.review_reassignments (review_id, created_at desc);

alter table public.review_reassignments enable row level security;

drop policy if exists review_reassignments_admin_manager_select on public.review_reassignments;
create policy review_reassignments_admin_manager_select on public.review_reassignments
  for select to authenticated
  using (public.current_role() in ('admin', 'reviews_manager'));
