-- =====================================================================
-- Migration 19 : points cachés aux adversaires
--   - la colonne players.points n'est plus lisible directement ;
--   - game_players renvoie la liste des joueurs, avec les points de moi
--     et de mes coéquipiers seulement (null pour les autres) ;
--   - exceptions : le créateur d'une partie de test voit tout (panneau
--     🧪 Admin), et tout le monde voit tout une fois la partie finie
--     (classement) ;
--   - au passage : retrait des droits TRUNCATE / REFERENCES / TRIGGER
--     donnés par défaut sur deux tables (TRUNCATE vide une table sans
--     passer par les règles RLS).
-- =====================================================================

-- ---------------------------------------------------------------------
-- 1. players : lecture de toutes les colonnes SAUF points
-- ---------------------------------------------------------------------
revoke select on public.players from authenticated;
revoke select (points) on public.players from authenticated;
grant select (id, game_id, user_id, name, team, captured_at, joined_at)
  on public.players to authenticated;

-- ---------------------------------------------------------------------
-- 2. game_players : la liste des joueurs, points filtrés
-- ---------------------------------------------------------------------
create or replace function public.game_players(p_game_id uuid)
returns table (
  id     uuid,
  name   text,
  team   public.team,
  points int  -- null quand je n'ai pas le droit de le voir
)
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_uid   uuid := auth.uid();
  v_game  public.games%rowtype;
  v_moi   public.players%rowtype;
  v_tout  boolean;  -- vrai quand je peux voir tous les points
begin
  if v_uid is null then
    raise exception 'Connexion requise';
  end if;
  if not private.is_member(p_game_id) then
    raise exception 'Tu ne fais pas partie de cette partie';
  end if;

  select * into v_game from public.games g where g.id = p_game_id;
  select * into v_moi from public.players p
  where p.game_id = p_game_id and p.user_id = v_uid;

  v_tout := v_game.status = 'finished'
         or (v_game.test_mode and v_game.host_user_id = v_uid);

  return query
  select p.id, p.name, p.team,
         case
           when v_tout
             or p.id = v_moi.id
             or p.team = v_moi.team  -- mes coéquipiers (équipe actuelle)
           then p.points
         end
  from public.players p
  where p.game_id = p_game_id
  order by p.joined_at;
end;
$$;

revoke execute on function public.game_players(uuid) from public, anon;
grant  execute on function public.game_players(uuid) to authenticated;

-- ---------------------------------------------------------------------
-- 3. Droits en trop sur les tables : seuls la lecture (SELECT) et les
--    fonctions du jeu doivent servir. TRUNCATE ignore la RLS.
-- ---------------------------------------------------------------------
revoke truncate, references, trigger on all tables in schema public from anon, authenticated;
alter default privileges in schema public
  revoke truncate, references, trigger on tables from anon, authenticated;
