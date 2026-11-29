-- =====================================================================
-- Migration 10 : zones aléatoires + capture + points
--   - au lancement, games.zone_count zones apparaissent au hasard dans le
--     périmètre (déclencheur sur games) ;
--   - à chaque envoi de position, le serveur regarde si le survivant est
--     dans une zone (PostGIS) ; après zone_capture_s secondes (30 s) sans
--     en sortir, la zone est capturée et une nouvelle apparaît ailleurs ;
--   - à la fin du tour, +10 points par zone capturée pendant le tour
--     (seulement si le joueur est encore survivant) ;
--   - public.active_zones() : les zones à afficher sur la carte.
-- =====================================================================

-- ---------------------------------------------------------------------
-- 1. Deux colonnes en plus
-- ---------------------------------------------------------------------
-- zones.credited : les 10 points de cette zone ont-ils déjà été versés ?
alter table public.zones add column credited boolean not null default false;
-- zone_presence.last_seen_at : dernier envoi de position vu dans la zone.
-- Si le téléphone se tait trop longtemps, le chrono repart de zéro.
alter table public.zone_presence add column last_seen_at timestamptz not null default now();

-- ---------------------------------------------------------------------
-- 2. spawn_zone : place UNE nouvelle zone au hasard dans le périmètre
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

  -- Le périmètre « rétréci » du rayon de la zone : ainsi le cercle entier
  -- tient dans le périmètre. (Si le périmètre est trop petit pour ça, on
  -- garde le périmètre tel quel.)
  v_interieur := extensions.st_buffer(v_game.perimeter, -v_game.zone_radius_m)::extensions.geometry;
  if v_interieur is null or extensions.st_isempty(v_interieur) then
    v_interieur := v_game.perimeter::extensions.geometry;
  end if;

  -- Jusqu'à 20 tirages pour trouver un point loin des autres zones
  -- (au moins 4 rayons, soit 100 m avec le rayon de 25 m) ;
  -- sinon on garde le dernier tirage.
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

  insert into public.zones (game_id, center, radius_m)
  values (p_game_id, v_point::extensions.geography, v_game.zone_radius_m);
end;
$$;

-- ---------------------------------------------------------------------
-- 3. Déclencheur : au passage lobby -> running, créer les zones
--    (start_game n'a pas besoin d'être modifiée)
-- ---------------------------------------------------------------------
create or replace function private.zones_au_lancement()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  for i in 1..new.zone_count loop
    perform private.spawn_zone(new.id);
  end loop;
  return new;
end;
$$;

create trigger zones_au_lancement
  after update of status on public.games
  for each row
  when (old.status = 'lobby' and new.status = 'running')
  execute function private.zones_au_lancement();

-- ---------------------------------------------------------------------
-- 4. check_zones : appelée à chaque position enregistrée.
--    Met à jour le chrono de présence et capture les zones.
-- ---------------------------------------------------------------------
create or replace function private.check_zones(
  p_game_id   uuid,
  p_player_id uuid,
  p_location  extensions.geography
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_game public.games%rowtype;
  v_team public.team;
  v_zone record;
begin
  select * into v_game from public.games g where g.id = p_game_id;
  select p.team into v_team from public.players p where p.id = p_player_id;

  -- Seuls les survivants capturent, et seulement en cours de partie
  if v_game.status <> 'running' or v_team is distinct from 'survivor' then
    delete from public.zone_presence zp where zp.player_id = p_player_id;
    return;
  end if;

  -- Sorti d'une zone (ou zone déjà prise) : chrono effacé
  delete from public.zone_presence zp
  using public.zones z
  where zp.zone_id = z.id
    and zp.player_id = p_player_id
    and (z.status <> 'active' or not extensions.st_dwithin(z.center, p_location, z.radius_m));

  -- Dans une zone : on note l'entrée (ou on prolonge la présence).
  -- Silence de plus de 40 s (téléphone éteint…) : le chrono repart de zéro.
  insert into public.zone_presence (zone_id, player_id, entered_at, last_seen_at)
  select z.id, p_player_id, now(), now()
  from public.zones z
  where z.game_id = p_game_id
    and z.status = 'active'
    and extensions.st_dwithin(z.center, p_location, z.radius_m)
  on conflict (zone_id, player_id) do update
  set entered_at   = case when public.zone_presence.last_seen_at < now() - interval '40 seconds'
                          then now() else public.zone_presence.entered_at end,
      last_seen_at = now();

  -- Présent depuis assez longtemps : capture !
  -- (« for update » : si deux survivants la prennent en même temps,
  --  le second attend, puis voit qu'elle n'est plus active)
  for v_zone in
    select z.id from public.zones z
    join public.zone_presence zp on zp.zone_id = z.id and zp.player_id = p_player_id
    where z.status = 'active'
      and zp.entered_at <= now() - make_interval(secs => v_game.zone_capture_s)
    for update of z
  loop
    update public.zones z
    set status = 'captured', captured_by = p_player_id, captured_at = now()
    where z.id = v_zone.id and z.status = 'active';
    if found then
      delete from public.zone_presence zp where zp.zone_id = v_zone.id;
      perform private.spawn_zone(p_game_id); -- une nouvelle zone ailleurs
    end if;
  end loop;
end;
$$;

-- ---------------------------------------------------------------------
-- 5. send_position : identique à la migration 2, plus l'appel à
--    check_zones (marqué « NOUVEAU »)
-- ---------------------------------------------------------------------
create or replace function public.send_position(
  p_game_id    uuid,
  p_lat        double precision,
  p_lng        double precision,
  p_accuracy_m real default null
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid       uuid := auth.uid();
  v_player_id uuid;
  v_status    public.game_status;
  v_last      timestamptz;
  v_location  extensions.geography;
begin
  if v_uid is null then
    raise exception 'Connexion requise';
  end if;
  if p_lat is null or p_lng is null
     or p_lat not between -90 and 90 or p_lng not between -180 and 180 then
    raise exception 'Coordonnées invalides';
  end if;

  select p.id, g.status into v_player_id, v_status
  from public.players p
  join public.games g on g.id = p.game_id
  where p.game_id = p_game_id and p.user_id = v_uid;
  if not found then
    raise exception 'Tu ne fais pas partie de cette partie';
  end if;
  if v_status = 'finished' then
    raise exception 'La partie est terminée';
  end if;

  select max(pos.recorded_at) into v_last
  from public.positions pos
  where pos.player_id = v_player_id;
  if v_last is not null and v_last > now() - interval '3 seconds' then
    return;  -- trop rapproché : ignoré
  end if;

  v_location := extensions.st_setsrid(extensions.st_makepoint(p_lng, p_lat), 4326)::extensions.geography;
  insert into public.positions (game_id, player_id, location, accuracy_m)
  values (p_game_id, v_player_id, v_location, p_accuracy_m);

  -- NOUVEAU : chrono et capture des zones
  perform private.check_zones(p_game_id, v_player_id, v_location);
end;
$$;

-- ---------------------------------------------------------------------
-- 6. end_rounds : identique à la migration 6, plus le versement des
--    points des zones (étape 2, marquée « NOUVEAU »)
-- ---------------------------------------------------------------------
create or replace function private.end_rounds()
returns int
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_game      record;
  v_prochain  timestamptz;
  v_nb        int := 0;
begin
  for v_game in
    select * from public.games g
    where g.status = 'running' and g.round_ends_at <= now()
    for update skip locked
  loop
    -- 1. Révélations
    insert into public.reveals (game_id, round_no, player_id, team, location, kind)
    select distinct on (p.id)
      v_game.id, v_game.current_round, p.id, p.team, pos.location, 'round'
    from public.players p
    join public.positions pos on pos.player_id = p.id
    where p.game_id = v_game.id
      and p.team is not null
      and pos.recorded_at > now() - interval '5 minutes'
    order by p.id, pos.recorded_at desc;

    -- 2. Points : +2 par tour pour chaque chasseur
    update public.players p
    set points = p.points + 2
    where p.game_id = v_game.id and p.team = 'hunter';

    -- NOUVEAU : +10 par zone capturée pendant le tour, pour les joueurs
    -- encore survivants (un survivant attrapé entre-temps perd ces points)
    update public.players p
    set points = p.points + 10 * c.nb
    from (
      select z.captured_by, count(*) as nb
      from public.zones z
      where z.game_id = v_game.id and z.status = 'captured' and not z.credited
      group by z.captured_by
    ) c
    where p.id = c.captured_by and p.team = 'survivor';

    update public.zones z
    set credited = true
    where z.game_id = v_game.id and z.status = 'captured' and not z.credited;

    -- 3. Fin de partie, ou tour suivant
    if v_game.ends_at <= now() then
      update public.games g
      set status        = 'finished',
          round_ends_at = null,
          winner = case when exists (
                     select 1 from public.players p
                     where p.game_id = v_game.id and p.team = 'survivor'
                   ) then 'survivor'::public.team else 'hunter'::public.team end
      where g.id = v_game.id;
    else
      v_prochain := v_game.round_ends_at + make_interval(secs => v_game.round_duration_s);
      if v_prochain <= now() then
        v_prochain := now() + make_interval(secs => v_game.round_duration_s);
      end if;
      update public.games g
      set current_round = g.current_round + 1,
          round_ends_at = v_prochain
      where g.id = v_game.id;
    end if;

    v_nb := v_nb + 1;
  end loop;

  return v_nb;
end;
$$;

-- ---------------------------------------------------------------------
-- 7. active_zones : ce que la carte affiche, en UNE requête
--   - les zones actives (pour tous les joueurs de la partie) ;
--   - mes zones capturées dont les points ne sont pas encore versés ;
--   - my_entered_at : depuis quand JE suis dans la zone (chrono de capture).
-- security definer (zone_presence est interne) : on vérifie donc
-- nous-mêmes que l'appelant est membre de la partie.
-- ---------------------------------------------------------------------
create or replace function public.active_zones(p_game_id uuid)
returns table (
  id            uuid,
  status        public.zone_status,
  lat           double precision,
  lng           double precision,
  radius_m      int,
  capture_s     int,
  my_entered_at timestamptz
)
language sql
stable
security definer
set search_path = ''
as $$
  select
    z.id,
    z.status,
    extensions.st_y(z.center::extensions.geometry),
    extensions.st_x(z.center::extensions.geometry),
    z.radius_m,
    g.zone_capture_s,
    zp.entered_at
  from public.zones z
  join public.games g on g.id = z.game_id
  left join public.players moi on moi.game_id = z.game_id and moi.user_id = auth.uid()
  left join public.zone_presence zp on zp.zone_id = z.id and zp.player_id = moi.id
  where z.game_id = p_game_id
    and private.is_member(p_game_id)
    and (z.status = 'active' or (z.captured_by = moi.id and not z.credited));
$$;

revoke execute on function private.spawn_zone(uuid)                                   from public, anon, authenticated;
revoke execute on function private.zones_au_lancement()                               from public, anon, authenticated;
revoke execute on function private.check_zones(uuid, uuid, extensions.geography)      from public, anon, authenticated;
revoke execute on function public.active_zones(uuid) from public, anon;
grant  execute on function public.active_zones(uuid) to authenticated;
