-- =====================================================================
-- Migration 23 : un survivant attrapé ne compte pas de victoire
--   Décision : un joueur attrapé a perdu, même si les chasseurs (qu'il a
--   rejoints) gagnent ensuite. Il garde ses statistiques des deux rôles :
--   zones capturées comme survivant, captures faites comme chasseur.
--   Seul le calcul de « wins » change.
-- =====================================================================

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
         -- Victoire : dans l'équipe gagnante ET jamais attrapé
         case when p.team = new.winner and p.captured_at is null then 1 else 0 end,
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
