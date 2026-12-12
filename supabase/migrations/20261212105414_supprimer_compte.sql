-- =====================================================================
-- Migration 24 : supprimer mon compte (RGPD)
--   Efface le compte de l'appelant : e-mail, mot de passe, sessions,
--   statistiques, et ses lignes dans les parties (« on delete cascade »).
--   Refusé :
--     - pendant une partie en cours (elle se termine toujours seule) ;
--     - si je suis l'hôte d'un lobby où d'autres joueurs attendent :
--       supprimer l'hôte supprimerait la partie de tout le monde.
--   Dans un lobby créé par quelqu'un d'autre, la suppression est permise :
--   le joueur disparaît simplement de la liste.
-- =====================================================================

create or replace function public.delete_my_account()
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
begin
  if v_uid is null then
    raise exception 'Connexion requise';
  end if;

  -- Verrou sur mes parties : aucune ne peut être lancée entre les
  -- vérifications et la suppression
  perform 1
  from public.games g
  where g.host_user_id = v_uid
     or exists (
       select 1 from public.players p
       where p.game_id = g.id and p.user_id = v_uid
     )
  order by g.id
  for update;

  if exists (
    select 1 from public.games g
    where g.status = 'running'
      and (g.host_user_id = v_uid
           or exists (
             select 1 from public.players p
             where p.game_id = g.id and p.user_id = v_uid
           ))
  ) then
    raise exception 'Tu es dans une partie en cours : attends qu''elle soit terminée';
  end if;

  if exists (
    select 1 from public.games g
    join public.players p on p.game_id = g.id
    where g.status = 'lobby'
      and g.host_user_id = v_uid
      and p.user_id <> v_uid
  ) then
    raise exception 'Des joueurs attendent dans une partie que tu as créée : termine-la d''abord, ou réessaie dans 24 h';
  end if;

  -- Aucun paramètre : on ne peut supprimer que son propre compte
  delete from auth.users u where u.id = v_uid;
end;
$$;

revoke execute on function public.delete_my_account() from public, anon;
grant  execute on function public.delete_my_account() to authenticated;
