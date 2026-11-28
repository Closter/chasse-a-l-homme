-- =====================================================================
-- Migration 4 : positions visibles en direct
-- La table positions reste fermée. Cette fonction renvoie, pour le joueur
-- connecté, la DERNIÈRE position de chaque joueur qu'il a le droit de
-- voir en direct (règle « Qui voit qui ») :
--   - partie en lobby   : tous les autres joueurs ;
--   - partie en cours   : seulement ses coéquipiers ;
--   - partie terminée   : personne.
-- L'équipe adverse ne passe JAMAIS par ici : elle ne se voit qu'avec les
-- révélations (table reveals).
-- Les positions de plus de 5 minutes sont ignorées (joueur déconnecté).
-- =====================================================================

create or replace function public.visible_positions(p_game_id uuid)
returns table (
  player_id   uuid,
  name        text,
  team        public.team,
  lat         double precision,
  lng         double precision,
  accuracy_m  real,
  recorded_at timestamptz
)
language sql
stable
security definer
set search_path = ''
as $$
  with moi as (
    -- le joueur connecté dans cette partie (aucune ligne s'il n'y joue pas)
    select p.id, p.team
    from public.players p
    where p.game_id = p_game_id and p.user_id = (select auth.uid())
  ),
  partie as (
    select g.status from public.games g where g.id = p_game_id
  )
  -- « distinct on » + « order by … recorded_at desc » : une seule ligne
  -- par joueur, la plus récente
  select distinct on (pl.id)
    pl.id,
    pl.name,
    pl.team,
    extensions.st_y(pos.location::extensions.geometry),  -- latitude
    extensions.st_x(pos.location::extensions.geometry),  -- longitude
    pos.accuracy_m,
    pos.recorded_at
  from public.players pl
  join public.positions pos on pos.player_id = pl.id
  cross join moi
  cross join partie
  where pl.game_id = p_game_id
    and pl.id <> moi.id                      -- pas soi-même (affiché localement)
    and (
      partie.status = 'lobby'
      or (partie.status = 'running' and pl.team = moi.team)
    )
    and pos.recorded_at > now() - interval '5 minutes'
  order by pl.id, pos.recorded_at desc;
$$;

revoke execute on function public.visible_positions(uuid) from public, anon;
grant  execute on function public.visible_positions(uuid) to authenticated;
