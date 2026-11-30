-- =====================================================================
-- Migration 13 : la position floue passe de 40 m à 80 m maximum
-- insert_reveals est identique à la migration 12, sauf ce rayon
-- (marqué « NOUVEAU »). « create or replace » garde les droits existants.
-- =====================================================================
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
      ) as flou
    from dernieres d
  )
  insert into public.reveals (game_id, round_no, player_id, team, location, kind)
  select
    p_game_id, p_round_no, e.id, e.team,
    case when e.flou then
      -- NOUVEAU : un point au hasard dans un cercle de 80 m (40 m avant).
      -- st_project part de la vraie position, avec une distance (m) et une
      -- direction (radians). sqrt(random()) répartit les points sur tout le
      -- disque ; avec random() seul, ils seraient trop souvent au centre.
      extensions.st_project(e.location, 80 * sqrt(random()), 2 * pi() * random())
    else e.location end,
    p_kind
  from effets e
  where not e.invisible;  -- invisible : aucune ligne, donc rien à montrer
$$;
