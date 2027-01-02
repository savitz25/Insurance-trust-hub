export type Json =
  | string
  | number
  | boolean
  | null
  | { [key: string]: Json | undefined }
  | Json[];

export type ProviderType = 'independent_agent' | 'brokerage' | 'specialist';

export type ReviewStatus = 'pending' | 'approved' | 'rejected';

export type AgencyListingRequestStatus =
  | 'received'
  | 'needs_info'
  | 'verifying'
  | 'approved'
  | 'rejected'
  | 'withdrawn';

export interface LicenseEntry {
  state: string;
  license_number: string;
  type: string;
  verification_url: string;
  /** Phase 6B1 provenance */
  source?: string;
  checkedAt?: string;
  method?: 'manual' | 'automated' | 'operator_submitted' | 'seed';
  notes?: string;
  status?: 'verified' | 'pending' | 'unavailable' | 'seed' | 'suppressed';
  identityMatchAccepted?: boolean;
  /** ISO date or timestamp. Null/absent means no expiration is on file. */
  expires_at?: string | null;
  /** Per-license residency. Contact.residency stays the legacy single flag. */
  residency?: 'resident' | 'non_resident' | null;
}

/**
 * Info-only license text. Never a badge, never a trust input, never JSON-LD.
 * Stored on license_info jsonb — no schema migration.
 */
export interface InformationalLicense {
  state: string;
  license_number: string;
  /** Class / record label, e.g. "Surplus Lines Agency". */
  type?: string;
  issued_at?: string | null;
  source?: string;
  notes?: string;
}

export interface LicenseInfo {
  licenses: LicenseEntry[];
  /** Plain-text records. Not badges and not trust-state inputs. */
  informational?: InformationalLicense[];
  /** Ops audit trail (append-only preferred) */
  audit?: Array<{
    at: string;
    method: string;
    action: string;
    notes?: string;
    license_number?: string;
  }>;
}

export interface ContactAddress {
  street: string;
  city: string;
  state: string;
  zip: string;
}

export interface ContactInfo {
  phone?: string;
  email?: string;
  website?: string;
  address?: ContactAddress;
  /**
   * Phase 4 — DFS launch geography (structured; preferred over short_description tags).
   * display e.g. "Duval"; normalized e.g. "DUVAL" / "MIAMI-DADE".
   */
  county?: string;
  county_normalized?: string;
  launch_county_id?: string;
  /** Phase 8 — Texas TDI launch market id (houston, dallas, fort_worth, austin, san_antonio) */
  launch_market_id?: string;
  /** NV-1 — resident vs non-resident NV license. Home state is metadata only. */
  residency?: 'resident' | 'non_resident';
  home_address_state?: string;
  /** Phase 6B2 — Google/BBB snapshots nested under contact jsonb */
  enrichment?: import('@/lib/enrichment/types').ProviderEnrichment;
  /**
   * Phase 6A — Florida DFS appointment regulatory snapshot (denormalized for public read).
   * Not an endorsement; never used for ranking.
   */
  appointment_snapshot?: import('@/lib/dfs/appointments').ProviderAppointmentSnapshot;
  /**
   * Business-supplied contact card. Not a regulator record.
   * Shape is parsed in lib/providers/business-supplied.ts.
   */
  business_supplied?: import('@/lib/providers/business-supplied').BusinessSuppliedInput | null;
}

export type Database = {
  public: {
    Tables: {
      providers: {
        Row: {
          id: string;
          slug: string;
          name: string;
          provider_type: ProviderType;
          categories: string[];
          states_licensed: string[];
          cities: string[];
          license_info: LicenseInfo;
          specialties: string[];
          rating: number;
          review_count: number;
          years_in_business: number | null;
          relocation_experience: boolean;
          verified: boolean;
          description: string | null;
          short_description: string | null;
          contact: ContactInfo;
          created_at: string;
          updated_at: string;
          /** Generated STORED from contact.address.zip. Query this so PostgREST can use btree. */
          address_zip?: string | null;
          /** Generated STORED from contact.launch_county_id. Query this so PostgREST can use btree. */
          launch_county_id?: string | null;
        };
        Insert: {
          id?: string;
          slug: string;
          name: string;
          provider_type: ProviderType;
          categories?: string[];
          states_licensed?: string[];
          cities?: string[];
          license_info?: LicenseInfo;
          specialties?: string[];
          rating?: number;
          review_count?: number;
          years_in_business?: number | null;
          relocation_experience?: boolean;
          verified?: boolean;
          description?: string | null;
          short_description?: string | null;
          contact?: ContactInfo;
          created_at?: string;
          updated_at?: string;
        };
        Update: {
          id?: string;
          slug?: string;
          name?: string;
          provider_type?: ProviderType;
          categories?: string[];
          states_licensed?: string[];
          cities?: string[];
          license_info?: LicenseInfo;
          specialties?: string[];
          rating?: number;
          review_count?: number;
          years_in_business?: number | null;
          relocation_experience?: boolean;
          verified?: boolean;
          description?: string | null;
          short_description?: string | null;
          contact?: ContactInfo;
          created_at?: string;
          updated_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: 'provider_discovery_membership_provider_id_fkey';
            columns: ['id'];
            isOneToOne: false;
            referencedRelation: 'provider_discovery_membership';
            referencedColumns: ['provider_id'];
          },
        ];
      };
      provider_discovery_membership: {
        Row: {
          provider_id: string;
          jurisdiction: string;
          discovery_class: 'agency' | 'title' | 'excluded' | 'held' | 'unresolved' | 'producer';
          classification_evidence: 'class' | 'loa_only' | 'absent';
          license_numbers_folded: string[];
          source_table: string;
          source_record_id: string;
          policy_version: string;
          projected_at: string;
        };
        Insert: {
          provider_id: string;
          jurisdiction: string;
          discovery_class: 'agency' | 'title' | 'excluded' | 'held' | 'unresolved' | 'producer';
          classification_evidence: 'class' | 'loa_only' | 'absent';
          license_numbers_folded?: string[];
          source_table: string;
          source_record_id: string;
          policy_version: string;
          projected_at?: string;
        };
        Update: {
          provider_id?: string;
          jurisdiction?: string;
          discovery_class?: 'agency' | 'title' | 'excluded' | 'held' | 'unresolved' | 'producer';
          classification_evidence?: 'class' | 'loa_only' | 'absent';
          license_numbers_folded?: string[];
          source_table?: string;
          source_record_id?: string;
          policy_version?: string;
          projected_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: 'provider_discovery_membership_provider_id_fkey';
            columns: ['provider_id'];
            isOneToOne: false;
            referencedRelation: 'providers';
            referencedColumns: ['id'];
          },
        ];
      };
      provider_discovery_projection_status: {
        Row: {
          id: number;
          policy_version: string;
          backfill_completed_at: string | null;
          counts_verified_at: string | null;
          access_granted_at: string | null;
          refresh_installed_at: string | null;
          final_verified_at: string | null;
        };
        Insert: {
          id: number;
          policy_version: string;
          backfill_completed_at?: string | null;
          counts_verified_at?: string | null;
          access_granted_at?: string | null;
          refresh_installed_at?: string | null;
          final_verified_at?: string | null;
        };
        Update: {
          id?: number;
          policy_version?: string;
          backfill_completed_at?: string | null;
          counts_verified_at?: string | null;
          access_granted_at?: string | null;
          refresh_installed_at?: string | null;
          final_verified_at?: string | null;
        };
        Relationships: [];
      };
      reviews: {
        Row: {
          id: string;
          provider_id: string;
          author_name: string;
          author_location: string | null;
          rating: number;
          title: string | null;
          content: string;
          status: ReviewStatus;
          created_at: string;
        };
        Insert: {
          id?: string;
          provider_id: string;
          author_name: string;
          author_location?: string | null;
          rating: number;
          title?: string | null;
          content: string;
          status?: ReviewStatus;
          created_at?: string;
        };
        Update: {
          id?: string;
          provider_id?: string;
          author_name?: string;
          author_location?: string | null;
          rating?: number;
          title?: string | null;
          content?: string;
          status?: ReviewStatus;
          created_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: 'reviews_provider_id_fkey';
            columns: ['provider_id'];
            isOneToOne: false;
            referencedRelation: 'providers';
            referencedColumns: ['id'];
          },
        ];
      };
      leads: {
        Row: {
          id: string;
          provider_id: string | null;
          name: string;
          email: string;
          phone: string | null;
          message: string | null;
          insurance_types: string[];
          destination: string | null;
          source: string | null;
          created_at: string;
        };
        Insert: {
          id?: string;
          provider_id?: string | null;
          name: string;
          email: string;
          phone?: string | null;
          message?: string | null;
          insurance_types?: string[];
          destination?: string | null;
          source?: string | null;
          created_at?: string;
        };
        Update: {
          id?: string;
          provider_id?: string | null;
          name?: string;
          email?: string;
          phone?: string | null;
          message?: string | null;
          insurance_types?: string[];
          destination?: string | null;
          source?: string | null;
          created_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: 'leads_provider_id_fkey';
            columns: ['provider_id'];
            isOneToOne: false;
            referencedRelation: 'providers';
            referencedColumns: ['id'];
          },
        ];
      };
      agency_listing_requests: {
        Row: {
          id: string;
          created_at: string;
          updated_at: string;
          status: AgencyListingRequestStatus;
          legal_name: string;
          dba_name: string | null;
          license_state: string;
          license_number: string | null;
          npn: string | null;
          street: string | null;
          city: string | null;
          address_state: string | null;
          zip: string | null;
          phone: string | null;
          work_email: string;
          website: string | null;
          lines_of_authority: string[];
          authorized: boolean;
          notes: string | null;
          source: string;
          submitter_name: string | null;
          claimed_signals: Json;
          ops_notes: string | null;
          rejection_reason: string | null;
          verified_license_state: string | null;
          verified_license_number: string | null;
          verified_at: string | null;
          provider_id: string | null;
        };
        Insert: {
          id?: string;
          created_at?: string;
          updated_at?: string;
          status?: AgencyListingRequestStatus;
          legal_name: string;
          dba_name?: string | null;
          license_state: string;
          license_number?: string | null;
          npn?: string | null;
          street?: string | null;
          city?: string | null;
          address_state?: string | null;
          zip?: string | null;
          phone?: string | null;
          work_email: string;
          website?: string | null;
          lines_of_authority?: string[];
          authorized?: boolean;
          notes?: string | null;
          source?: string;
          submitter_name?: string | null;
          claimed_signals?: Json;
          ops_notes?: string | null;
          rejection_reason?: string | null;
          verified_license_state?: string | null;
          verified_license_number?: string | null;
          verified_at?: string | null;
          provider_id?: string | null;
        };
        Update: {
          id?: string;
          created_at?: string;
          updated_at?: string;
          status?: AgencyListingRequestStatus;
          legal_name?: string;
          dba_name?: string | null;
          license_state?: string;
          license_number?: string | null;
          npn?: string | null;
          street?: string | null;
          city?: string | null;
          address_state?: string | null;
          zip?: string | null;
          phone?: string | null;
          work_email?: string;
          website?: string | null;
          lines_of_authority?: string[];
          authorized?: boolean;
          notes?: string | null;
          source?: string;
          submitter_name?: string | null;
          claimed_signals?: Json;
          ops_notes?: string | null;
          rejection_reason?: string | null;
          verified_license_state?: string | null;
          verified_license_number?: string | null;
          verified_at?: string | null;
          provider_id?: string | null;
        };
        Relationships: [
          {
            foreignKeyName: 'agency_listing_requests_provider_id_fkey';
            columns: ['provider_id'];
            isOneToOne: false;
            referencedRelation: 'providers';
            referencedColumns: ['id'];
          },
        ];
      };
      admin_profiles: {
        Row: {
          id: string;
          email: string;
          full_name: string | null;
          role: 'admin';
          created_at: string;
          updated_at: string;
        };
        Insert: {
          id: string;
          email: string;
          full_name?: string | null;
          role?: 'admin';
          created_at?: string;
          updated_at?: string;
        };
        Update: {
          id?: string;
          email?: string;
          full_name?: string | null;
          role?: 'admin';
          created_at?: string;
          updated_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: 'admin_profiles_id_fkey';
            columns: ['id'];
            isOneToOne: true;
            referencedRelation: 'users';
            referencedColumns: ['id'];
          },
        ];
      };
      insurance_user_profiles: {
        Row: {
          id: string;
          email: string;
          full_name: string | null;
          marketing_opt_in: boolean;
          created_at: string;
          updated_at: string;
        };
        Insert: {
          id: string;
          email: string;
          full_name?: string | null;
          marketing_opt_in?: boolean;
          created_at?: string;
          updated_at?: string;
        };
        Update: {
          id?: string;
          email?: string;
          full_name?: string | null;
          marketing_opt_in?: boolean;
          created_at?: string;
          updated_at?: string;
        };
        Relationships: [];
      };
      saved_providers: {
        Row: {
          id: string;
          user_id: string;
          provider_slug: string;
          provider_name: string;
          notes: string | null;
          created_at: string;
        };
        Insert: {
          id?: string;
          user_id: string;
          provider_slug: string;
          provider_name: string;
          notes?: string | null;
          created_at?: string;
        };
        Update: {
          id?: string;
          user_id?: string;
          provider_slug?: string;
          provider_name?: string;
          notes?: string | null;
          created_at?: string;
        };
        Relationships: [];
      };
      drug_baskets: {
        Row: {
          id: string;
          user_id: string;
          name: string;
          created_at: string;
          updated_at: string;
        };
        Insert: {
          id?: string;
          user_id: string;
          name?: string;
          created_at?: string;
          updated_at?: string;
        };
        Update: {
          id?: string;
          user_id?: string;
          name?: string;
          created_at?: string;
          updated_at?: string;
        };
        Relationships: [];
      };
      drug_basket_items: {
        Row: {
          id: string;
          basket_id: string;
          name: string;
          strength: string;
          form: string;
          dosage: string;
          quantity: string | null;
          notes: string | null;
          sort_order: number;
          created_at: string;
        };
        Insert: {
          id?: string;
          basket_id: string;
          name: string;
          strength?: string;
          form?: string;
          dosage?: string;
          quantity?: string | null;
          notes?: string | null;
          sort_order?: number;
          created_at?: string;
        };
        Update: {
          id?: string;
          basket_id?: string;
          name?: string;
          strength?: string;
          form?: string;
          dosage?: string;
          quantity?: string | null;
          notes?: string | null;
          sort_order?: number;
          created_at?: string;
        };
        Relationships: [];
      };
      saved_calculator_results: {
        Row: {
          id: string;
          user_id: string;
          calculator_id: string;
          title: string;
          snapshot: Json;
          created_at: string;
          zip?: string | null;
          state?: string | null;
          county?: string | null;
          used_live_marketplace?: boolean | null;
          plan_year?: number | null;
          updated_at?: string;
        };
        Insert: {
          id?: string;
          user_id: string;
          calculator_id: string;
          title: string;
          snapshot?: Json;
          created_at?: string;
          zip?: string | null;
          state?: string | null;
          county?: string | null;
          used_live_marketplace?: boolean | null;
          plan_year?: number | null;
          updated_at?: string;
        };
        Update: {
          id?: string;
          user_id?: string;
          calculator_id?: string;
          title?: string;
          snapshot?: Json;
          created_at?: string;
          zip?: string | null;
          state?: string | null;
          county?: string | null;
          used_live_marketplace?: boolean | null;
          plan_year?: number | null;
          updated_at?: string;
        };
        Relationships: [];
      };
    };
    Views: {
      [_ in never]: never;
    };
    Functions: {
      is_admin: {
        Args: Record<PropertyKey, never>;
        Returns: boolean;
      };
      update_provider_rating: {
        Args: {
          p_provider_id: string;
        };
        Returns: undefined;
      };
    };
    Enums: {
      provider_type: ProviderType;
      review_status: ReviewStatus;
    };
    CompositeTypes: {
      [_ in never]: never;
    };
  };
};

// Convenience type aliases
export type Provider = Database['public']['Tables']['providers']['Row'];
export type ProviderInsert = Database['public']['Tables']['providers']['Insert'];
export type ProviderUpdate = Database['public']['Tables']['providers']['Update'];

export type Review = Database['public']['Tables']['reviews']['Row'];
export type ReviewInsert = Database['public']['Tables']['reviews']['Insert'];
export type ReviewUpdate = Database['public']['Tables']['reviews']['Update'];

export type Lead = Database['public']['Tables']['leads']['Row'];
export type LeadInsert = Database['public']['Tables']['leads']['Insert'];
export type LeadUpdate = Database['public']['Tables']['leads']['Update'];

export type AgencyListingRequest = Database['public']['Tables']['agency_listing_requests']['Row'];
export type AgencyListingRequestInsert =
  Database['public']['Tables']['agency_listing_requests']['Insert'];
export type AgencyListingRequestUpdate =
  Database['public']['Tables']['agency_listing_requests']['Update'];

export type AdminProfile = Database['public']['Tables']['admin_profiles']['Row'];
export type AdminProfileInsert = Database['public']['Tables']['admin_profiles']['Insert'];
export type AdminProfileUpdate = Database['public']['Tables']['admin_profiles']['Update'];

export type InsuranceCategory =
  | 'homeowners'
  | 'auto'
  | 'health'
  | 'medicare'
  | 'renters';