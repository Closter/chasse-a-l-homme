-- =====================================================================
-- Migration 22 : statistiques des joueurs
--   - table player_stats : une ligne par compte (user_id), cumulée
--     d'une partie à l'autre ;
--   - remplie automatiquement quand une partie se termine (sauf les
--     parties de test), AVANT le ménage des 24 h ;
--   - chaque joueur ne lit que sa propre ligne.
--   Un compte anonyme a aussi ses statistiques ; quand il devient un
--   compte permanent (e-mail + mot de passe), il garde le même user_id,
--   donc les mêmes statistiques.
-- =====================================================================

-- ---------------------------------------------------------------------
-- 1. La table
-- ---------------------------------------------------------------------
create table public.player_stats (
  user_id        uuid primary key references auth.users (id) on delete cascade,
  games_played   int not null default 0,
  wins           int not null default 0,
  captures       int not null default 0,  -- survivants attrapés (comme chasseur)
  times_captured int not null default 0,  -- fois où j'ai été attrapé
  zones          int not null default 0,  -- zones capturées (comme survivant)
  points         int not null default 0,  -- points de fin de partie, additionnés
  updated_at     timestamptz not null default now()
);

alter table public.player_stats enable row level security;

create policy "Joueur : voir ses statistiques"
on public.player_stats for select
to authenticated
using (user_id = (select auth.uid()));

-- Rappel du projet : aucun droit par défaut, il faut le donner
grant select on public.player_stats to authenticated;

-- ---------------------------------------------------------------------
-- 2. Enregistrement à la fin de la partie
--    Même événement que le nettoyage (passage à « finished »). Postgres
--    lance les déclencheurs par ordre alphabétique : « enregistrement »
--    passe avant « nettoyage ».
-- ---------------------------------------------------------------------
create or replace function private.enregistrer_stats()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  -- Les parties de test ne comptent pas
  if new.test_mode then
    return new;
  end if;

  insert into public.player_stats as s
    (user_id, games_played, wins, captures, times_captured, zones, points)
  select p.user_id,
         1,
         case when p.team = new.winner then 1 else 0 end,
         (select count(*) from public.captures c where c.hunter_id = p.id),
         case when p.captured_at is not null then 1 else 0 end,
         (select count(*) from public.zones z
          where z.captured_by = p.id and z.status = 'captured'),
         p.points
  from public.players p
  where p.game_id = new.id
  on conflict (user_id) do update
  set games_played   = s.games_played   + excluded.games_played,
      wins           = s.wins           + excluded.wins,
      captures       = s.captures       + excluded.captures,
      times_captured = s.times_captured + excluded.times_captured,
      zones          = s.zones          + excluded.zones,
      points         = s.points         + excluded.points,
      updated_at     = now();

  return new;
end;
$$;

revoke execute on function private.enregistrer_stats() from public, anon, authenticated;

create trigger enregistrement_stats
before update of status on public.games
for each row
when (new.status = 'finished' and old.status is distinct from 'finished')
execute function private.enregistrer_stats();
