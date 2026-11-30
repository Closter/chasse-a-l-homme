-- =====================================================================
-- Migration 12 : capacités, 1re partie
--   - la base commune : catalogue (coûts, durées), activation, recharge ;
--   - invisibilité (les deux équipes) et position floue (survivants).
-- Les autres capacités s'ajouteront au catalogue plus tard.
-- =====================================================================

-- ---------------------------------------------------------------------
-- 1. L'équipe du joueur au moment de l'activation. Un survivant attrapé
--    devient chasseur : ses capacités de survivant ne comptent plus
--    (ni leur effet, ni leur recharge).
-- ---------------------------------------------------------------------
alter table public.ability_uses add column team public.team not null;

-- ---------------------------------------------------------------------
-- 2. Le catalogue : le SEUL endroit où sont écrits les coûts et les durées.
--    duration_rounds = nombre de révélations concernées, en comptant
--    celle de la fin du tour en cours.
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
    ('survivor'::public.team, 'blur'::public.ability,         10, 3),
    ('survivor'::public.team, 'invisibility'::public.ability, 25, 1),
    ('hunter'::public.team,   'invisibility'::public.ability, 20, 1);
$$;

-- ---------------------------------------------------------------------
-- 3. use_ability : activer une capacité
-- ---------------------------------------------------------------------
create or replace function public.use_ability(p_game_id uuid, p_ability public.ability)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid     uuid := auth.uid();
  v_game    public.games%rowtype;
  v_player  public.players%rowtype;
  v_cout    int;
  v_duree   int;
  v_dernier int;  -- tour de la dernière utilisation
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

  -- Paiement : la condition sur les points est vérifiée dans le même ordre
  -- SQL que le retrait, le solde ne peut donc pas devenir négatif
  update public.players p
  set points = p.points - v_cout
  where p.id = v_player.id and p.points >= v_cout;
  if not found then
    raise exception 'Pas assez de points (il en faut %)', v_cout;
  end if;

  insert into public.ability_uses
    (game_id, player_id, team, ability, cost, round_no, active_until_round)
  values
    (p_game_id, v_player.id, v_player.team, p_ability, v_cout,
     v_game.current_round, v_game.current_round + v_duree - 1);
end;
$$;

-- ---------------------------------------------------------------------
-- 4. my_abilities : les capacités de mon équipe, pour l'écran « ⚡ »
--   - recharge_rounds : tours à attendre avant de pouvoir la réutiliser
--   - active_rounds   : révélations encore concernées (0 = inactive)
-- ---------------------------------------------------------------------
create or replace function public.my_abilities(p_game_id uuid)
returns table (
  ability         public.ability,
  cost            int,
  recharge_rounds int,
  active_rounds   int
)
language sql
stable
security definer
set search_path = ''
as $$
  select
    c.ability,
    c.cost,
    greatest(0, coalesce(max(u.round_no) + 3 - g.current_round, 0)),
    greatest(0, coalesce(max(u.active_until_round) + 1 - g.current_round, 0))
  from public.players moi
  join public.games g on g.id = moi.game_id
  join private.ability_catalog() c on c.team = moi.team
  left join public.ability_uses u
    on u.player_id = moi.id and u.team = moi.team and u.ability = c.ability
  where moi.game_id = p_game_id
    and moi.user_id = auth.uid()
    and g.status = 'running'
  group by c.ability, c.cost, g.current_round
  order by c.cost, c.ability;
$$;

-- ---------------------------------------------------------------------
-- 5. insert_reveals : enregistre les positions révélées, APRÈS capacités.
--    À part de end_rounds, car la révélation générale s'en servira aussi.
--    p_team : seulement cette équipe (null = les deux).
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
      ) as flou
    from dernieres d
  )
  insert into public.reveals (game_id, round_no, player_id, team, location, kind)
  select
    p_game_id, p_round_no, e.id, e.team,
    case when e.flou then
      -- Un point au hasard dans un cercle de 40 m : st_project part de la
      -- vraie position, avec une distance (m) et une direction (radians).
      -- sqrt(random()) répartit les points sur tout le disque ; avec
      -- random() seul, ils seraient trop souvent près du centre.
      extensions.st_project(e.location, 40 * sqrt(random()), 2 * pi() * random())
    else e.location end,
    p_kind
  from effets e
  where not e.invisible;  -- invisible : aucune ligne, donc rien à montrer
$$;

-- ---------------------------------------------------------------------
-- 6. end_rounds : identique à la migration 10, sauf les révélations, qui
--    passent par insert_reveals (marqué « NOUVEAU »)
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
    -- 1. NOUVEAU : révélations, en tenant compte des capacités
    perform private.insert_reveals(v_game.id, v_game.current_round, 'round');

    -- 2. Points : +2 par tour pour chaque chasseur
    update public.players p
    set points = p.points + 2
    where p.game_id = v_game.id and p.team = 'hunter';

    -- +10 par zone capturée, pour les joueurs encore survivants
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
-- 7. Droits : seules use_ability et my_abilities sont appelables
-- ---------------------------------------------------------------------
revoke execute on function private.ability_catalog() from public, anon, authenticated;
revoke execute on function private.insert_reveals(uuid, int, public.reveal_kind, public.team)
  from public, anon, authenticated;
revoke execute on function private.end_rounds() from public, anon, authenticated;

revoke execute on function public.use_ability(uuid, public.ability) from public, anon;
revoke execute on function public.my_abilities(uuid)                from public, anon;
grant  execute on function public.use_ability(uuid, public.ability) to authenticated;
grant  execute on function public.my_abilities(uuid)                to authenticated;
