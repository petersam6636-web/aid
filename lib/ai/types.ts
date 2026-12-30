export type MessagePriority = "high" | "normal" | "low";

export type AIMonitoringSettings = {
  enabled: boolean;
  highPriorityAlerts: boolean;
  normalPriorityAlerts: boolean;
  unansweredReminders: boolean;
  reminderMinutes: 5 | 15 | 30 | 60;
  replySuggestions: boolean;
  inAppPopups: boolean;
  browserNotifications: boolean;
  pushNotifications: boolean;
};

export const defaultAIMonitoringSettings: AIMonitoringSettings = {
  enabled: true,
  highPriorityAlerts: true,
  normalPriorityAlerts: true,
  unansweredReminders: true,
  reminderMinutes: 15,
  replySuggestions: true,
  inAppPopups: true,
  browserNotifications: false,
  pushNotifications: false,
};

export type AnalyzedMessageResult = {
  messageId: string;
  conversationId: string;
  customerId: string;
  customerName: string;
  customerPhoto: string | null;
  messagePreview: string;
  fullMessage: string;
  createdAt: string;
  priority: MessagePriority;
  needsReply: boolean;
  isFollowUp: boolean;
  followUpCount: number;
  alreadyAnswered: boolean;
  category: string;
  reason: string;
  suggestedReply: string | null;
  skippedReason?: string;
};

export type ConversationStatusLabel =
  | "unread"
  | "read_unanswered"
  | "follow_up"
  | "answered";

export type UnansweredConversationItem = {
  conversationId: string;
  customerId: string;
  customerName: string;
  customerPhoto: string | null;
  lastMessage: string;
  lastMessageAt: string;
  unreadCount: number;
  isReadButUnanswered: boolean;
  isFollowUp: boolean;
  followUpCount: number;
  waitingMinutes: number;
  priority: MessagePriority;
  category: string;
  reason: string;
  suggestedReply: string | null;
  latestMessageId: string;
  status: ConversationStatusLabel;
};

export type AISummaryCounts = {
  high: number;
  normal: number;
  low: number;
  awaitingReply: number;
  unread: number;
  readUnanswered: number;
  followUps: number;
};

export type AISummaryResponse = {
  headline: string;
  answer: string;
  keyTakeaways: string[];
  counts: AISummaryCounts;
  items: UnansweredConversationItem[];
  generatedAt: string;
  query: string | null;
  aiError?: string | null;
};

export type AIReminderPopup = {
  id: string;
  title: string;
  message: string;
  priority: MessagePriority;
  count: number;
  conversationIds: string[];
  createdAt: string;
};

export type QuickReplyDraftPayload = {
  conversationId: string;
  draft: string;
  createdAt: number;
};

export const AI_QUICK_PROMPTS = [
  "Which messages need my attention?",
  "Show me important customer messages.",
  "Who is waiting for my reply?",
  "Summarize today's customer conversations.",
  "Are there any unanswered complaints?",
] as const;

export const REMINDER_TIMING_OPTIONS: Array<{
  value: AIMonitoringSettings["reminderMinutes"];
  label: string;
}> = [
  { value: 5, label: "5 min" },
  { value: 15, label: "15 min" },
  { value: 30, label: "30 min" },
  { value: 60, label: "60 min" },
];
