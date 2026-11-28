-- =====================================================================
-- Migration 6 : fin de tour automatique + lecture des révélations
--   - private.end_rounds() : traite toutes les parties dont le tour est
--     terminé (révélations, points, tour suivant ou fin de partie)
--   - pg_cron l'appelle toutes les 5 secondes
--   - public.latest_reveals() : dernière révélation de chaque adversaire,
--     avec latitude/longitude lisibles par l'application
-- =====================================================================

-- ---------------------------------------------------------------------
-- pg_cron : planificateur de tâches intégré à Postgres
-- ---------------------------------------------------------------------
create extension if not exists pg_cron with schema pg_catalog;

-- ---------------------------------------------------------------------
-- end_rounds : la fin de tour. Dans le schéma private : les téléphones
-- ne peuvent pas l'appeler, seul pg_cron le fait.
-- Renvoie le nombre de parties traitées (utile pour les tests).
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
  -- « for update skip locked » : si un traitement précédent est encore en
  -- cours sur une partie, on la saute au lieu de la traiter deux fois
  for v_game in
    select * from public.games g
    where g.status = 'running' and g.round_ends_at <= now()
    for update skip locked
  loop
    -- 1. Révélations : la dernière position (moins de 5 min) de chaque
    --    joueur. La règle RLS de reveals ne les montre qu'à l'équipe adverse.
    --    (Les capacités invisibilité / fausse position / floue viendront ici.)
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
    --    (les points des zones viendront avec l'étape « Zones »)
    update public.players p
    set points = p.points + 2
    where p.game_id = v_game.id and p.team = 'hunter';

    -- 3. Fin de partie, ou tour suivant
    if v_game.ends_at <= now() then
      update public.games g
      set status        = 'finished',
          round_ends_at = null,
          -- temps écoulé : les survivants gagnent s'il en reste
          winner = case when exists (
                     select 1 from public.players p
                     where p.game_id = v_game.id and p.team = 'survivor'
                   ) then 'survivor'::public.team else 'hunter'::public.team end
      where g.id = v_game.id;
    else
      -- On garde le rythme (fin précédente + durée), sauf si on a pris du
      -- retard (serveur en pause…) : on repart alors de maintenant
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

revoke execute on function private.end_rounds() from public, anon, authenticated;

-- ---------------------------------------------------------------------
-- Tâche planifiée : toutes les 5 secondes
-- (cron.schedule avec un nom : relancer la migration met la tâche à jour)
-- ---------------------------------------------------------------------
select cron.schedule('fin-de-tour', '5 seconds', $job$select private.end_rounds()$job$);

-- ---------------------------------------------------------------------
-- latest_reveals : pour chaque joueur adverse, sa DERNIÈRE révélation.
-- « security invoker » (par défaut) : la fonction s'exécute avec les
-- droits du joueur, donc la règle RLS de reveals s'applique (on ne voit
-- que l'équipe adverse, et seulement dans ses propres parties).
-- ---------------------------------------------------------------------
create or replace function public.latest_reveals(p_game_id uuid)
returns table (
  player_id   uuid,
  name        text,
  team        public.team,
  round_no    int,
  kind        public.reveal_kind,
  lat         double precision,
  lng         double precision,
  revealed_at timestamptz
)
language sql
stable
set search_path = ''
as $$
  select distinct on (r.player_id)
    r.player_id,
    p.name,
    r.team,
    r.round_no,
    r.kind,
    extensions.st_y(r.location::extensions.geometry),
    extensions.st_x(r.location::extensions.geometry),
    r.created_at
  from public.reveals r
  join public.players p on p.id = r.player_id
  where r.game_id = p_game_id
  order by r.player_id, r.created_at desc;
$$;

revoke execute on function public.latest_reveals(uuid) from public, anon;
grant  execute on function public.latest_reveals(uuid) to authenticated;
