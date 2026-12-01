-- =====================================================================
-- Migration 14 : Fausse position (les deux équipes)
--   - le catalogue : 20 points (survivant), 15 points (chasseur) ;
--   - use_ability reçoit en plus le point choisi (p_lat, p_lng) et vérifie
--     qu'il est à 175 m maximum de la dernière position du joueur ;
--   - insert_reveals révèle ce point à la place de la vraie position.
-- Priorité : invisibilité, puis fausse position, puis position floue.
-- =====================================================================

-- ---------------------------------------------------------------------
-- 1. Le catalogue, avec deux lignes en plus. my_abilities le lit déjà :
--    elle n'a pas besoin d'être modifiée.
-- ---------------------------------------------------------------------
create or replace function private.ability_catalog()
returns table (
  team            public.team,
  ability         public.ability,
  cost            int,
  duration_rounds int
)
language sql
immutable
set search_path = ''
as $$
  values
    ('survivor'::public.team, 'blur'::public.ability,          10, 3),
    ('survivor'::public.team, 'fake_position'::public.ability, 20, 1),
    ('survivor'::public.team, 'invisibility'::public.ability,  25, 1),
    ('hunter'::public.team,   'fake_position'::public.ability, 15, 1),
    ('hunter'::public.team,   'invisibility'::public.ability,  20, 1);
$$;

-- ---------------------------------------------------------------------
-- 2. use_ability : on supprime l'ancienne version (2 paramètres) avant de
--    créer la nouvelle (4 paramètres). Sinon les deux existeraient côte à
--    côte, et l'API ne saurait pas laquelle appeler.
--    p_lat et p_lng sont facultatifs : l'invisibilité et le flou
--    s'activent comme avant, y compris depuis le site déjà en ligne.
-- ---------------------------------------------------------------------
drop function public.use_ability(uuid, public.ability);

create function public.use_ability(
  p_game_id uuid,
  p_ability public.ability,
  p_lat     double precision default null,
  p_lng     double precision default null
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid      uuid := auth.uid();
  v_game     public.games%rowtype;
  v_player   public.players%rowtype;
  v_cout     int;
  v_duree    int;
  v_dernier  int;  -- tour de la dernière utilisation
  v_params   jsonb := '{}';
  v_vraie    extensions.geography;  -- dernière position reçue
  v_distance double precision;
begin
  if v_uid is null then
    raise exception 'Connexion requise';
  end if;

  -- D'abord l'appartenance à la partie (sans rien verrouiller)
  if not private.is_member(p_game_id) then
    raise exception 'Tu ne fais pas partie de cette partie';
  end if;

  -- Verrou sur la partie : pas de fin de tour ni de capture pendant
  -- l'activation, et deux clics rapides passent l'un après l'autre
  select * into v_game from public.games g where g.id = p_game_id for update;
  if v_game.status <> 'running' then
    raise exception 'La partie n''est pas en cours';
  end if;
  -- Temps du tour écoulé, mais révélation pas encore traitée (5 s au plus)
  if v_game.round_ends_at <= now() then
    raise exception 'Le tour se termine : réessaie dans quelques secondes';
  end if;

  select * into v_player
  from public.players p
  where p.game_id = p_game_id and p.user_id = v_uid;

  select c.cost, c.duration_rounds into v_cout, v_duree
  from private.ability_catalog() c
  where c.team = v_player.team and c.ability = p_ability;
  if not found then
    raise exception 'Cette capacité n''est pas disponible pour ton équipe';
  end if;

  -- Recharge : utilisée au tour N, de nouveau disponible au tour N + 3
  select max(u.round_no) into v_dernier
  from public.ability_uses u
  where u.player_id = v_player.id
    and u.team = v_player.team
    and u.ability = p_ability;
  if v_dernier is not null and v_game.current_round < v_dernier + 3 then
    raise exception 'Capacité en recharge : disponible au tour %', v_dernier + 3;
  end if;

  -- ---------- NOUVEAU : fausse position, vérifiée AVANT le paiement ----------
  if p_ability = 'fake_position' then
    if p_lat is null or p_lng is null then
      raise exception 'Choisis un point sur la carte';
    end if;
    if p_lat not between -90 and 90 or p_lng not between -180 and 180 then
      raise exception 'Coordonnées invalides';
    end if;

    -- La position est envoyée toutes les 15 s : au-delà d'une minute de
    -- silence, on ne sait plus vraiment où est le joueur
    select pos.location into v_vraie
    from public.positions pos
    where pos.player_id = v_player.id
      and pos.recorded_at > now() - interval '1 minute'
    order by pos.recorded_at desc
    limit 1;
    if not found then
      raise exception 'Ta position n''est pas à jour : attends qu''elle soit envoyée, puis réessaie';
    end if;

    v_distance := extensions.st_distance(
      v_vraie,
      extensions.st_setsrid(extensions.st_makepoint(p_lng, p_lat), 4326)::extensions.geography
    );
    if v_distance > 175 then
      raise exception 'Point trop loin : % m (maximum 175 m)', ceil(v_distance);
    end if;

    v_params := jsonb_build_object('lat', p_lat, 'lng', p_lng);
  end if;

  -- Paiement : la condition sur les points est vérifiée dans le même ordre
  -- SQL que le retrait, le solde ne peut donc pas devenir négatif
  update public.players p
  set points = p.points - v_cout
  where p.id = v_player.id and p.points >= v_cout;
  if not found then
    raise exception 'Pas assez de points (il en faut %)', v_cout;
  end if;

  insert into public.ability_uses
    (game_id, player_id, team, ability, cost, round_no, active_until_round, params)
  values
    (p_game_id, v_player.id, v_player.team, p_ability, v_cout,
     v_game.current_round, v_game.current_round + v_duree - 1, v_params);
end;
$$;

-- Une fonction recréée après un « drop » perd ses droits : on les redonne
revoke execute on function
  public.use_ability(uuid, public.ability, double precision, double precision) from public, anon;
grant execute on function
  public.use_ability(uuid, public.ability, double precision, double precision) to authenticated;

-- ---------------------------------------------------------------------
-- 3. insert_reveals : identique à la migration 13, plus la fausse
--    position (marquée « NOUVEAU »)
-- ---------------------------------------------------------------------
create or replace function private.insert_reveals(
  p_game_id  uuid,
  p_round_no int,
  p_kind     public.reveal_kind,
  p_team     public.team default null
)
returns void
language sql
security definer
set search_path = ''
as $$
  with dernieres as (
    -- Dernière position (moins de 5 min) de chaque joueur
    select distinct on (p.id) p.id, p.team, pos.location
    from public.players p
    join public.positions pos on pos.player_id = p.id
    where p.game_id = p_game_id
      and p.team is not null
      and (p_team is null or p.team = p_team)
      and pos.recorded_at > now() - interval '5 minutes'
    order by p.id, pos.recorded_at desc
  ),
  effets as (
    -- Capacités actives de chaque joueur pendant ce tour
    select
      d.*,
      exists (
        select 1 from public.ability_uses u
        where u.player_id = d.id and u.team = d.team and u.ability = 'invisibility'
          and p_round_no between u.round_no and u.active_until_round
      ) as invisible,
      exists (
        select 1 from public.ability_uses u
        where u.player_id = d.id and u.team = d.team and u.ability = 'blur'
          and p_round_no between u.round_no and u.active_until_round
      ) as flou,
      -- NOUVEAU : le point choisi (null si pas de fausse position active)
      (
        select extensions.st_setsrid(
                 extensions.st_makepoint((u.params->>'lng')::float8, (u.params->>'lat')::float8), 4326
               )::extensions.geography
        from public.ability_uses u
        where u.player_id = d.id and u.team = d.team and u.ability = 'fake_position'
          and p_round_no between u.round_no and u.active_until_round
        order by u.id desc
        limit 1
      ) as faux_point
    from dernieres d
  )
  insert into public.reveals (game_id, round_no, player_id, team, location, kind)
  select
    p_game_id, p_round_no, e.id, e.team,
    case
      -- NOUVEAU : la fausse position passe avant le flou, sans être décalée
      when e.faux_point is not null then e.faux_point
      -- Flou : un point au hasard dans un cercle de 80 m de rayon
      when e.flou then
        extensions.st_project(e.location, 80 * sqrt(random()), 2 * pi() * random())
      else e.location
    end,
    p_kind
  from effets e
  where not e.invisible;  -- invisible : aucune ligne, donc rien à montrer
$$;
