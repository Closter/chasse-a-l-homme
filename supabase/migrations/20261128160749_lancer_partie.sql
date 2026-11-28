-- =====================================================================
-- Migration 5 : lancer la partie (start_game)
-- Réservé au créateur, seulement dans le lobby, avec au moins 2 joueurs.
-- Deux façons d'attribuer les équipes :
--   - p_hunter_ids rempli : le créateur a choisi les chasseurs ;
--   - p_hunter_ids vide   : tirage au sort de games.hunter_count chasseurs.
-- Il reste toujours au moins un survivant.
-- La partie passe à « running » et le tour 1 commence.
-- =====================================================================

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

revoke execute on function public.start_game(uuid, uuid[]) from public, anon;
grant  execute on function public.start_game(uuid, uuid[]) to authenticated;
