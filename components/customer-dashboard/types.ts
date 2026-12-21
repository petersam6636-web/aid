
export type CustomerProfile = {
  name: string;
  photo: string | null;
};

export type QueueStatus =
  | "waiting"
  | "called"
  | "served"
  | "cancelled";

export type QueueCardData = {
  id: string;
  queueCode: string;
  serviceName: string;
  businessName: string;
  createdAt: string;
  status: QueueStatus;
  position?: number | null;
  peopleAhead?: number | null;
  estimatedWait?: string | null;
};

export type QueueCustomerPreview = {
  id: string;
  userId?: string | null;
  projectId?: string;
  customerName: string;
  photoUrl: string | null;
  phoneNumber: string | null;
  userMode?: "phone" | "phoneless";
  serviceName: string;
  joinedAt: string;
  served: boolean;
  status: "waiting" | "called";
};

export type QueueServiceOption = {
  id: string;
  name: string;
};

export type QueueActivityPoint = {
  label: string;
  queues: number;
};

export type QueueStatusCounts = {
  waiting: number;
  called: number;
  served: number;
  cancelled: number;
};

export type ServedQueueHistoryItem = {
  id: string;
  customerName: string;
  queueCode: string;
  serviceName: string;
  servedAt: string;
};

export type CancelledQueueHistoryItem = {
  id: string;
  customerName: string;
  queueCode: string;
  serviceName: string;
  cancelledAt: string;
};

export type BusinessPreview = {
  id: string;
  businessName: string;
  category: string;
  city?: string | null;
  photoUrl?: string | null;
  href?: string;
};

export type PopularService = {
  serviceName: string;
  queueCount: number;
};

export type SavedBusinessPreview = BusinessPreview;

export type MessagePreview = {
  id: string;
  conversationId: string;
  senderName: string;
  senderPhoto?: string | null;
  preview: string;
  createdAt: string;
  unreadCount?: number;
  href?: string;
};

export type CustomerActivityItem = {
  id: string;
  title: string;
  description: string;
  createdAt: string;
  status?: "success" | "pending" | "cancelled" | "info";
};

export type BusinessOperationsSummary = {
  queuesToday: number;
  servedToday: number;
  waiting: number;
  cancelledToday: number;
};

export type CustomerDashboardProps = {
  profile: CustomerProfile;
  inboxHref: string;
  isBusinessOwner: boolean;
  businessName: string | null;
  businessProjectId: string | null;
  businessServices: QueueServiceOption[];

  currentQueue: QueueCardData | null;

  activeQueues: number;
  completedQueues: number;
  servedQueueHistory: ServedQueueHistoryItem[];
  cancelledQueueHistory: CancelledQueueHistoryItem[];
  queueCustomers: QueueCustomerPreview[];
  queueCustomersLoading: boolean;
  queueCustomersError: string | null;

  queueActivity: QueueActivityPoint[];
  queueStatus: QueueStatusCounts;

  businesses: BusinessPreview[];
  popularServices: PopularService[];

  savedBusinesses: SavedBusinessPreview[];

  messages: MessagePreview[];
  unreadMessages: number;

  recentActivity: CustomerActivityItem[];
  businessOperations: BusinessOperationsSummary;
};