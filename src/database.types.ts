// FICHIER GÉNÉRÉ AUTOMATIQUEMENT depuis la base Supabase : ne pas modifier à la main.
// À régénérer après chaque migration (l'assistant le fait via le connecteur Supabase).

export type Json =
  | string
  | number
  | boolean
  | null
  | { [key: string]: Json | undefined }
  | Json[]

export type Database = {
  // Allows to automatically instantiate createClient with right options
  // instead of createClient<Database, { PostgrestVersion: 'XX' }>(URL, KEY)
  __InternalSupabase: {
    PostgrestVersion: "17.1"
  }
  public: {
    Tables: {
      ability_uses: {
        Row: {
          ability: Database["public"]["Enums"]["ability"]
          active_until_round: number | null
          cost: number
          created_at: string
          game_id: string
          id: number
          params: Json
          player_id: string
          round_no: number
          team: Database["public"]["Enums"]["team"]
        }
        Insert: {
          ability: Database["public"]["Enums"]["ability"]
          active_until_round?: number | null
          cost: number
          created_at?: string
          game_id: string
          id?: never
          params?: Json
          player_id: string
          round_no: number
          team: Database["public"]["Enums"]["team"]
        }
        Update: {
          ability?: Database["public"]["Enums"]["ability"]
          active_until_round?: number | null
          cost?: number
          created_at?: string
          game_id?: string
          id?: never
          params?: Json
          player_id?: string
          round_no?: number
          team?: Database["public"]["Enums"]["team"]
        }
        Relationships: [
          {
            foreignKeyName: "ability_uses_game_id_fkey"
            columns: ["game_id"]
            isOneToOne: false
            referencedRelation: "games"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "ability_uses_player_id_fkey"
            columns: ["player_id"]
            isOneToOne: false
            referencedRelation: "players"
            referencedColumns: ["id"]
          },
        ]
      }
      capture_claims: {
        Row: {
          answered_at: string | null
          created_at: string
          game_id: string
          hunter_id: string
          id: number
          status: Database["public"]["Enums"]["claim_status"]
          survivor_id: string
        }
        Insert: {
          answered_at?: string | null
          created_at?: string
          game_id: string
          hunter_id: string
          id?: never
          status?: Database["public"]["Enums"]["claim_status"]
          survivor_id: string
        }
        Update: {
          answered_at?: string | null
          created_at?: string
          game_id?: string
          hunter_id?: string
          id?: never
          status?: Database["public"]["Enums"]["claim_status"]
          survivor_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "capture_claims_game_id_fkey"
            columns: ["game_id"]
            isOneToOne: false
            referencedRelation: "games"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "capture_claims_hunter_id_fkey"
            columns: ["hunter_id"]
            isOneToOne: false
            referencedRelation: "players"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "capture_claims_survivor_id_fkey"
            columns: ["survivor_id"]
            isOneToOne: false
            referencedRelation: "players"
            referencedColumns: ["id"]
          },
        ]
      }
      captures: {
        Row: {
          created_at: string
          distance_m: number | null
          game_id: string
          hunter_id: string
          id: number
          survivor_id: string
        }
        Insert: {
          created_at?: string
          distance_m?: number | null
          game_id: string
          hunter_id: string
          id?: never
          survivor_id: string
        }
        Update: {
          created_at?: string
          distance_m?: number | null
          game_id?: string
          hunter_id?: string
          id?: never
          survivor_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "captures_game_id_fkey"
            columns: ["game_id"]
            isOneToOne: false
            referencedRelation: "games"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "captures_hunter_id_fkey"
            columns: ["hunter_id"]
            isOneToOne: false
            referencedRelation: "players"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "captures_survivor_id_fkey"
            columns: ["survivor_id"]
            isOneToOne: true
            referencedRelation: "players"
            referencedColumns: ["id"]
          },
        ]
      }
      games: {
        Row: {
          code: string
          created_at: string
          current_round: number
          duration_min: number
          ends_at: string | null
          general_reveal_at: string | null
          host_user_id: string
          hunter_count: number
          id: string
          perimeter: unknown
          round_duration_s: number
          round_ends_at: string | null
          started_at: string | null
          status: Database["public"]["Enums"]["game_status"]
          test_mode: boolean
          team_assignment: Database["public"]["Enums"]["team_assignment"]
          winner: Database["public"]["Enums"]["team"] | null
          zone_capture_s: number
          zone_count: number
          zone_radius_m: number
        }
        Insert: {
          code: string
          created_at?: string
          current_round?: number
          duration_min?: number
          ends_at?: string | null
          general_reveal_at?: string | null
          host_user_id: string
          hunter_count?: number
          id?: string
          perimeter?: unknown
          round_duration_s?: number
          round_ends_at?: string | null
          started_at?: string | null
          status?: Database["public"]["Enums"]["game_status"]
          test_mode?: boolean
          team_assignment?: Database["public"]["Enums"]["team_assignment"]
          winner?: Database["public"]["Enums"]["team"] | null
          zone_capture_s?: number
          zone_count?: number
          zone_radius_m?: number
        }
        Update: {
          code?: string
          created_at?: string
          current_round?: number
          duration_min?: number
          ends_at?: string | null
          general_reveal_at?: string | null
          host_user_id?: string
          hunter_count?: number
          id?: string
          perimeter?: unknown
          round_duration_s?: number
          round_ends_at?: string | null
          started_at?: string | null
          status?: Database["public"]["Enums"]["game_status"]
          test_mode?: boolean
          team_assignment?: Database["public"]["Enums"]["team_assignment"]
          winner?: Database["public"]["Enums"]["team"] | null
          zone_capture_s?: number
          zone_count?: number
          zone_radius_m?: number
        }
        Relationships: []
      }
      messages: {
        Row: {
          content: string
          created_at: string
          display_player_id: string
          game_id: string
          id: number
          recipient_id: string
          sender_id: string
        }
        Insert: {
          content: string
          created_at?: string
          display_player_id: string
          game_id: string
          id?: never
          recipient_id: string
          sender_id: string
        }
        Update: {
          content?: string
          created_at?: string
          display_player_id?: string
          game_id?: string
          id?: never
          recipient_id?: string
          sender_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "messages_display_player_id_fkey"
            columns: ["display_player_id"]
            isOneToOne: false
            referencedRelation: "players"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "messages_game_id_fkey"
            columns: ["game_id"]
            isOneToOne: false
            referencedRelation: "games"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "messages_recipient_id_fkey"
            columns: ["recipient_id"]
            isOneToOne: false
            referencedRelation: "players"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "messages_sender_id_fkey"
            columns: ["sender_id"]
            isOneToOne: false
            referencedRelation: "players"
            referencedColumns: ["id"]
          },
        ]
      }
      player_secrets: {
        Row: {
          player_id: string
          qr_secret: string
        }
        Insert: {
          player_id: string
          qr_secret?: string
        }
        Update: {
          player_id?: string
          qr_secret?: string
        }
        Relationships: [
          {
            foreignKeyName: "player_secrets_player_id_fkey"
            columns: ["player_id"]
            isOneToOne: true
            referencedRelation: "players"
            referencedColumns: ["id"]
          },
        ]
      }
      player_stats: {
        Row: {
          captures: number
          games_played: number
          points: number
          times_captured: number
          updated_at: string
          user_id: string
          wins: number
          zones: number
        }
        Insert: {
          captures?: number
          games_played?: number
          points?: number
          times_captured?: number
          updated_at?: string
          user_id: string
          wins?: number
          zones?: number
        }
        Update: {
          captures?: number
          games_played?: number
          points?: number
          times_captured?: number
          updated_at?: string
          user_id?: string
          wins?: number
          zones?: number
        }
        Relationships: []
      }
      players: {
        Row: {
          captured_at: string | null
          game_id: string
          id: string
          joined_at: string
          name: string
          points: number
          team: Database["public"]["Enums"]["team"] | null
          user_id: string
        }
        Insert: {
          captured_at?: string | null
          game_id: string
          id?: string
          joined_at?: string
          name: string
          points?: number
          team?: Database["public"]["Enums"]["team"] | null
          user_id: string
        }
        Update: {
          captured_at?: string | null
          game_id?: string
          id?: string
          joined_at?: string
          name?: string
          points?: number
          team?: Database["public"]["Enums"]["team"] | null
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "players_game_id_fkey"
            columns: ["game_id"]
            isOneToOne: false
            referencedRelation: "games"
            referencedColumns: ["id"]
          },
        ]
      }
      positions: {
        Row: {
          accuracy_m: number | null
          game_id: string
          id: number
          location: unknown
          player_id: string
          recorded_at: string
        }
        Insert: {
          accuracy_m?: number | null
          game_id: string
          id?: never
          location: unknown
          player_id: string
          recorded_at?: string
        }
        Update: {
          accuracy_m?: number | null
          game_id?: string
          id?: never
          location?: unknown
          player_id?: string
          recorded_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "positions_game_id_fkey"
            columns: ["game_id"]
            isOneToOne: false
            referencedRelation: "games"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "positions_player_id_fkey"
            columns: ["player_id"]
            isOneToOne: false
            referencedRelation: "players"
            referencedColumns: ["id"]
          },
        ]
      }
      reveals: {
        Row: {
          created_at: string
          game_id: string
          id: number
          kind: Database["public"]["Enums"]["reveal_kind"]
          location: unknown
          player_id: string
          round_no: number
          team: Database["public"]["Enums"]["team"]
        }
        Insert: {
          created_at?: string
          game_id: string
          id?: never
          kind?: Database["public"]["Enums"]["reveal_kind"]
          location: unknown
          player_id: string
          round_no: number
          team: Database["public"]["Enums"]["team"]
        }
        Update: {
          created_at?: string
          game_id?: string
          id?: never
          kind?: Database["public"]["Enums"]["reveal_kind"]
          location?: unknown
          player_id?: string
          round_no?: number
          team?: Database["public"]["Enums"]["team"]
        }
        Relationships: [
          {
            foreignKeyName: "reveals_game_id_fkey"
            columns: ["game_id"]
            isOneToOne: false
            referencedRelation: "games"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "reveals_player_id_fkey"
            columns: ["player_id"]
            isOneToOne: false
            referencedRelation: "players"
            referencedColumns: ["id"]
          },
        ]
      }
      zone_presence: {
        Row: {
          entered_at: string
          last_seen_at: string
          player_id: string
          zone_id: string
        }
        Insert: {
          entered_at?: string
          last_seen_at?: string
          player_id: string
          zone_id: string
        }
        Update: {
          entered_at?: string
          last_seen_at?: string
          player_id?: string
          zone_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "zone_presence_player_id_fkey"
            columns: ["player_id"]
            isOneToOne: false
            referencedRelation: "players"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "zone_presence_zone_id_fkey"
            columns: ["zone_id"]
            isOneToOne: false
            referencedRelation: "zones"
            referencedColumns: ["id"]
          },
        ]
      }
      zones: {
        Row: {
          captured_at: string | null
          captured_by: string | null
          credited: boolean
          center: unknown
          created_at: string
          game_id: string
          id: string
          radius_m: number
          status: Database["public"]["Enums"]["zone_status"]
        }
        Insert: {
          captured_at?: string | null
          captured_by?: string | null
          credited?: boolean
          center: unknown
          created_at?: string
          game_id: string
          id?: string
          radius_m: number
          status?: Database["public"]["Enums"]["zone_status"]
        }
        Update: {
          captured_at?: string | null
          captured_by?: string | null
          credited?: boolean
          center?: unknown
          created_at?: string
          game_id?: string
          id?: string
          radius_m?: number
          status?: Database["public"]["Enums"]["zone_status"]
        }
        Relationships: [
          {
            foreignKeyName: "zones_captured_by_fkey"
            columns: ["captured_by"]
            isOneToOne: false
            referencedRelation: "players"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "zones_game_id_fkey"
            columns: ["game_id"]
            isOneToOne: false
            referencedRelation: "games"
            referencedColumns: ["id"]
          },
        ]
      }
    }
    Views: {
      [_ in never]: never
    }
    Functions: {
      active_zones: {
        Args: { p_game_id: string }
        Returns: {
          capture_s: number
          id: string
          lat: number
          lng: number
          my_entered_at: string | null
          radius_m: number
          status: Database["public"]["Enums"]["zone_status"]
        }[]
      }
      admin_set_points: {
        Args: { p_game_id: string; p_player_id: string; p_points: number }
        Returns: undefined
      }
      answer_capture: {
        Args: { p_accept: boolean; p_claim_id: number }
        Returns: undefined
      }
      claim_capture: {
        Args: { p_game_id: string; p_survivor_id: string }
        Returns: undefined
      }
      create_game: { Args: { p_name: string }; Returns: Json }
      delete_my_account: { Args: never; Returns: undefined }
      final_results: {
        Args: { p_game_id: string }
        Returns: {
          captured_at: string | null
          captures: number
          id: string
          name: string
          points: number
          team: Database["public"]["Enums"]["team"] | null
          zones: number
        }[]
      }
      game_players: {
        Args: { p_game_id: string }
        Returns: {
          id: string
          name: string
          points: number | null
          team: Database["public"]["Enums"]["team"] | null
        }[]
      }
      get_perimeter: { Args: { p_game_id: string }; Returns: Json }
      infiltrated_messages: {
        Args: { p_game_id: string }
        Returns: {
          content: string
          created_at: string
          display_name: string
          recipient_name: string
          sender_name: string
        }[]
      }
      join_game: { Args: { p_code: string; p_name: string }; Returns: Json }
      latest_reveals: {
        Args: { p_game_id: string }
        Returns: {
          kind: Database["public"]["Enums"]["reveal_kind"]
          lat: number
          lng: number
          name: string
          player_id: string
          revealed_at: string
          round_no: number
          team: Database["public"]["Enums"]["team"]
        }[]
      }
      my_abilities: {
        Args: { p_game_id: string }
        Returns: {
          ability: Database["public"]["Enums"]["ability"]
          active_rounds: number
          cost: number
          recharge_rounds: number
        }[]
      }
      my_messages: {
        Args: { p_game_id: string }
        Returns: {
          content: string
          created_at: string
          id: number
          partner_id: string
          partner_name: string
          sent: boolean
        }[]
      }
      set_perimeter: {
        Args: { p_game_id: string; p_geojson: Json }
        Returns: undefined
      }
      set_test_mode: {
        Args: { p_active: boolean; p_game_id: string }
        Returns: undefined
      }
      set_zone_candidates: {
        Args: { p_game_id: string; p_points: Json }
        Returns: number
      }
      send_infiltrated_message: {
        Args: {
          p_content: string
          p_display_id: string
          p_game_id: string
          p_recipient_id: string
        }
        Returns: undefined
      }
      send_message: {
        Args: { p_content: string; p_game_id: string; p_recipient_id: string }
        Returns: undefined
      }
      send_position: {
        Args: {
          p_accuracy_m?: number
          p_game_id: string
          p_lat: number
          p_lng: number
        }
        Returns: undefined
      }
      start_game: {
        Args: { p_game_id: string; p_hunter_ids?: string[] }
        Returns: undefined
      }
      update_game_settings: {
        Args: {
          p_duration_min: number
          p_game_id: string
          p_hunter_count: number
          p_round_duration_s: number
          p_zone_count: number
        }
        Returns: undefined
      }
      use_ability: {
        Args: {
          p_ability: Database["public"]["Enums"]["ability"]
          p_game_id: string
          p_lat?: number
          p_lng?: number
        }
        Returns: undefined
      }
      visible_positions: {
        Args: { p_game_id: string }
        Returns: {
          accuracy_m: number
          lat: number
          lng: number
          name: string
          player_id: string
          recorded_at: string
          team: Database["public"]["Enums"]["team"]
        }[]
      }
    }
    Enums: {
      ability:
        | "infiltrated_message"
        | "blur"
        | "extend_round"
        | "fake_position"
        | "invisibility"
        | "general_reveal"
      claim_status: "pending" | "confirmed" | "refused" | "expired"
      game_status: "lobby" | "running" | "finished"
      reveal_kind: "round" | "general"
      team: "survivor" | "hunter"
      team_assignment: "random" | "host"
      zone_status: "active" | "captured"
    }
    CompositeTypes: {
      [_ in never]: never
    }
  }
}

type DatabaseWithoutInternals = Omit<Database, "__InternalSupabase">

type DefaultSchema = DatabaseWithoutInternals[Extract<keyof Database, "public">]

export type Tables<
  DefaultSchemaTableNameOrOptions extends
    | keyof (DefaultSchema["Tables"] & DefaultSchema["Views"])
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
        DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])
    : never) = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
      DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])[TableName] extends {
      Row: infer R
    }
    ? R
    : never
  : DefaultSchemaTableNameOrOptions extends keyof (DefaultSchema["Tables"] &
        DefaultSchema["Views"])
    ? (DefaultSchema["Tables"] &
        DefaultSchema["Views"])[DefaultSchemaTableNameOrOptions] extends {
        Row: infer R
      }
      ? R
      : never
    : never

export type Enums<
  DefaultSchemaEnumNameOrOptions extends
    | keyof DefaultSchema["Enums"]
    | { schema: keyof DatabaseWithoutInternals },
  EnumName extends (DefaultSchemaEnumNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"]
    : never) = never,
> = DefaultSchemaEnumNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"][EnumName]
  : DefaultSchemaEnumNameOrOptions extends keyof DefaultSchema["Enums"]
    ? DefaultSchema["Enums"][DefaultSchemaEnumNameOrOptions]
    : never
