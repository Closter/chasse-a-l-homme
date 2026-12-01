-- =====================================================================
-- Migration 17 : mode test (panneau admin pour changer les points)
--   - games.test_mode : choisi par le créateur dans le lobby, puis
--     verrouillé au lancement ;
--   - set_test_mode    : active ou désactive ce mode ;
--   - admin_set_points : change les points d'un joueur, SEULEMENT dans
--     une partie de test, et seulement par son créateur.
-- Cacher le panneau dans l'application ne suffirait pas : quelqu'un
-- pourrait appeler la fonction directement. C'est donc le serveur qui
-- vérifie que la partie est bien une partie de test.
-- =====================================================================

-- ---------------------------------------------------------------------
-- 1. Le réglage : désactivé par défaut, y compris pour les parties qui
--    existent déjà. Tous les joueurs de la partie peuvent le lire, pour
--    que l'application les prévienne que c'est une partie de test.
-- ---------------------------------------------------------------------
alter table public.games add column test_mode boolean not null default false;

-- ---------------------------------------------------------------------
-- 2. set_test_mode : réservé au créateur, seulement dans le lobby
--    (verifier_createur_lobby vérifie les deux). Après le lancement, il
--    est donc impossible de transformer une vraie partie en partie de test.
-- ---------------------------------------------------------------------
create or replace function public.set_test_mode(p_game_id uuid, p_active boolean)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform private.verifier_createur_lobby(p_game_id);
  if p_active is null then
    raise exception 'Valeur manquante';
  end if;

  update public.games set test_mode = p_active where id = p_game_id;
end;
$$;

-- ---------------------------------------------------------------------
-- 3. admin_set_points : remplace le solde d'un joueur (0 à 1 000 points)
-- ---------------------------------------------------------------------
create or replace function public.admin_set_points(
  p_game_id   uuid,
  p_player_id uuid,
  p_points    int
)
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

  -- Même verrou que use_ability et end_rounds : les points ne changent pas
  -- au milieu d'une activation ou d'une fin de tour
  select * into v_game from public.games g where g.id = p_game_id for update;
  if not found then
    raise exception 'Partie introuvable';
  end if;
  if v_game.host_user_id <> auth.uid() then
    raise exception 'Seul le créateur peut changer les points';
  end if;
  if not v_game.test_mode then
    raise exception 'Ce n''est pas une partie de test';
  end if;
  if v_game.status <> 'running' then
    raise exception 'La partie n''est pas en cours';
  end if;
  if p_points is null or p_points not between 0 and 1000 then
    raise exception 'Points : entre 0 et 1 000';
  end if;

  update public.players p
  set points = p_points
  where p.id = p_player_id
    and p.game_id = p_game_id;  -- jamais un joueur d'une autre partie
  if not found then
    raise exception 'Ce joueur ne fait pas partie de la partie';
  end if;
end;
$$;

-- ---------------------------------------------------------------------
-- 4. Droits : joueurs connectés seulement (les fonctions vérifient
--    ensuite que c'est bien le créateur)
-- ---------------------------------------------------------------------
revoke execute on function public.set_test_mode(uuid, boolean)       from public, anon;
revoke execute on function public.admin_set_points(uuid, uuid, int)  from public, anon;
grant  execute on function public.set_test_mode(uuid, boolean)       to authenticated;
grant  execute on function public.admin_set_points(uuid, uuid, int)  to authenticated;
