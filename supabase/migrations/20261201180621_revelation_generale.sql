-- =====================================================================
-- Migration 16 : Révélation générale (chasseurs, 30 points)
--   - 15 s après l'activation, les survivants sont révélés (après leurs
--     capacités), en dehors du rythme des tours ;
--   - une seule fois par tour, pour toute l'équipe ;
--   - la tâche pg_cron existante la traite, juste avant la fin de tour.
-- =====================================================================

-- ---------------------------------------------------------------------
-- 1. L'heure de la révélation générale en attente (vide = aucune).
--    Les joueurs de la partie peuvent la lire, pour le compte à rebours.
--    Elle ne dit pas qui l'a activée.
-- ---------------------------------------------------------------------
alter table public.games add column general_reveal_at timestamptz;

-- ---------------------------------------------------------------------
-- 2. Le catalogue, avec une ligne en plus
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
    ('survivor'::public.team, 'blur'::public.ability,           10, 3),
    ('survivor'::public.team, 'extend_round'::public.ability,   15, 1),
    ('survivor'::public.team, 'fake_position'::public.ability,  20, 1),
    ('survivor'::public.team, 'invisibility'::public.ability,   25, 1),
    ('hunter'::public.team,   'fake_position'::public.ability,  15, 1),
    ('hunter'::public.team,   'invisibility'::public.ability,   20, 1),
    ('hunter'::public.team,   'general_reveal'::public.ability, 30, 1);
$$;

-- ---------------------------------------------------------------------
-- 3. use_ability : identique à la migration 15, plus les parties
--    marquées « NOUVEAU » (mêmes paramètres, donc droits gardés)
-- ---------------------------------------------------------------------
create or replace function public.use_ability(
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
  -- l'activation, et deux activations passent l'une après l'autre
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

  -- ---------- Capacités limitées à une fois par tour et par équipe ----------
  -- On cherche dans toute la partie, pas seulement chez ce joueur : la
  -- limite tient même si celui qui a prolongé le tour est attrapé ensuite.
  -- Grâce au verrou, deux joueurs ne peuvent pas passer en même temps.
  -- (NOUVEAU : la révélation générale suit la même règle)
  if p_ability in ('extend_round', 'general_reveal') and exists (
    select 1 from public.ability_uses u
    where u.game_id = p_game_id
      and u.ability = p_ability
      and u.round_no = v_game.current_round
  ) then
    if p_ability = 'extend_round' then
      raise exception 'Ce tour a déjà été prolongé';
    else
      raise exception 'La révélation générale a déjà été utilisée pendant ce tour';
    end if;
  end if;

  -- ---------- NOUVEAU : vérifications de la révélation générale ----------
  if p_ability = 'general_reveal' then
    -- Activée à la fin du tour précédent, une autre peut encore être en attente
    if v_game.general_reveal_at is not null then
      raise exception 'Une révélation générale est déjà en cours';
    end if;
    -- Dernier tour, et moins de 15 s restantes : la partie serait finie avant
    -- la révélation. On refuse, pour ne pas faire payer 30 points pour rien.
    -- (5 s de marge : la fin de tour est traitée avec 5 s de retard au plus)
    if v_game.ends_at <= v_game.round_ends_at + interval '5 seconds'
       and now() + interval '15 seconds' > v_game.round_ends_at then
      raise exception 'Trop tard : la partie se termine avant la révélation';
    end if;
  end if;

  -- ---------- Fausse position, vérifiée AVANT le paiement ----------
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

  -- ---------- L'effet du tour prolongé ----------
  -- Seule la fin du tour est repoussée. end_rounds calcule le tour suivant
  -- à partir de cette heure : il gardera donc sa durée normale.
  if p_ability = 'extend_round' then
    update public.games g
    set round_ends_at = g.round_ends_at + interval '30 seconds'
    where g.id = p_game_id;
  end if;

  -- ---------- NOUVEAU : la révélation générale est programmée ----------
  if p_ability = 'general_reveal' then
    update public.games g
    set general_reveal_at = now() + interval '15 seconds'
    where g.id = p_game_id;
  end if;
end;
$$;

-- ---------------------------------------------------------------------
-- 4. general_reveals : fait les révélations générales arrivées à l'heure.
--    Dans le schéma private : seul pg_cron l'appelle.
--    Renvoie le nombre de parties traitées (utile pour les tests).
-- ---------------------------------------------------------------------
create or replace function private.general_reveals()
returns int
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_game record;
  v_nb   int := 0;
begin
  for v_game in
    select * from public.games g
    where g.status = 'running' and g.general_reveal_at <= now()
    for update skip locked
  loop
    -- Les survivants seulement, avec les capacités actives MAINTENANT
    perform private.insert_reveals(v_game.id, v_game.current_round, 'general', 'survivor');

    update public.games g
    set general_reveal_at = null
    where g.id = v_game.id;

    v_nb := v_nb + 1;
  end loop;

  return v_nb;
end;
$$;

revoke execute on function private.general_reveals() from public, anon, authenticated;

-- ---------------------------------------------------------------------
-- 5. La tâche planifiée : même nom, donc elle est remplacée (pas ajoutée).
--    Une seule tâche pour les deux, dans cet ordre : si elles arrivent en
--    même temps, la révélation générale compte encore pour le tour en cours.
-- ---------------------------------------------------------------------
select cron.schedule(
  'fin-de-tour',
  '5 seconds',
  $job$select private.general_reveals(); select private.end_rounds();$job$
);

-- ---------------------------------------------------------------------
-- 6. latest_reveals : identique à la migration 6, avec « r.id desc » en
--    plus. Deux révélations faites dans la même tâche ont exactement la
--    même heure : on prend alors la dernière enregistrée.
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
  order by r.player_id, r.created_at desc, r.id desc;
$$;
