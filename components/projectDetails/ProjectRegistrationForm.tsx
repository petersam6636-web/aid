"use client";

import ProjectDetailsForm from "@/components/projectDetails/ProjectDetailsForm";
import { createClient } from "@/lib/supabase/client";
import type { ProjectDetailsSubmission } from "./ProjectDetails.types";

export default function ProjectRegistrationForm({
  userId,
}: {
  userId: string;
}) {
  const handleSubmitProject = async (
    project: ProjectDetailsSubmission,
  ) => {
    const supabase = createClient();
    const {
      data: { user },
      error: authError,
    } = await supabase.auth.getUser();

    if (authError) throw authError;
    if (!user || user.id !== userId) {
      throw new Error("Your session changed. Please sign in again.");
    }

    const { error } = await supabase
      .from("project")
      .insert({ ...project, user_id: user.id });

    if (error) throw error;
  };

  return (
    <ProjectDetailsForm
      userId={userId}
      onSubmitProject={handleSubmitProject}
    />
  );
}
