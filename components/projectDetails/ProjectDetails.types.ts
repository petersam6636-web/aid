import type { Json } from "@/types";

export const PROJECT_STEPS = [
  {
    title: "Basic Information",
    description: "Let's start with some basic details about your business.",
  },
  {
    title: "Location",
    description: "Where is your business located?",
  },
  {
    title: "Details",
    description: "Add more details about your business location.",
  },
  {
    title: "Working Hours",
    description: "Set the days and hours your business operates.",
  },
  {
    title: "Review & Submit",
    description: "Review your information before creating your project.",
  },
] as const;

export const PROJECT_DAYS = [
  { key: "monday", label: "Monday" },
  { key: "tuesday", label: "Tuesday" },
  { key: "wednesday", label: "Wednesday" },
  { key: "thursday", label: "Thursday" },
  { key: "friday", label: "Friday" },
  { key: "saturday", label: "Saturday" },
  { key: "sunday", label: "Sunday" },
] as const;

export type ProjectDayKey =
  (typeof PROJECT_DAYS)[number]["key"];

export interface WorkingDay {
  [key: string]: Json | undefined;
  is_open: boolean;
  open: string;
  close: string;
}

export type ProjectWorkingHours = Record<string, WorkingDay> &
  Record<ProjectDayKey, WorkingDay>;

export interface ProjectDetailsFormData {
  business_name: string;
  business_logo: File | null;
  category: string;
  description: string;

  country: string;
  city: string;

  town: string;
  village: string;
  suburb: string;

  latitude: number | null;
  longitude: number | null;

  working_hours: ProjectWorkingHours;
}

export interface ProjectDetailsSubmission {
  user_id: string;

  business_name: string;
  business_logo: string;
  category: string;
  description: string | null;

  country: string | null;
  city: string | null;
  town: string | null;
  village: string | null;
  suburb: string | null;

  latitude: number | null;
  longitude: number | null;

  working_hours: ProjectWorkingHours;
}

export type LocationStatus =
  | "idle"
  | "loading"
  | "success"
  | "partial"
  | "error";

export type BasicInformationField =
  | "business_name"
  | "category"
  | "description";

export type LocationField =
  | "country"
  | "city";

export type DetailsField =
  | "town"
  | "village"
  | "suburb";

export interface ProjectDetailsFormProps {
  userId: string;

  onSubmitProject: (
    data: ProjectDetailsSubmission
  ) => Promise<void>;
}