-- =====================================================================
-- Migration 20 : fin de partie
--   - déclencheur : dès que la partie passe à « finished » (fin du temps
--     ou dernier survivant attrapé), les données de localisation sont
--     effacées (RGPD) ;
--   - final_results : le classement, une fois la partie finie ;
--   - infiltrated_messages : les vrais auteurs des messages infiltrés,
--     une fois la partie finie.
-- =====================================================================

-- ---------------------------------------------------------------------
-- 1. Nettoyage à la fin de la partie
--    « before update » : on peut aussi corriger la ligne de la partie
--    elle-même (new.general_reveal_at) avant son enregistrement.
-- ---------------------------------------------------------------------
create or replace function private.nettoyer_fin_de_partie()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  -- Positions GPS envoyées pendant la partie
  delete from public.positions pos where pos.game_id = new.id;
  -- Positions révélées à chaque fin de tour
  delete from public.reveals r where r.game_id = new.id;
  -- Chronos de présence dans les zones
  delete from public.zone_presence zp
  using public.zones z
  where zp.zone_id = z.id and z.game_id = new.id;
  -- Points choisis pour les fausses positions (à 175 m de la vraie)
  update public.ability_uses u set params = '{}'
  where u.game_id = new.id and u.params <> '{}';
  -- Demandes de capture encore en attente : plus de sens
  update public.capture_claims c set status = 'expired'
  where c.game_id = new.id and c.status = 'pending';
  -- Révélation générale programmée : annulée
  new.general_reveal_at := null;
  return new;
end;
$$;

revoke execute on function private.nettoyer_fin_de_partie() from public, anon, authenticated;

create trigger nettoyage_fin_de_partie
before update of status on public.games
for each row
when (new.status = 'finished' and old.status is distinct from 'finished')
execute function private.nettoyer_fin_de_partie();

-- ---------------------------------------------------------------------
-- 2. final_results : le classement
--    Équipe gagnante d'abord, puis par points.
-- ---------------------------------------------------------------------
create or replace function public.final_results(p_game_id uuid)
returns table (
  id          uuid,
  name        text,
  team        public.team,
  points      int,
  captured_at timestamptz,  -- null : jamais attrapé
  captures    int,          -- survivants attrapés (comme chasseur)
  zones       int           -- zones capturées (comme survivant)
)
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_game public.games%rowtype;
begin
  if auth.uid() is null then
    raise exception 'Connexion requise';
  end if;
  if not private.is_member(p_game_id) then
    raise exception 'Tu ne fais pas partie de cette partie';
  end if;
  select * into v_game from public.games g where g.id = p_game_id;
  if v_game.status <> 'finished' then
    raise exception 'La partie n''est pas terminée';
  end if;

  return query
  select p.id, p.name, p.team, p.points, p.captured_at,
         (select count(*)::int from public.captures c where c.hunter_id = p.id),
         (select count(*)::int from public.zones z
          where z.captured_by = p.id and z.status = 'captured')
  from public.players p
  where p.game_id = p_game_id
  -- (coalesce : en ordre décroissant, Postgres placerait les « null » en tête)
  order by coalesce(p.team = v_game.winner, false) desc, p.points desc, p.name;
end;
$$;

revoke execute on function public.final_results(uuid) from public, anon;
grant  execute on function public.final_results(uuid) to authenticated;

-- ---------------------------------------------------------------------
-- 3. infiltrated_messages : qui a vraiment écrit quoi
--    Un message infiltré = nom affiché différent du vrai expéditeur.
-- ---------------------------------------------------------------------
create or replace function public.infiltrated_messages(p_game_id uuid)
returns table (
  created_at     timestamptz,
  sender_name    text,  -- le vrai expéditeur
  display_name   text,  -- le nom sous lequel il est apparu
  recipient_name text,
  content        text
)
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if auth.uid() is null then
    raise exception 'Connexion requise';
  end if;
  if not private.is_member(p_game_id) then
    raise exception 'Tu ne fais pas partie de cette partie';
  end if;
  if (select g.status from public.games g where g.id = p_game_id) <> 'finished' then
    raise exception 'La partie n''est pas terminée';
  end if;

  return query
  select m.created_at, s.name, a.name, d.name, m.content
  from public.messages m
  join public.players s on s.id = m.sender_id
  join public.players a on a.id = m.display_player_id
  join public.players d on d.id = m.recipient_id
  where m.game_id = p_game_id
    and m.display_player_id <> m.sender_id
  order by m.created_at;
end;
$$;

revoke execute on function public.infiltrated_messages(uuid) from public, anon;
grant  execute on function public.infiltrated_messages(uuid) to authenticated;
