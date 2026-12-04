-- =====================================================================
-- Migration 21 : ménage des vieilles parties (RGPD)
--   Une tâche pg_cron supprime, une fois par heure, les parties créées
--   il y a plus de 24 h : abandonnées dans le lobby, ou terminées (le
--   classement a eu le temps d'être vu). Une partie encore en cours
--   n'est jamais supprimée.
--   Les tables liées (joueurs, positions, messages, zones, captures,
--   capacités...) sont supprimées avec la partie (« on delete cascade »).
-- =====================================================================

create or replace function private.menage_parties()
returns int  -- nombre de parties supprimées (visible dans le suivi de pg_cron)
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_nb int;
begin
  delete from public.games g
  where g.created_at < now() - interval '24 hours'
    and (g.status <> 'running' or g.ends_at < now());
  get diagnostics v_nb = row_count;
  return v_nb;
end;
$$;

revoke execute on function private.menage_parties() from public, anon, authenticated;

-- Toutes les heures, à la minute 17 (pour ne pas tomber pile sur l'heure)
select cron.schedule('menage-parties', '17 * * * *', 'select private.menage_parties();');
