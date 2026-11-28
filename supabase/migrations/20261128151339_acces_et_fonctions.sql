-- =====================================================================
-- Migration 2 : règles d'accès (RLS) + premières fonctions serveur
--   - create_game   : créer une partie (génère le code à 6 caractères)
--   - join_game     : rejoindre une partie avec un pseudo
--   - send_position : envoyer sa position GPS
-- Les téléphones n'écrivent JAMAIS directement dans les tables : ils
-- appellent ces fonctions, qui vérifient tout avant d'écrire.
-- =====================================================================

-- ---------------------------------------------------------------------
-- Schéma « private » : fonctions utilitaires pour les règles d'accès.
-- Il n'est pas exposé par l'API : les téléphones ne peuvent pas les
-- appeler directement, seules les règles RLS s'en servent.
-- ---------------------------------------------------------------------
create schema if not exists private;
grant usage on schema private to authenticated;

-- Est-ce que l'utilisateur connecté joue dans cette partie ?
-- « security definer » : la fonction lit la table players avec les droits
-- de son créateur, ce qui évite une boucle infinie (la règle de players
-- appellerait la règle de players…).
create or replace function private.is_member(p_game_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.players p
    where p.game_id = p_game_id and p.user_id = (select auth.uid())
  );
$$;

-- Dans quelle équipe est l'utilisateur connecté, dans cette partie ?
create or replace function private.my_team(p_game_id uuid)
returns public.team
language sql
stable
security definer
set search_path = ''
as $$
  select p.team from public.players p
  where p.game_id = p_game_id and p.user_id = (select auth.uid());
$$;

revoke execute on function private.is_member(uuid) from public, anon;
revoke execute on function private.my_team(uuid)   from public, anon;
grant  execute on function private.is_member(uuid) to authenticated;
grant  execute on function private.my_team(uuid)   to authenticated;

-- ---------------------------------------------------------------------
-- Règles d'accès en LECTURE (aucune règle d'écriture : tout passe par
-- les fonctions serveur). « to authenticated » inclut les joueurs
-- connectés en anonyme.
-- ---------------------------------------------------------------------

-- games : on voit les parties dont on fait partie
create policy "Membres : voir la partie"
  on public.games for select to authenticated
  using (private.is_member(id));

-- players : on voit les joueurs de ses parties (pseudo, équipe, points)
create policy "Membres : voir les joueurs de la partie"
  on public.players for select to authenticated
  using (private.is_member(game_id));

-- player_secrets : on ne voit QUE son propre secret de QR code
create policy "Joueur : voir son propre secret"
  on public.player_secrets for select to authenticated
  using (exists (
    select 1 from public.players p
    where p.id = player_id and p.user_id = (select auth.uid())
  ));

-- zones : visibles par tous les joueurs de la partie
create policy "Membres : voir les zones"
  on public.zones for select to authenticated
  using (private.is_member(game_id));

-- captures : visibles par tous les joueurs de la partie
create policy "Membres : voir les captures"
  on public.captures for select to authenticated
  using (private.is_member(game_id));

-- reveals : seulement les révélations de l'équipe ADVERSE
create policy "Membres : voir les révélations adverses"
  on public.reveals for select to authenticated
  using (private.is_member(game_id) and team <> private.my_team(game_id));

-- ability_uses : on ne voit que ses propres capacités
create policy "Joueur : voir ses capacités"
  on public.ability_uses for select to authenticated
  using (exists (
    select 1 from public.players p
    where p.id = player_id and p.user_id = (select auth.uid())
  ));

-- Volontairement SANS règle (donc inaccessibles aux téléphones) :
--   positions     : seul le serveur les lit
--   zone_presence : chrono interne du serveur
--   messages      : règles ajoutées avec l'étape « messages privés »

-- ---------------------------------------------------------------------
-- create_game : créer une partie. Le créateur y entre comme 1er joueur.
-- Renvoie { game_id, code, player_id }.
-- ---------------------------------------------------------------------
create or replace function public.create_game(p_name text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid       uuid := auth.uid();
  v_name      text := btrim(p_name);
  -- sans 0/O ni 1/I, qu'on confond facilement à l'oral ou à l'écran
  v_alphabet  constant text := 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  v_code      text;
  v_game_id   uuid;
  v_player_id uuid;
begin
  if v_uid is null then
    raise exception 'Connexion requise';
  end if;
  if v_name is null or char_length(v_name) not between 1 and 20 then
    raise exception 'Le pseudo doit faire entre 1 et 20 caractères';
  end if;

  -- Tirer un code au hasard jusqu'à en trouver un libre
  loop
    v_code := '';
    for i in 1..6 loop
      v_code := v_code || substr(v_alphabet, 1 + floor(random() * length(v_alphabet))::int, 1);
    end loop;
    exit when not exists (select 1 from public.games g where g.code = v_code);
  end loop;

  insert into public.games (code, host_user_id)
  values (v_code, v_uid)
  returning id into v_game_id;

  insert into public.players (game_id, user_id, name)
  values (v_game_id, v_uid, v_name)
  returning id into v_player_id;

  insert into public.player_secrets (player_id) values (v_player_id);

  return jsonb_build_object('game_id', v_game_id, 'code', v_code, 'player_id', v_player_id);
end;
$$;

-- ---------------------------------------------------------------------
-- join_game : rejoindre une partie (encore dans le lobby) avec un pseudo.
-- Si on y est déjà (appli redémarrée), renvoie simplement sa fiche.
-- Renvoie { game_id, code, player_id }.
-- ---------------------------------------------------------------------
create or replace function public.join_game(p_code text, p_name text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid       uuid := auth.uid();
  v_name      text := btrim(p_name);
  v_game      public.games%rowtype;
  v_player_id uuid;
begin
  if v_uid is null then
    raise exception 'Connexion requise';
  end if;

  select * into v_game from public.games g where g.code = upper(btrim(p_code));
  if not found then
    raise exception 'Aucune partie avec ce code';
  end if;

  -- Déjà inscrit ? On renvoie sa fiche.
  select p.id into v_player_id
  from public.players p
  where p.game_id = v_game.id and p.user_id = v_uid;
  if found then
    return jsonb_build_object('game_id', v_game.id, 'code', v_game.code, 'player_id', v_player_id);
  end if;

  if v_game.status <> 'lobby' then
    raise exception 'La partie a déjà commencé';
  end if;
  if v_name is null or char_length(v_name) not between 1 and 20 then
    raise exception 'Le pseudo doit faire entre 1 et 20 caractères';
  end if;

  begin
    insert into public.players (game_id, user_id, name)
    values (v_game.id, v_uid, v_name)
    returning id into v_player_id;
  exception when unique_violation then
    raise exception 'Ce pseudo est déjà pris dans cette partie';
  end;

  insert into public.player_secrets (player_id) values (v_player_id);

  return jsonb_build_object('game_id', v_game.id, 'code', v_game.code, 'player_id', v_player_id);
end;
$$;

-- ---------------------------------------------------------------------
-- send_position : enregistrer une position GPS du joueur connecté.
-- L'heure enregistrée est celle du serveur. Les envois trop rapprochés
-- (moins de 3 s) sont ignorés, pour éviter de remplir la base.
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

  insert into public.positions (game_id, player_id, location, accuracy_m)
  values (
    p_game_id,
    v_player_id,
    extensions.st_setsrid(extensions.st_makepoint(p_lng, p_lat), 4326)::extensions.geography,
    p_accuracy_m
  );
end;
$$;

-- ---------------------------------------------------------------------
-- Droits d'appel : seulement les joueurs connectés (y compris anonymes),
-- pas les visiteurs non connectés.
-- ---------------------------------------------------------------------
revoke execute on function public.create_game(text)                                   from public, anon;
revoke execute on function public.join_game(text, text)                               from public, anon;
revoke execute on function public.send_position(uuid, double precision, double precision, real) from public, anon;
grant  execute on function public.create_game(text)                                   to authenticated;
grant  execute on function public.join_game(text, text)                               to authenticated;
grant  execute on function public.send_position(uuid, double precision, double precision, real) to authenticated;
