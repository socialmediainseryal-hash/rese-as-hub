-- ReseñaHub — migration 034  (ESCRITA, NO APLICADA)
-- La escrituradora (cross_location, mig 031) puede ver y reclamar huérfanas en:
--   a) las fichas `escrituracion_target` (como en mig 032), MÁS
--   b) cualquier ficha donde tenga al menos un cliente propio
--      (clients.sales_id = auth.uid() AND clients.location_id = la ficha).
--
-- Motivo: desde 2026-11 elige cualquier ficha conectada al crear un cliente
-- (CLAUDE.md §4.65), pero el alcance de reclamar seguía atado a
-- `escrituracion_target`, así que no podía reclamar una huérfana en una ficha
-- donde ya tiene clientes.
--
-- El WITH CHECK del claim NO se relaja: la fila sigue quedando con
-- sales_id = auth.uid(), match_state = 'counted' y removed_at null. Solo cambia
-- el conjunto de fichas sobre el que puede operar.
--
-- Un `sales` normal no cambia: `is_cross_location_producer()` es false para él
-- y su condición sigue siendo `location_id = current_user_location()`.
--
-- Deshacer: volver a las policies de mig 032 y `drop function
-- public.cross_location_can_claim(uuid)`.

-- Helper: ¿puede el usuario actual (productor multi-oficina) operar huérfanas
-- de esta ficha? SECURITY DEFINER para leer `clients`/`locations` sin depender
-- de las policies de esas tablas dentro de la policy de `reviews`.
create or replace function public.cross_location_can_claim(loc uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select public.is_cross_location_producer()
     and (
       exists (
         select 1 from public.locations l
         where l.id = loc and l.escrituracion_target
       )
       or exists (
         select 1 from public.clients c
         where c.sales_id = auth.uid() and c.location_id = loc
       )
     );
$$;

grant execute on function public.cross_location_can_claim(uuid) to authenticated;

-- SELECT de huérfanas: ficha propia O ficha alcanzable por la escrituradora.
drop policy if exists reviews_unmatched_location_select on public.reviews;
create policy reviews_unmatched_location_select on public.reviews
  for select
  to authenticated
  using (
    sales_id is null
    and removed_at is null
    and public.current_role() in ('sales','office_director')
    and (
      location_id = public.current_user_location()
      or public.cross_location_can_claim(location_id)
    )
  );

-- UPDATE "Reclamar": mismas garantías que mig 016/032.
drop policy if exists reviews_sales_claim_update on public.reviews;
create policy reviews_sales_claim_update on public.reviews
  for update
  to authenticated
  using (
    public.current_role() = 'sales'
    and sales_id is null
    and removed_at is null
    and (
      location_id = public.current_user_location()
      or public.cross_location_can_claim(location_id)
    )
  )
  with check (
    public.current_role() = 'sales'
    and sales_id = auth.uid()
    and match_state = 'counted'
    and removed_at is null
    and (
      location_id = public.current_user_location()
      or public.cross_location_can_claim(location_id)
    )
  );
