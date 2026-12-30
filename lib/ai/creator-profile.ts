/**
 * Verified server-side creator profile knowledge for BuzAid ai.
 *
 * Strictly contains confirmed facts only — zero technical stack disclosure,
 * zero private architecture details, and zero invented qualifications or links.
 */

export const CREATOR_PROFILE = {
  name: "Solomon Arthur",
  location: "Yamoransa, Ghana",
  school: "Mount Zion Methodist School, Yamoransa",
  profession: "Software developer",
  mainInterest:
    "Building useful websites and applications that solve real-life problems in society.",
  vision:
    "Continuously identifying everyday challenges and developing practical digital solutions that make life easier for individuals, businesses, and communities.",
  interests: [
    "Identifying problems in everyday life",
    "Building useful websites and applications",
    "Creating practical digital solutions",
    "Making services easier to access",
    "Helping businesses operate more efficiently",
    "Improving education through technology",
    "Exploring innovative ideas that benefit society",
  ],
  knownProjects: [
    {
      name: "BuzAid",
      description: "A business and queue management application.",
    },
    {
      name: "Easeway",
      description:
        "An educational application designed to help teachers organize student assessments and report cards.",
    },
    {
      name: "HouseHub",
      description: "A project associated with Solomon Arthur.",
    },
  ],
  hasMoreProjects: true,
} as const;

export function isCreatorIdentityQuestion(rawMessage: string): boolean {
  const text = rawMessage.trim().toLowerCase();
  if (!text) return false;

  // Avoid catching business/customer questions mentioning "project" generically
  if (
    /\b(sales?|sold|revenue|expenses?|debts?|owes?|queues?|waiting|served|cancelled|inbox|unread|record|save)\b/.test(
      text,
    )
  ) {
    return false;
  }

  // Direct mention of creator name
  if (/\bsolomon\s+arthur\b/.test(text)) {
    return true;
  }

  // Creator / founder / developer / brain behind BuzAid phrasing
  if (
    /\b(who\s+(?:created|made|built|developed|founded|is\s+behind|is\s+responsible\s+for|owns?|designed|invented|started)|brain\s+behind|person\s+behind|who\s+is\s+(?:the\s+)?(?:creator|developer|founder|maker|owner\s+of\s+buzaid|author))\b/.test(
      text,
    ) &&
    /\b(buzaid|this|app|application|platform|system|website|tool|software|it|you)\b/.test(
      text,
    )
  ) {
    return true;
  }

  // Bare creator/founder/developer references without needing "buzaid"
  if (
    /\b(the\s+creator|the\s+developer|the\s+founder|your\s+creator|your\s+developer|your\s+founder|buzaid'?s\s+(?:creator|developer|founder)|about\s+(?:the\s+)?(?:creator|developer|founder)|who\s+is\s+the\s+developer|who\s+is\s+the\s+creator|who\s+is\s+the\s+founder)\b/.test(
      text,
    )
  ) {
    return true;
  }

  // Creator attributes: school, hometown, vision, interests, other projects
  if (
    /\b(creator|developer|founder|solomon|arthur|his|him)\b/.test(text) &&
    /\b(school|attend|study|education|from|location|hometown|live|vision|goal|mission|interest|passion|care\s+about|other\s+projects?|also\s+(?:build|built|work|make)|associated\s+with|easeway)\b/.test(
      text,
    )
  ) {
    return true;
  }

  if (/\b(easeway|househub)\b/.test(text)) {
    return true;
  }

  return false;
}

export function buildCreatorKnowledgePromptBlock(): string {
  const projectList = CREATOR_PROFILE.knownProjects
    .map((p) => `${p.name} (${p.description})`)
    .join("; ");
  const moreProjectsNote = CREATOR_PROFILE.hasMoreProjects
    ? "; and many more projects."
    : ".";

  return [
    "CREATOR PROFILE (confirmed facts — answer creator questions naturally, concisely, and only for what was asked; do not repeat the full bio unnecessarily):",
    `- Creator & developer: ${CREATOR_PROFILE.name}, a ${CREATOR_PROFILE.profession.toLowerCase()} from ${CREATOR_PROFILE.location}.`,
    `- School attended: ${CREATOR_PROFILE.school}.`,
    `- Main interest: ${CREATOR_PROFILE.mainInterest}`,
    `- Areas of interest: ${CREATOR_PROFILE.interests.join("; ")}.`,
    `- Vision: ${CREATOR_PROFILE.vision}`,
    `- Known projects: ${projectList}${moreProjectsNote}`,
    "- Privacy & accuracy rules for creator questions: NEVER disclose or volunteer programming languages, frameworks, frontend/backend/database technologies, hosting/deployment platforms, API providers, AI dev tools, internal workflows, or private technical architecture. NEVER invent university degrees, extra qualifications, employment history, awards, partnerships, contact details, additional projects, or completion status. Do NOT claim to know anyone's private personal relationships, social-media friends lists (e.g. Facebook friends), or personal details outside confirmed BuzAid data. If asked anything outside these confirmed details, state honestly that you don't have that confirmed information.",
  ].join("\n");
}
