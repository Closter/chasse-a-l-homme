-- =====================================================================
-- Migration 9 : lobby (réglages + périmètre)
--   - update_game_settings : durée, durée du tour, zones, chasseurs
--   - set_perimeter        : enregistre le polygone dessiné sur la carte
--   - get_perimeter        : le relit (format GeoJSON) pour l'afficher
--   - start_game           : refuse désormais de lancer sans périmètre
-- Réservé au créateur, et seulement dans le lobby.
-- =====================================================================

-- ---------------------------------------------------------------------
-- Utilitaire : vérifie que l'utilisateur connecté est le créateur d'une
-- partie encore dans le lobby, et la verrouille. Schéma private : les
-- téléphones ne peuvent pas l'appeler directement.
-- ---------------------------------------------------------------------
create or replace function private.verifier_createur_lobby(p_game_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_game public.games%rowtype;
begin
  if auth.uid() is null then
    raise exception 'Connexion requise';
  end if;
  select * into v_game from public.games g where g.id = p_game_id for update;
  if not found then
    raise exception 'Partie introuvable';
  end if;
  if v_game.host_user_id <> auth.uid() then
    raise exception 'Seul le créateur peut modifier la partie';
  end if;
  if v_game.status <> 'lobby' then
    raise exception 'La partie est déjà lancée : réglages verrouillés';
  end if;
end;
$$;
revoke execute on function private.verifier_createur_lobby(uuid) from public, anon, authenticated;

-- ---------------------------------------------------------------------
-- update_game_settings : les réglages chiffrés
-- (les bornes reprennent celles de la table games, avec des messages
-- en français au lieu de l'erreur technique « check constraint »)
-- ---------------------------------------------------------------------
create or replace function public.update_game_settings(
  p_game_id          uuid,
  p_duration_min     int,
  p_round_duration_s int,
  p_zone_count       int,
  p_hunter_count     int
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform private.verifier_createur_lobby(p_game_id);

  if p_duration_min is null or p_duration_min not between 10 and 300 then
    raise exception 'Durée de la partie : entre 10 et 300 minutes';
  end if;
  if p_round_duration_s is null or p_round_duration_s not between 30 and 600 then
    raise exception 'Durée du tour : entre 30 et 600 secondes';
  end if;
  if p_zone_count is null or p_zone_count not between 1 and 20 then
    raise exception 'Nombre de zones : entre 1 et 20';
  end if;
  if p_hunter_count is null or p_hunter_count < 1 then
    raise exception 'Il faut au moins 1 chasseur';
  end if;

  update public.games
  set duration_min     = p_duration_min,
      round_duration_s = p_round_duration_s,
      zone_count       = p_zone_count,
      hunter_count     = p_hunter_count
  where id = p_game_id;
end;
$$;

-- ---------------------------------------------------------------------
-- set_perimeter : le polygone dessiné, au format GeoJSON, par exemple
--   {"type":"Polygon","coordinates":[[[lng,lat],[lng,lat],…,[lng,lat]]]}
-- Vérifications : un vrai polygone, qui ne se croise pas lui-même,
-- d'une surface entre 1 hectare et 25 km².
-- ---------------------------------------------------------------------
create or replace function public.set_perimeter(p_game_id uuid, p_geojson jsonb)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_geom extensions.geometry;
  v_aire double precision;
begin
  perform private.verifier_createur_lobby(p_game_id);

  begin
    v_geom := extensions.st_setsrid(extensions.st_geomfromgeojson(p_geojson::text), 4326);
  exception when others then
    raise exception 'Périmètre illisible';
  end;

  if extensions.geometrytype(v_geom) <> 'POLYGON' then
    raise exception 'Le périmètre doit être un polygone';
  end if;
  if extensions.st_npoints(v_geom) < 4 then
    raise exception 'Il faut au moins 3 points';
  end if;
  if not extensions.st_isvalid(v_geom) then
    raise exception 'Le périmètre se croise lui-même : redessine-le';
  end if;

  v_aire := extensions.st_area(v_geom::extensions.geography);  -- en m²
  if v_aire < 10000 then
    raise exception 'Périmètre trop petit (minimum 1 hectare)';
  end if;
  if v_aire > 25000000 then
    raise exception 'Périmètre trop grand (maximum 25 km²)';
  end if;

  update public.games
  set perimeter = v_geom::extensions.geography
  where id = p_game_id;
end;
$$;

-- ---------------------------------------------------------------------
-- get_perimeter : le périmètre en GeoJSON (null s'il n'est pas dessiné).
-- « security invoker » : la règle RLS de games s'applique, seuls les
-- joueurs de la partie le reçoivent.
-- ---------------------------------------------------------------------
create or replace function public.get_perimeter(p_game_id uuid)
returns jsonb
language sql
stable
set search_path = ''
as $$
  select extensions.st_asgeojson(g.perimeter)::jsonb
  from public.games g
  where g.id = p_game_id;
$$;

revoke execute on function public.update_game_settings(uuid, int, int, int, int) from public, anon;
revoke execute on function public.set_perimeter(uuid, jsonb)                    from public, anon;
revoke execute on function public.get_perimeter(uuid)                           from public, anon;
grant  execute on function public.update_game_settings(uuid, int, int, int, int) to authenticated;
grant  execute on function public.set_perimeter(uuid, jsonb)                    to authenticated;
grant  execute on function public.get_perimeter(uuid)                           to authenticated;

-- ---------------------------------------------------------------------
-- start_game : identique à la migration 5, avec une vérification en plus
-- (marquée « NOUVEAU ») : le périmètre doit être dessiné.
-- ---------------------------------------------------------------------
create or replace function public.start_game(
  p_game_id    uuid,
  p_hunter_ids uuid[] default null
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid          uuid := auth.uid();
  v_game         public.games%rowtype;
  v_nb_joueurs   int;
  v_nb_chasseurs int;
  v_attribution  public.team_assignment;
begin
  if v_uid is null then
    raise exception 'Connexion requise';
  end if;

  -- « for update » : verrouille la ligne, pour que deux clics simultanés
  -- sur « Lancer » ne lancent pas la partie deux fois
  select * into v_game from public.games g where g.id = p_game_id for update;
  if not found then
    raise exception 'Partie introuvable';
  end if;
  if v_game.host_user_id <> v_uid then
    raise exception 'Seul le créateur peut lancer la partie';
  end if;
  if v_game.status <> 'lobby' then
    raise exception 'La partie a déjà été lancée';
  end if;
  -- NOUVEAU : pas de partie sans périmètre (les zones apparaîtront dedans)
  if v_game.perimeter is null then
    raise exception 'Dessine d''abord le périmètre de la partie';
  end if;

  select count(*) into v_nb_joueurs from public.players p where p.game_id = p_game_id;
  if v_nb_joueurs < 2 then
    raise exception 'Il faut au moins 2 joueurs';
  end if;

  if p_hunter_ids is not null and cardinality(p_hunter_ids) > 0 then
    -- ---------- Choix du créateur ----------
    if exists (
      select 1 from unnest(p_hunter_ids) as h(id)
      where not exists (
        select 1 from public.players p where p.id = h.id and p.game_id = p_game_id
      )
    ) then
      raise exception 'Un des chasseurs choisis ne fait pas partie de la partie';
    end if;

    select count(distinct h) into v_nb_chasseurs from unnest(p_hunter_ids) as h;
    if v_nb_chasseurs >= v_nb_joueurs then
      raise exception 'Il faut au moins un survivant';
    end if;

    update public.players p
    set team = case when p.id = any (p_hunter_ids) then 'hunter'::public.team
                    else 'survivor'::public.team end
    where p.game_id = p_game_id;
    v_attribution := 'host';
  else
    -- ---------- Tirage au sort ----------
    v_nb_chasseurs := least(v_game.hunter_count, v_nb_joueurs - 1);

    update public.players p set team = 'survivor' where p.game_id = p_game_id;
    update public.players p set team = 'hunter'
    where p.id in (
      select p2.id from public.players p2
      where p2.game_id = p_game_id
      order by random()
      limit v_nb_chasseurs
    );
    v_attribution := 'random';
  end if;

  -- ---------- Départ ----------
  update public.games g
  set status          = 'running',
      team_assignment = v_attribution,
      hunter_count    = v_nb_chasseurs,
      started_at      = now(),
      ends_at         = now() + make_interval(mins => g.duration_min),
      current_round   = 1,
      round_ends_at   = now() + make_interval(secs => g.round_duration_s)
  where g.id = p_game_id;
end;
$$;
