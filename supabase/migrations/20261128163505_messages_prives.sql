-- =====================================================================
-- Migration 7 : messages privés
--   - send_message : envoyer un message à un joueur de son équipe
--   - my_messages  : lire SES conversations, sans jamais voir le vrai
--                    expéditeur d'un message infiltré
-- La table messages reste fermée aux téléphones : tout passe par ici.
-- Règles (CLAUDE.md, « Messagerie ») :
--   - lobby (pas encore d'équipes) : on peut écrire à tout le monde ;
--   - partie en cours : seulement à un joueur de sa propre équipe ;
--   - partie terminée : plus de messages ;
--   - un survivant capturé ne voit plus ses conversations avec les
--     survivants (on n'affiche que les correspondants de son équipe
--     ACTUELLE).
-- =====================================================================

create or replace function public.send_message(
  p_game_id      uuid,
  p_recipient_id uuid,
  p_content      text
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid    uuid := auth.uid();
  v_moi    public.players%rowtype;
  v_dest   public.players%rowtype;
  v_status public.game_status;
  v_texte  text := btrim(p_content);
begin
  if v_uid is null then
    raise exception 'Connexion requise';
  end if;

  select * into v_moi from public.players p
  where p.game_id = p_game_id and p.user_id = v_uid;
  if not found then
    raise exception 'Tu ne fais pas partie de cette partie';
  end if;

  select g.status into v_status from public.games g where g.id = p_game_id;
  if v_status = 'finished' then
    raise exception 'La partie est terminée';
  end if;

  select * into v_dest from public.players p
  where p.id = p_recipient_id and p.game_id = p_game_id;
  if not found then
    raise exception 'Destinataire introuvable dans cette partie';
  end if;
  if v_dest.id = v_moi.id then
    raise exception 'Tu ne peux pas t''écrire à toi-même';
  end if;
  if v_status = 'running' and v_dest.team is distinct from v_moi.team then
    raise exception 'Tu ne peux écrire qu''à un joueur de ton équipe';
  end if;

  if v_texte is null or char_length(v_texte) not between 1 and 500 then
    raise exception 'Le message doit faire entre 1 et 500 caractères';
  end if;

  -- Anti-spam : un message par seconde au maximum
  if exists (
    select 1 from public.messages m
    where m.sender_id = v_moi.id and m.created_at > now() - interval '1 second'
  ) then
    raise exception 'Doucement : un message par seconde au maximum';
  end if;

  -- Message normal : le nom affiché est celui du vrai expéditeur.
  -- (Le message infiltré, avec un autre nom affiché, passera par la
  -- fonction des capacités.)
  insert into public.messages (game_id, sender_id, recipient_id, display_player_id, content)
  values (p_game_id, v_moi.id, v_dest.id, v_moi.id, v_texte);
end;
$$;

-- ---------------------------------------------------------------------
-- my_messages : mes messages (reçus et envoyés), dans l'ordre.
-- « Correspondant » = le destinataire si je suis l'expéditeur, sinon le
-- nom AFFICHÉ (display_player_id) : pour un message infiltré, c'est le
-- faux nom, et le vrai expéditeur n'est jamais renvoyé.
-- ---------------------------------------------------------------------
create or replace function public.my_messages(p_game_id uuid)
returns table (
  id           bigint,
  partner_id   uuid,
  partner_name text,
  sent         boolean,     -- true : envoyé par moi ; false : reçu
  content      text,
  created_at   timestamptz
)
language sql
stable
security definer
set search_path = ''
as $$
  with moi as (
    select p.id, p.team from public.players p
    where p.game_id = p_game_id and p.user_id = (select auth.uid())
  ),
  mes_messages as (
    select
      m.*,
      (m.sender_id = moi.id) as envoye,
      case when m.sender_id = moi.id then m.recipient_id
           else m.display_player_id end as correspondant
    from public.messages m
    cross join moi
    where m.game_id = p_game_id
      and (m.sender_id = moi.id or m.recipient_id = moi.id)
  )
  select mm.id, mm.correspondant, c.name, mm.envoye, mm.content, mm.created_at
  from mes_messages mm
  join public.players c on c.id = mm.correspondant
  cross join moi
  -- seulement les correspondants de mon équipe actuelle
  -- (« is not distinct from » : égal, en comptant « pas d'équipe » = « pas d'équipe »)
  where c.team is not distinct from moi.team
  order by mm.created_at;
$$;

revoke execute on function public.send_message(uuid, uuid, text) from public, anon;
revoke execute on function public.my_messages(uuid)              from public, anon;
grant  execute on function public.send_message(uuid, uuid, text) to authenticated;
grant  execute on function public.my_messages(uuid)              to authenticated;
