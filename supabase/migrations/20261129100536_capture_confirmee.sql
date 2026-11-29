-- =====================================================================
-- Migration 8 : capture d'un survivant par confirmation
--   - table capture_claims : les demandes « J'ai attrapé X »
--   - claim_capture  : le chasseur déclare une capture
--   - answer_capture : le survivant confirme ou conteste
-- Règles (CLAUDE.md, « Capture d'un survivant ») :
--   - une seule demande en attente par survivant ;
--   - un chasseur : une demande toutes les 10 s au maximum ;
--   - une demande sans réponse expire au bout de 60 s ;
--   - confirmation : le survivant passe chasseur (points remis à 0),
--     +20 points au chasseur, fin de partie s'il ne reste personne.
-- =====================================================================

create type public.claim_status as enum ('pending', 'confirmed', 'refused', 'expired');

create table public.capture_claims (
  id          bigint generated always as identity primary key,
  game_id     uuid not null references public.games (id) on delete cascade,
  hunter_id   uuid not null references public.players (id) on delete cascade,
  survivor_id uuid not null references public.players (id) on delete cascade,
  status      public.claim_status not null default 'pending',
  created_at  timestamptz not null default now(),
  answered_at timestamptz
);
create index capture_claims_survivor_idx on public.capture_claims (survivor_id, status);
create index capture_claims_hunter_idx   on public.capture_claims (hunter_id, created_at desc);

-- Lecture : seulement les demandes où l'on est le chasseur ou le survivant
alter table public.capture_claims enable row level security;
grant select on public.capture_claims to authenticated;
create policy "Concernés : voir leurs demandes de capture"
  on public.capture_claims for select to authenticated
  using (exists (
    select 1 from public.players p
    where p.user_id = (select auth.uid())
      and (p.id = hunter_id or p.id = survivor_id)
  ));

-- ---------------------------------------------------------------------
-- claim_capture : « J'ai attrapé ce survivant »
-- ---------------------------------------------------------------------
create or replace function public.claim_capture(p_game_id uuid, p_survivor_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid  uuid := auth.uid();
  v_moi  public.players%rowtype;
  v_cible public.players%rowtype;
begin
  if v_uid is null then
    raise exception 'Connexion requise';
  end if;

  select * into v_moi from public.players p
  where p.game_id = p_game_id and p.user_id = v_uid;
  if not found then
    raise exception 'Tu ne fais pas partie de cette partie';
  end if;
  if not exists (select 1 from public.games g where g.id = p_game_id and g.status = 'running') then
    raise exception 'La partie n''est pas en cours';
  end if;
  if v_moi.team is distinct from 'hunter' then
    raise exception 'Seul un chasseur peut déclarer une capture';
  end if;

  select * into v_cible from public.players p
  where p.id = p_survivor_id and p.game_id = p_game_id;
  if not found or v_cible.team is distinct from 'survivor' then
    raise exception 'Ce joueur n''est pas un survivant de la partie';
  end if;

  -- Les demandes trop vieilles passent à « expirée »
  update public.capture_claims c
  set status = 'expired'
  where c.game_id = p_game_id and c.status = 'pending'
    and c.created_at < now() - interval '60 seconds';

  if exists (
    select 1 from public.capture_claims c
    where c.survivor_id = p_survivor_id and c.status = 'pending'
  ) then
    raise exception 'Une demande est déjà en attente pour ce joueur';
  end if;

  if exists (
    select 1 from public.capture_claims c
    where c.hunter_id = v_moi.id and c.created_at > now() - interval '10 seconds'
  ) then
    raise exception 'Attends 10 s avant une nouvelle demande';
  end if;

  insert into public.capture_claims (game_id, hunter_id, survivor_id)
  values (p_game_id, v_moi.id, p_survivor_id);
end;
$$;

-- ---------------------------------------------------------------------
-- answer_capture : le survivant confirme (true) ou conteste (false)
-- ---------------------------------------------------------------------
create or replace function public.answer_capture(p_claim_id bigint, p_accept boolean)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid       uuid := auth.uid();
  v_demande   public.capture_claims%rowtype;
  v_survivant public.players%rowtype;
  v_chasseur  public.players%rowtype;
  v_distance  real;
begin
  if v_uid is null then
    raise exception 'Connexion requise';
  end if;

  select * into v_demande from public.capture_claims c where c.id = p_claim_id for update;
  if not found then
    raise exception 'Demande introuvable';
  end if;

  select * into v_survivant from public.players p where p.id = v_demande.survivor_id;
  if v_survivant.user_id <> v_uid then
    raise exception 'Cette demande ne te concerne pas';
  end if;
  if v_demande.status <> 'pending' then
    raise exception 'Cette demande a déjà reçu une réponse';
  end if;
  if v_demande.created_at < now() - interval '60 seconds' then
    update public.capture_claims set status = 'expired' where id = p_claim_id;
    raise exception 'La demande a expiré';
  end if;

  -- Verrouille la partie : pas de fin de tour pendant qu'on change les équipes
  perform 1 from public.games g
  where g.id = v_demande.game_id and g.status = 'running'
  for update;
  if not found then
    raise exception 'La partie n''est pas en cours';
  end if;

  -- ---------- Contestation ----------
  if not p_accept then
    update public.capture_claims
    set status = 'refused', answered_at = now()
    where id = p_claim_id;
    return;
  end if;

  -- ---------- Confirmation ----------
  select * into v_chasseur from public.players p where p.id = v_demande.hunter_id;
  if v_chasseur.team is distinct from 'hunter' or v_survivant.team is distinct from 'survivor' then
    raise exception 'Les équipes ont changé, la demande n''est plus valable';
  end if;

  -- Distance entre les dernières positions connues (indicative)
  select extensions.st_distance(
           (select pos.location from public.positions pos
            where pos.player_id = v_chasseur.id order by pos.recorded_at desc limit 1),
           (select pos.location from public.positions pos
            where pos.player_id = v_survivant.id order by pos.recorded_at desc limit 1)
         )::real
  into v_distance;

  update public.capture_claims
  set status = 'confirmed', answered_at = now()
  where id = p_claim_id;

  -- Les autres demandes en attente sur ce survivant n'ont plus de sens
  update public.capture_claims
  set status = 'expired'
  where survivor_id = v_survivant.id and status = 'pending';

  insert into public.captures (game_id, hunter_id, survivor_id, distance_m)
  values (v_demande.game_id, v_chasseur.id, v_survivant.id, v_distance);

  -- Le survivant passe chasseur, ses points repartent à 0
  update public.players
  set team = 'hunter', captured_at = now(), points = 0
  where id = v_survivant.id;

  -- +20 points pour le chasseur
  update public.players set points = points + 20 where id = v_chasseur.id;

  -- Plus aucun survivant : victoire des chasseurs
  if not exists (
    select 1 from public.players p
    where p.game_id = v_demande.game_id and p.team = 'survivor'
  ) then
    update public.games
    set status = 'finished', winner = 'hunter', round_ends_at = null
    where id = v_demande.game_id;
  end if;
end;
$$;

revoke execute on function public.claim_capture(uuid, uuid)     from public, anon;
revoke execute on function public.answer_capture(bigint, boolean) from public, anon;
grant  execute on function public.claim_capture(uuid, uuid)     to authenticated;
grant  execute on function public.answer_capture(bigint, boolean) to authenticated;
