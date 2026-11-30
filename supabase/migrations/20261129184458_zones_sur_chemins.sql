-- =====================================================================
-- Migration 11 : zones placées sur des chemins praticables
--   - table zone_candidates : points sur les trottoirs, chemins, rues
--     calmes, places et parcs (fournis par l'application, qui les lit
--     dans OpenStreetMap quand le créateur valide le périmètre) ;
--   - set_zone_candidates : enregistre ces points (créateur, lobby) ;
--   - spawn_zone : tire d'abord parmi ces points ; s'il n'y en a pas,
--     tirage au hasard dans le périmètre comme avant.
-- =====================================================================

-- ---------------------------------------------------------------------
-- 1. Table interne : RLS activée, aucune règle, aucun droit pour les
--    téléphones. Seules les fonctions du serveur la lisent.
-- ---------------------------------------------------------------------
create table public.zone_candidates (
  id       bigint generated always as identity primary key,
  game_id  uuid not null references public.games (id) on delete cascade,
  location extensions.geography(Point, 4326) not null
);
create index zone_candidates_game_idx on public.zone_candidates (game_id);
alter table public.zone_candidates enable row level security;

-- ---------------------------------------------------------------------
-- 2. set_zone_candidates : la liste des points, au format
--    [[lng, lat], [lng, lat], …] (au plus 3 000).
--    Remplace la liste précédente (périmètre redessiné…).
--    Les points hors du périmètre sont ignorés.
--    Renvoie le nombre de points gardés.
-- ---------------------------------------------------------------------
create or replace function public.set_zone_candidates(p_game_id uuid, p_points jsonb)
returns int
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_perimetre extensions.geography;
  v_nb        int;
begin
  perform private.verifier_createur_lobby(p_game_id);

  select g.perimeter into v_perimetre from public.games g where g.id = p_game_id;
  if v_perimetre is null then
    raise exception 'Dessine d''abord le périmètre de la partie';
  end if;
  if p_points is null or jsonb_typeof(p_points) <> 'array' then
    raise exception 'Liste de points illisible';
  end if;
  if jsonb_array_length(p_points) > 3000 then
    raise exception 'Trop de points (maximum 3 000)';
  end if;

  delete from public.zone_candidates c where c.game_id = p_game_id;

  -- jsonb_array_elements : une ligne par point ; ->>0 = longitude, ->>1 = latitude
  insert into public.zone_candidates (game_id, location)
  select p_game_id, pt.loc
  from (
    select extensions.st_setsrid(
             extensions.st_makepoint((e.value->>0)::float8, (e.value->>1)::float8), 4326
           )::extensions.geography as loc
    from jsonb_array_elements(p_points) as e(value)
    where jsonb_typeof(e.value) = 'array'
      and (e.value->>0)::float8 between -180 and 180
      and (e.value->>1)::float8 between -90 and 90
  ) pt
  where extensions.st_covers(v_perimetre::extensions.geometry, pt.loc::extensions.geometry);

  get diagnostics v_nb = row_count;
  return v_nb;
end;
$$;

revoke execute on function public.set_zone_candidates(uuid, jsonb) from public, anon;
grant  execute on function public.set_zone_candidates(uuid, jsonb) to authenticated;

-- ---------------------------------------------------------------------
-- 3. spawn_zone : identique à la migration 10, avec un tirage parmi les
--    points candidats en premier (bloc marqué « NOUVEAU »)
-- ---------------------------------------------------------------------
create or replace function private.spawn_zone(p_game_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_game      public.games%rowtype;
  v_interieur extensions.geometry;
  v_point     extensions.geometry;
  v_essai     int;
begin
  select * into v_game from public.games g where g.id = p_game_id;
  if v_game.perimeter is null then
    return;
  end if;

  v_interieur := extensions.st_buffer(v_game.perimeter, -v_game.zone_radius_m)::extensions.geometry;
  if v_interieur is null or extensions.st_isempty(v_interieur) then
    v_interieur := v_game.perimeter::extensions.geometry;
  end if;

  -- NOUVEAU : un point candidat au hasard, dans le périmètre rétréci,
  -- à au moins 4 rayons des zones actives…
  select c.location::extensions.geometry into v_point
  from public.zone_candidates c
  where c.game_id = p_game_id
    and extensions.st_covers(v_interieur, c.location::extensions.geometry)
    and not exists (
      select 1 from public.zones z
      where z.game_id = p_game_id
        and z.status = 'active'
        and extensions.st_dwithin(z.center, c.location, 4 * v_game.zone_radius_m)
    )
  order by random()
  limit 1;

  -- … ou, si aucun n'est assez loin, un point candidat sans cette contrainte
  -- (mais pas exactement sur une zone active)
  if v_point is null then
    select c.location::extensions.geometry into v_point
    from public.zone_candidates c
    where c.game_id = p_game_id
      and extensions.st_covers(v_interieur, c.location::extensions.geometry)
      and not exists (
        select 1 from public.zones z
        where z.game_id = p_game_id
          and z.status = 'active'
          and extensions.st_dwithin(z.center, c.location, v_game.zone_radius_m)
      )
    order by random()
    limit 1;
  end if;

  -- Pas de point candidat : tirage au hasard dans le périmètre (comme avant)
  if v_point is null then
    for v_essai in 1..20 loop
      v_point := extensions.st_setsrid(
        extensions.st_geometryn(extensions.st_generatepoints(v_interieur, 1), 1), 4326);
      exit when not exists (
        select 1 from public.zones z
        where z.game_id = p_game_id
          and z.status = 'active'
          and extensions.st_dwithin(z.center, v_point::extensions.geography, 4 * v_game.zone_radius_m)
      );
    end loop;
  end if;

  insert into public.zones (game_id, center, radius_m)
  values (p_game_id, v_point::extensions.geography, v_game.zone_radius_m);
end;
$$;

revoke execute on function private.spawn_zone(uuid) from public, anon, authenticated;
