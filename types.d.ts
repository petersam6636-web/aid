

/* =========================================================
   BUZAID — SUPABASE DATABASE TYPES
   Generated from the supplied PostgreSQL schema.

   Actual Supabase tables:
   business_debts
   business_ledger
   project
   conversation_members
   conversations
   debt_payments
   keep_live
   links
   messages
   reports
   roles
   saved_businesses
   queue_code
   service_queues
   service_sub
   services
========================================================= */

/* =========================
   JSON TYPE
========================= */

export type Json =
  | string
  | number
  | boolean
  | null
  | { [key: string]: Json | undefined }
  | Json[];

export type ChatMessage = {
  id: string;
  conversation_id: string;
  sender_id: string;
  content: string | null;
  is_read: boolean;
  attachments: Json | null;
  user_deleted: boolean;
  link_deleted: boolean;
  created_at: string;
};

export type OpenChatResponse = {
  conversation_id: string;
  messages: ChatMessage[];
};

export type GetOrCreateChatParams = {
  p_login_user_id: string;
  p_member_user_id: string;
  p_project_id: string;
};

export type SendMultipleMessagesResponse = {
  success: boolean;
  sent_count: number;
  failed_count: number;
  total_recipients: number;
  results: Array<{
    user_id: string;
    conversation_id?: string;
    message_id?: string;
    status: "sent" | "failed";
    error?: string;
  }>;
};

export type NearbyServiceSub = {
  id: string;
  service_id: string;
  name: string;
  description: string | null;
  price: number | null;
  image_url: string | null;
  created_at: string | null;
  updated_at: string | null;
};

export type NearbyService = {
  id: string;
  project_id: string;
  service_name: string;
  category: string;
  description: string | null;
  price: number | null;
  image_url: string | null;
  created_at: string | null;
  updated_at: string | null;
  people_in_queue: number;
  people_served: number;
  service_sub: NearbyServiceSub[];
};

export type NearbyProject = {
  id: string;
  user_id: string | null;
  business_name: string;
  business_logo: string | null;
  category: string;
  description: string | null;
  working_hours: Json | null;
  latitude: number | null;
  longitude: number | null;
  country: string | null;
  city: string | null;
  town: string | null;
  village: string | null;
  suburb: string | null;
  created_at: string | null;
  updated_at: string | null;
  distance_meters: number | null;
  distance_km: number | null;
  people_in_queue: number;
  people_served: number;
  people_saved: number;
  services: NearbyService[];
};

/* =========================
   COMMON DATABASE TYPES
========================= */

type Relationship<
  ForeignKeyName extends string,
  Columns extends string[],
  ReferencedRelation extends string,
  ReferencedColumns extends string[],
  IsOneToOne extends boolean = false
> = {
  foreignKeyName: ForeignKeyName;
  columns: Columns;
  isOneToOne: IsOneToOne;
  referencedRelation: ReferencedRelation;
  referencedColumns: ReferencedColumns;
};

type Table<
  Row extends Record<string, unknown>,
  RequiredInsertKeys extends keyof Row,
  Relationships extends unknown[] = []
> = {
  Row: Row;
  Insert: Pick<Row, RequiredInsertKeys> &
    Partial<Omit<Row, RequiredInsertKeys>>;
  Update: Partial<Row>;
  Relationships: Relationships;
};

/* =========================
   CHECK-CONSTRAINT VALUES
========================= */

export type UserRole = "customer" | "user" | "admin";

export type DebtStatus =
  | "pending"
  | "partially_paid"
  | "paid";

export type LedgerType =
  | "sale"
  | "expense"
  | "income"
  | "debt"
  | "capital";

export type ReportStatus =
  | "pending"
  | "reviewing"
  | "resolved"
  | "rejected";

/* =========================
   BUSINESS DEBTS
   Supabase table: business_debts
========================= */

export type BusinessDebtsRow = {
  id: string;
  project_id: string;
  full_name: string;
  phone_number: string | null;
  amount: number;
  amount_paid: number;
  balance: number | null;
  image_url: string | null;
  ghana_card_image: string | null;
  description: string | null;
  due_date: string | null;
  status: DebtStatus;
  created_at: string;
  updated_at: string;
  paid_at?: string | null;
  service_mode: string | null;
};

/* =========================
   BUSINESS LEDGER
   Supabase table: business_ledger
========================= */

export type BusinessLedgerRow = {
  id: string;
  project_id: string;
  user_id: string;
  type: LedgerType;
  amount: number;
  description: string | null;
  service_mode: string | null;
  created_at: string;
};

/* =========================
   BUSINESS PROFILES
   Supabase table: project
========================= */

export type ProjectRow = {
  id: string;
  user_id: string;
  business_name: string;
  business_logo: string;
  category: string;
  description: string | null;
  working_hours: Json | null;
  latitude: number | null;
  longitude: number | null;
  country: string | null;
  city: string | null;
  town: string | null;
  village: string | null;
  suburb: string | null;
  created_at: string | null;
  updated_at: string | null;
};

/* =========================
   CONVERSATION MEMBERS
   Supabase table: conversation_members
========================= */

export type ConversationMembersRow = {
  id: string;
  conversation_id: string;
  user_id: string;
  project_id: string;
  created_at: string;
};

/* =========================
   CONVERSATIONS
   Supabase table: conversations
========================= */

export type ConversationsRow = {
  id: string;
  created_at: string;
};

/* =========================
   DEBT PAYMENTS
   Supabase table: debt_payments
========================= */

export type DebtPaymentsRow = {
  id: string;
  debt_id: string;
  amount: number;
  payment_method: string | null;
  note: string | null;
  created_at: string;
};

/* =========================
   KEEP LIVE
   Supabase table: keep_live
========================= */

export type KeepLiveRow = {
  id: string;
  updated_at: string;
};

/* =========================
   MESSAGES
   Supabase table: messages
========================= */

export type MessagesRow = {
  id: string;
  conversation_id: string;
  sender_id: string;
  content: string | null;
  is_read: boolean;
  attachments: Json | null;
  user_deleted: boolean;
  link_deleted: boolean;
  created_at: string;
};

export type UserMessagesRow = {
  id: string;
  admin_message_id: string | null;
  user_id: string;
  content: string;
  attachments: Json | null;
  conversation_id: string | null;
  is_read: boolean;
  created_at: string;
};

export type AdminMessageRow = {
  id: string;
  sender_id: string;
  content: string;
  attachments: Json | null;
  conversation_id: string | null;
  created_at: string;
};

export type PushSubscriptionRow = {
  id: string;
  user_id: string;
  fcm_token: string;
  device_name: string | null;
  created_at: string;
  updated_at: string;
};

/* =========================
   REPORTS
   Supabase table: reports
========================= */

export type ReportsRow = {
  id: string;
  user_id: string;
  project_id: string;
  service_id: string | null;
  reason: string;
  description: string | null;
  status: ReportStatus;
  created_at: string;
};

/* =========================
   ROLES
   Supabase table: roles
========================= */

export type RolesRow = {
  id: string;
  user_id: string;
  role: UserRole;
  user_name: string | null;
  photo: string | null;
  phone_number: string | null;
  created_at: string | null;
  updated_at: string | null;
};

/* =========================
   SAVED BUSINESSES
   Supabase table: saved_businesses
========================= */

export type SavedBusinessesRow = {
  id: string;
  user_id: string;
  project_id: string;
  created_at: string;
};

/* =========================
   SERVICE QUEUES
   Supabase table: service_queues
========================= */

export type ServiceQueuesRow = {
  id: string;
  user_id: string | null;
  name: string;
  phone_number: string | null;
  project_id: string;
  service_id: string;
  queue_code: string;
  pin_hash: string;
  served: boolean;
  userMode: QueueUserMode;
  served_at: string | null;
  created_at: string;
  cancelled: boolean;
  cancelled_at: string | null;
  called_at: string | null;
};

export type QueueCodeRow = {
  id: string;
  project_id: string;
  queue_code: string;
  created_at: string;
};

export type QueueUserMode = "phone" | "phoneless";

export type QueueServiceRequestStatus = "pending" | "approved" | "declined";

export type QueueServiceRequestsRow = {
  id: string;
  queue_id: string;
  project_id: string;
  customer_id: string;
  owner_id: string;
  status: QueueServiceRequestStatus;
  created_at: string;
  responded_at: string | null;
};

/* =========================
   PROJECT-USER LINKS
   Supabase table: links
========================= */

export type LinksRow = {
  id: string;
  user_id: string;
  link_user_id: string;
  created_at: string;
};

/* =========================
   SERVICE SUB
   Supabase table: service_sub
========================= */

export type ServiceSubRow = {
  id: string;
  service_id: string;
  name: string;
  description: string | null;
  price: number | null;
  image_url: string | null;
  created_at: string | null;
  updated_at: string | null;
};

/* =========================
   SERVICES
   Supabase table: services
========================= */

export type ServicesRow = {
  id: string;
  project_id: string;
  service_name: string;
  category: string;
  description: string | null;
  price: number | null;
  image_url: string | null;
  created_at: string | null;
  updated_at: string | null;
};

/* =========================================================
   DATABASE
========================================================= */

export type Database = {
  public: {
    Tables: {

      /* BUSINESS DEBTS */
      business_debts: Table<
        BusinessDebtsRow,
        "project_id" | "full_name" | "amount" | "image_url",
        [
          Relationship<
            "business_debts_project_id_fkey",
            ["project_id"],
            "project",
            ["id"]
          >
        ]
      >;

      /* BUSINESS LEDGER */
      business_ledger: Table<
        BusinessLedgerRow,
        "project_id" | "user_id" | "type" | "amount",
        [
          Relationship<
            "business_ledger_project_id_fkey",
            ["project_id"],
            "project",
            ["id"]
          >,
          Relationship<
            "business_ledger_user_id_fkey",
            ["user_id"],
            "users",
            ["id"]
          >
        ]
      >;

      /* BUSINESS PROFILES */
      project: Table<
        ProjectRow,
        "user_id" | "business_name" | "business_logo" | "category",
        [
          Relationship<
            "projects_user_id_fkey",
            ["user_id"],
            "users",
            ["id"],
            true
          >
        ]
      >;

      /* CONVERSATION MEMBERS */
      conversation_members: Table<
        ConversationMembersRow,
        "conversation_id" | "user_id" | "project_id",
        [
          Relationship<
            "conversation_members_conversation_id_fkey",
            ["conversation_id"],
            "conversations",
            ["id"]
          >,
          Relationship<
            "conversation_members_project_id_fkey",
            ["project_id"],
            "project",
            ["id"]
          >,
          Relationship<
            "conversation_members_user_id_fkey",
            ["user_id"],
            "users",
            ["id"]
          >
        ]
      >;

      /* CONVERSATIONS */
      conversations: Table<
        ConversationsRow,
        never
      >;

      /* DEBT PAYMENTS */
      debt_payments: Table<
        DebtPaymentsRow,
        "debt_id" | "amount",
        [
          Relationship<
            "debt_payments_debt_id_fkey",
            ["debt_id"],
            "business_debts",
            ["id"]
          >
        ]
      >;

      /* KEEP LIVE */
      keep_live: Table<
        KeepLiveRow,
        "id"
      >;

      /* PROJECT-USER LINKS */
      links: Table<
        LinksRow,
        "user_id" | "link_user_id"
      >;

      /* MESSAGES */
      messages: Table<
        MessagesRow,
        "conversation_id" | "sender_id",
        [
          Relationship<
            "messages_conversation_id_fkey",
            ["conversation_id"],
            "conversations",
            ["id"]
          >,
          Relationship<
            "messages_sender_id_fkey",
            ["sender_id"],
            "users",
            ["id"]
          >
        ]
      >;

      /* PLATFORM USER MESSAGES */
      user_messages: Table<
        UserMessagesRow,
        "user_id" | "content"
      >;

      /* PLATFORM ADMIN MESSAGES */
      admin_message: Table<
        AdminMessageRow,
        "sender_id" | "content"
      >;

      /* PUSH NOTIFICATION SUBSCRIPTIONS */
      push_subscriptions: Table<
        PushSubscriptionRow,
        "user_id" | "fcm_token"
      >;

      /* REPORTS */
      reports: Table<
        ReportsRow,
        "user_id" | "project_id" | "reason",
        [
          Relationship<
            "reports_project_id_fkey",
            ["project_id"],
            "project",
            ["id"]
          >,
          Relationship<
            "reports_service_id_fkey",
            ["service_id"],
            "services",
            ["id"]
          >,
          Relationship<
            "reports_user_id_fkey",
            ["user_id"],
            "users",
            ["id"]
          >
        ]
      >;

      /* QUEUE SERVICE REQUESTS */
      queue_service_requests: Table<
        QueueServiceRequestsRow,
        "queue_id" | "project_id" | "customer_id" | "owner_id",
        [
          Relationship<
            "queue_service_requests_project_id_fkey",
            ["project_id"],
            "project",
            ["id"]
          >,
          Relationship<
            "queue_service_requests_queue_id_fkey",
            ["queue_id"],
            "service_queues",
            ["id"]
          >
        ]
      >;

      /* ROLES */
      roles: Table<
        RolesRow,
        "user_id",
        [
          Relationship<
            "roles_user_id_fkey",
            ["user_id"],
            "users",
            ["id"],
            true
          >
        ]
      >;

      /* SAVED BUSINESSES */
      saved_businesses: Table<
        SavedBusinessesRow,
        "user_id" | "project_id",
        [
          Relationship<
            "saved_businesses_project_id_fkey",
            ["project_id"],
            "project",
            ["id"]
          >,
          Relationship<
            "saved_businesses_user_id_fkey",
            ["user_id"],
            "users",
            ["id"]
          >
        ]
      >;

      /* SERVICE QUEUES */
      service_queues: Table<
        ServiceQueuesRow,
        | "user_id"
        | "name"
        | "project_id"
        | "service_id"
        | "queue_code"
        | "pin_hash"
        | "userMode",
        [
          Relationship<
            "service_queues_project_id_fkey",
            ["project_id"],
            "project",
            ["id"]
          >,
          Relationship<
            "service_queues_service_id_fkey",
            ["service_id"],
            "services",
            ["id"]
          >,
          Relationship<
            "service_queues_user_id_fkey",
            ["user_id"],
            "users",
            ["id"]
          >
        ]
      >;

      /* PROJECT QUEUE CODES */
      queue_code: Table<
        QueueCodeRow,
        "project_id" | "queue_code",
        [
          Relationship<
            "queue_code_project_id_fkey",
            ["project_id"],
            "project",
            ["id"]
          >
        ]
      >;

      /* SERVICE SUB */
      service_sub: Table<
        ServiceSubRow,
        "service_id" | "name",
        [
          Relationship<
            "service_sub_service_id_fkey",
            ["service_id"],
            "services",
            ["id"]
          >
        ]
      >;

      /* SERVICES */
      services: Table<
        ServicesRow,
        "project_id" | "service_name" | "category",
        [
          Relationship<
            "services_project_id_fkey",
            ["project_id"],
            "project",
            ["id"]
          >
        ]
      >;
    };

    Views: Record<string, never>;
    Functions: {
      get_admin_database_usage: {
        Args: {
          p_limit_bytes?: number;
        };
        Returns: Json;
      };
      get_my_linked_members: {
        Args: Record<PropertyKey, never>;
        Returns: Json;
      };
      get_or_create_chat: {
        Args: GetOrCreateChatParams;
        Returns: Json;
      };
      get_nearby_projects: {
        Args: {
          p_latitude: number;
          p_longitude: number;
          p_radius_meters?: number;
          p_limit?: number;
          p_offset?: number;
        };
        Returns: Json;
      };
      send_multiple_messages: {
        Args: {
          p_message: Json;
          p_user_id: string;
          p_member_ids: string[];
        };
        Returns: Json;
      };
      remove_mutual_links: {
        Args: {
          p_project_id: string;
          p_link_user_id: string;
        };
        Returns: number;
      };
      serve_queue_from_qr: {
        Args: {
          p_project_id: string;
          p_customer_name: string;
          p_pin: string;
          p_queue_code: string;
        };
        Returns: string;
      };
      complete_queue_service_request: {
        Args: {
          p_request_id: string;
          p_customer_id: string;
          p_approved: boolean;
        };
        Returns: undefined;
      };
      update_my_role_to_user: {
        Args: Record<PropertyKey, never>;
        Returns: boolean;
      };
    };
    Enums: Record<string, never>;
    CompositeTypes: Record<string, never>;
  };
};

/* =========================================================
   EASY TYPE SHORTCUTS
========================================================= */

export type Tables<
  Name extends keyof Database["public"]["Tables"]
> = Database["public"]["Tables"][Name]["Row"];

export type TablesInsert<
  Name extends keyof Database["public"]["Tables"]
> = Database["public"]["Tables"][Name]["Insert"];

export type TablesUpdate<
  Name extends keyof Database["public"]["Tables"]
> = Database["public"]["Tables"][Name]["Update"];

/* COMMON SHORTCUTS */

export type BusinessDebt = Tables<"business_debts">;
export type BusinessLedger = Tables<"business_ledger">;
export type Project = Tables<"project">;
export type BusinessProfile = Project;
export type Conversation = Tables<"conversations">;
export type ConversationMember = Tables<"conversation_members">;
export type DebtPayment = Tables<"debt_payments">;
export type Message = Tables<"messages">;
export type Report = Tables<"reports">;
export type Role = Tables<"roles">;
export type SavedBusiness = Tables<"saved_businesses">;
export type QueueCode = Tables<"queue_code">;
export type ServiceQueue = Tables<"service_queues">;
export type ProjectUserLink = Tables<"links">;
export type Service = Tables<"services">;
export type ServiceSub = Tables<"service_sub">;
export type KeepLive = Tables<"keep_live">;
//    ddd      