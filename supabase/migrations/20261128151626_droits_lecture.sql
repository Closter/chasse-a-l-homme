-- =====================================================================
-- Migration 3 : droits sur les tables
-- Dans ce projet Supabase, les rôles « anon » (visiteur non connecté) et
-- « authenticated » (joueur connecté) ne reçoivent pas automatiquement
-- le droit de lire les tables. Les règles RLS (migration 2) ne servent
-- donc à rien tant que ce droit n'est pas donné.
-- Deux niveaux de contrôle, dans l'ordre :
--   1. GRANT : a-t-on le droit de toucher à cette table ?
--   2. RLS   : quelles lignes a-t-on le droit de voir ?
-- =====================================================================

-- On repart de zéro : on retire tous les droits restants (TRUNCATE,
-- TRIGGER, REFERENCES) aux visiteurs et aux joueurs. TRUNCATE vide une
-- table en ignorant la RLS : mieux vaut ne le laisser à personne.
revoke all on all tables in schema public from anon, authenticated;

-- Lecture seule pour les joueurs connectés, sur les tables qui ont une
-- règle RLS. Les autres (positions, zone_presence, messages) restent
-- totalement fermées.
grant select on
  public.games,
  public.players,
  public.player_secrets,
  public.zones,
  public.captures,
  public.reveals,
  public.ability_uses
to authenticated;
