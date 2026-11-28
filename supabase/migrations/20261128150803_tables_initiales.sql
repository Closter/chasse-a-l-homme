-- =====================================================================
-- Migration 1 : PostGIS + tables du jeu
-- Pas encore de règles d'accès (policies) ni de fonctions : elles
-- viendront dans les migrations suivantes. La sécurité par ligne (RLS)
-- est activée partout. Sans policy, les téléphones n'ont accès à RIEN :
-- c'est volontaire, on ouvrira l'accès au cas par cas.
-- =====================================================================

-- PostGIS : types et calculs géographiques (distances en mètres, etc.)
create extension if not exists postgis with schema extensions;

-- ---------------------------------------------------------------------
-- Types énumérés : listes fermées de valeurs autorisées
-- ---------------------------------------------------------------------
create type public.game_status     as enum ('lobby', 'running', 'finished');
create type public.team            as enum ('survivor', 'hunter');
create type public.team_assignment as enum ('random', 'host');
create type public.zone_status     as enum ('active', 'captured');
create type public.reveal_kind     as enum ('round', 'general');
create type public.ability         as enum (
  'infiltrated_message', -- message infiltré (les deux équipes)
  'blur',                -- position floue (survivants)
  'extend_round',        -- tour prolongé (survivants)
  'fake_position',       -- fausse position (les deux équipes)
  'invisibility',        -- invisibilité (les deux équipes)
  'general_reveal'       -- révélation générale (chasseurs)
);

-- ---------------------------------------------------------------------
-- games : une partie
-- ---------------------------------------------------------------------
create table public.games (
  id               uuid primary key default gen_random_uuid(),
  code             text not null unique check (code ~ '^[A-Z0-9]{6}$'),
  status           public.game_status not null default 'lobby',
  host_user_id     uuid not null references auth.users (id) on delete cascade,
  perimeter        extensions.geography(Polygon, 4326),  -- dessiné dans le lobby
  team_assignment  public.team_assignment not null default 'random',
  hunter_count     int not null default 1  check (hunter_count >= 1),
  round_duration_s int not null default 90 check (round_duration_s between 30 and 600),
  zone_count       int not null default 3  check (zone_count between 1 and 20),
  zone_radius_m    int not null default 25 check (zone_radius_m between 10 and 200),
  zone_capture_s   int not null default 30 check (zone_capture_s between 5 and 300),
  duration_min     int not null default 60 check (duration_min between 10 and 300),
  current_round    int not null default 0,
  round_ends_at    timestamptz,
  started_at       timestamptz,
  ends_at          timestamptz,
  winner           public.team,             -- rempli en fin de partie
  created_at       timestamptz not null default now()
);

-- ---------------------------------------------------------------------
-- players : un joueur dans une partie
-- ---------------------------------------------------------------------
create table public.players (
  id          uuid primary key default gen_random_uuid(),
  game_id     uuid not null references public.games (id) on delete cascade,
  user_id     uuid not null references auth.users (id) on delete cascade,
  name        text not null check (char_length(name) between 1 and 20),
  team        public.team,                  -- vide dans le lobby, rempli au départ
  points      int not null default 0 check (points >= 0),
  captured_at timestamptz,                  -- rempli quand un survivant est attrapé
  joined_at   timestamptz not null default now(),
  unique (game_id, user_id),                -- un compte = un joueur par partie
  unique (game_id, name)                    -- pas deux pseudos identiques
);

-- Le secret du QR code est dans une table à part : la RLS filtre des
-- lignes, pas des colonnes. Ainsi, seul le joueur lira SON secret.
create table public.player_secrets (
  player_id uuid primary key references public.players (id) on delete cascade,
  qr_secret text not null default replace(gen_random_uuid()::text, '-', '')
);

-- ---------------------------------------------------------------------
-- positions : historique GPS brut (privé, supprimé en fin de partie)
-- ---------------------------------------------------------------------
create table public.positions (
  id          bigint generated always as identity primary key,
  game_id     uuid not null references public.games (id) on delete cascade,
  player_id   uuid not null references public.players (id) on delete cascade,
  location    extensions.geography(Point, 4326) not null,
  accuracy_m  real,
  recorded_at timestamptz not null default now()  -- heure du serveur, pas du téléphone
);
create index positions_player_time_idx on public.positions (player_id, recorded_at desc);
create index positions_game_idx        on public.positions (game_id);

-- ---------------------------------------------------------------------
-- reveals : positions montrées à l'équipe adverse (après capacités)
-- ---------------------------------------------------------------------
create table public.reveals (
  id         bigint generated always as identity primary key,
  game_id    uuid not null references public.games (id) on delete cascade,
  round_no   int not null,
  player_id  uuid not null references public.players (id) on delete cascade,
  team       public.team not null,
  location   extensions.geography(Point, 4326) not null,  -- vraie, fausse ou floutée
  kind       public.reveal_kind not null default 'round',
  created_at timestamptz not null default now()
);
create index reveals_game_round_idx on public.reveals (game_id, round_no);

-- ---------------------------------------------------------------------
-- zones : zones à capturer
-- ---------------------------------------------------------------------
create table public.zones (
  id          uuid primary key default gen_random_uuid(),
  game_id     uuid not null references public.games (id) on delete cascade,
  center      extensions.geography(Point, 4326) not null,
  radius_m    int not null,
  status      public.zone_status not null default 'active',
  captured_by uuid references public.players (id) on delete set null,
  captured_at timestamptz,
  created_at  timestamptz not null default now()
);
create index zones_game_status_idx on public.zones (game_id, status);

-- zone_presence : depuis quand un survivant est dans une zone (chrono de capture)
create table public.zone_presence (
  zone_id    uuid not null references public.zones (id) on delete cascade,
  player_id  uuid not null references public.players (id) on delete cascade,
  entered_at timestamptz not null default now(),
  primary key (zone_id, player_id)
);

-- ---------------------------------------------------------------------
-- captures : survivants attrapés
-- ---------------------------------------------------------------------
create table public.captures (
  id          bigint generated always as identity primary key,
  game_id     uuid not null references public.games (id) on delete cascade,
  hunter_id   uuid not null references public.players (id) on delete cascade,
  survivor_id uuid not null unique references public.players (id) on delete cascade,
  distance_m  real,                          -- distance GPS au moment du scan
  created_at  timestamptz not null default now()
);

-- ---------------------------------------------------------------------
-- ability_uses : capacités activées
-- ---------------------------------------------------------------------
create table public.ability_uses (
  id                 bigint generated always as identity primary key,
  game_id            uuid not null references public.games (id) on delete cascade,
  player_id          uuid not null references public.players (id) on delete cascade,
  ability            public.ability not null,
  cost               int not null check (cost >= 0),
  round_no           int not null,           -- tour d'activation (sert à la recharge)
  params             jsonb not null default '{}',  -- ex. point choisi pour la fausse position
  active_until_round int,
  created_at         timestamptz not null default now()
);
create index ability_uses_player_idx on public.ability_uses (player_id, ability, round_no desc);

-- ---------------------------------------------------------------------
-- messages : messages privés d'un joueur à un autre
-- ---------------------------------------------------------------------
create table public.messages (
  id                bigint generated always as identity primary key,
  game_id           uuid not null references public.games (id) on delete cascade,
  sender_id         uuid not null references public.players (id) on delete cascade, -- vrai expéditeur (caché)
  recipient_id      uuid not null references public.players (id) on delete cascade,
  display_player_id uuid not null references public.players (id) on delete cascade, -- nom affiché
  content           text not null check (char_length(content) between 1 and 500),
  created_at        timestamptz not null default now(),
  check (sender_id <> recipient_id)
);
create index messages_recipient_idx on public.messages (recipient_id, created_at);
create index messages_sender_idx    on public.messages (sender_id, created_at);

-- ---------------------------------------------------------------------
-- Sécurité par ligne activée partout (aucun accès tant qu'il n'y a pas de policy)
-- ---------------------------------------------------------------------
alter table public.games          enable row level security;
alter table public.players        enable row level security;
alter table public.player_secrets enable row level security;
alter table public.positions      enable row level security;
alter table public.reveals        enable row level security;
alter table public.zones          enable row level security;
alter table public.zone_presence  enable row level security;
alter table public.captures       enable row level security;
alter table public.ability_uses   enable row level security;
alter table public.messages       enable row level security;
