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
    PostgrestVersion: "14.18"
  }
  public: {
    Tables: {
      ai_quota_global: {
        Row: {
          count: number
          day: string
          kind: Database["public"]["Enums"]["ai_quota_kind"]
        }
        Insert: {
          count?: number
          day: string
          kind: Database["public"]["Enums"]["ai_quota_kind"]
        }
        Update: {
          count?: number
          day?: string
          kind?: Database["public"]["Enums"]["ai_quota_kind"]
        }
        Relationships: []
      }
      ai_quota_user: {
        Row: {
          count: number
          day: string
          kind: Database["public"]["Enums"]["ai_quota_kind"]
          user_id: string
        }
        Insert: {
          count?: number
          day: string
          kind: Database["public"]["Enums"]["ai_quota_kind"]
          user_id: string
        }
        Update: {
          count?: number
          day?: string
          kind?: Database["public"]["Enums"]["ai_quota_kind"]
          user_id?: string
        }
        Relationships: []
      }
      deleted_stories: {
        Row: {
          completed_at: string | null
          deleted_at: string
          owner_id: string
          story_id: string
        }
        Insert: {
          completed_at?: string | null
          deleted_at?: string
          owner_id: string
          story_id: string
        }
        Update: {
          completed_at?: string | null
          deleted_at?: string
          owner_id?: string
          story_id?: string
        }
        Relationships: []
      }
      stories: {
        Row: {
          approved_at: string
          child_age: number
          id: string
          image_count: number
          language: string
          owner_id: string
          saved_at: string | null
          story: Json
          story_type: string
          title: string
          updated_at: string
        }
        Insert: {
          approved_at?: string
          child_age: number
          id: string
          image_count?: number
          language: string
          owner_id?: string
          saved_at?: string | null
          story: Json
          story_type?: string
          title?: string
          updated_at?: string
        }
        Update: {
          approved_at?: string
          child_age?: number
          id?: string
          image_count?: number
          language?: string
          owner_id?: string
          saved_at?: string | null
          story?: Json
          story_type?: string
          title?: string
          updated_at?: string
        }
        Relationships: []
      }
      story_shares: {
        Row: {
          created_at: string
          id: string
          owner_id: string
          revoked_at: string | null
          story_id: string
          token_ciphertext: string | null
          token_hash: string
        }
        Insert: {
          created_at?: string
          id?: string
          owner_id?: string
          revoked_at?: string | null
          story_id: string
          token_ciphertext?: string | null
          token_hash: string
        }
        Update: {
          created_at?: string
          id?: string
          owner_id?: string
          revoked_at?: string | null
          story_id?: string
          token_ciphertext?: string | null
          token_hash?: string
        }
        Relationships: [
          {
            foreignKeyName: "story_shares_story_id_fkey"
            columns: ["story_id"]
            isOneToOne: false
            referencedRelation: "stories"
            referencedColumns: ["id"]
          },
        ]
      }
    }
    Views: {
      [_ in never]: never
    }
    Functions: {
      begin_story_deletion: { Args: { _id: string }; Returns: string }
      can_write_story_folder: { Args: { _name: string }; Returns: boolean }
      finish_story_deletion: { Args: { _id: string }; Returns: string }
      list_orphaned_deletions: { Args: never; Returns: string[] }
      owns_deleted_story_folder: { Args: { _name: string }; Returns: boolean }
      owns_story_folder: { Args: { _name: string }; Returns: boolean }
      reserve_ai_quota: {
        Args: { _kind: string; _user: string }
        Returns: string
      }
      share_create: {
        Args: { _cipher: string; _hash: string; _owner: string; _story: string }
        Returns: {
          share_id: string
          status: string
          token_ciphertext: string
        }[]
      }
      share_resolve: {
        Args: { _hash: string }
        Returns: {
          owner_id: string
          story_id: string
        }[]
      }
      share_revoke: {
        Args: { _owner: string; _story: string }
        Returns: string
      }
      share_status: {
        Args: { _owner: string; _story: string }
        Returns: {
          status: string
          token_ciphertext: string
        }[]
      }
    }
    Enums: {
      ai_quota_kind: "story" | "illustration"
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

export type TablesInsert<
  DefaultSchemaTableNameOrOptions extends
    | keyof DefaultSchema["Tables"]
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never) = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"][TableName] extends {
      Insert: infer I
    }
    ? I
    : never
  : DefaultSchemaTableNameOrOptions extends keyof DefaultSchema["Tables"]
    ? DefaultSchema["Tables"][DefaultSchemaTableNameOrOptions] extends {
        Insert: infer I
      }
      ? I
      : never
    : never

export type TablesUpdate<
  DefaultSchemaTableNameOrOptions extends
    | keyof DefaultSchema["Tables"]
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never) = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"][TableName] extends {
      Update: infer U
    }
    ? U
    : never
  : DefaultSchemaTableNameOrOptions extends keyof DefaultSchema["Tables"]
    ? DefaultSchema["Tables"][DefaultSchemaTableNameOrOptions] extends {
        Update: infer U
      }
      ? U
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

export type CompositeTypes<
  PublicCompositeTypeNameOrOptions extends
    | keyof DefaultSchema["CompositeTypes"]
    | { schema: keyof DatabaseWithoutInternals },
  CompositeTypeName extends (PublicCompositeTypeNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"]
    : never) = never,
> = PublicCompositeTypeNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"][CompositeTypeName]
  : PublicCompositeTypeNameOrOptions extends keyof DefaultSchema["CompositeTypes"]
    ? DefaultSchema["CompositeTypes"][PublicCompositeTypeNameOrOptions]
    : never

export const Constants = {
  public: {
    Enums: {
      ai_quota_kind: ["story", "illustration"],
    },
  },
} as const
