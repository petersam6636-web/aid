/**
 * Verified server-side creator profile knowledge for BuzAid ai.
 *
 * Strictly contains confirmed facts only — zero technical stack disclosure,
 * zero private architecture details, and zero invented qualifications or links.
 */

export const CREATOR_PROFILE = {
  name: "Solomon Arthur",
  profession: "Software developer",
  school: "Mount Zion Methodist School",
  schoolLocation: "Yamoransa, Central Region, Ghana",
  educationBackground:
    "Attended basic school at Mount Zion Methodist School, Yamoransa.",
  originConfirmed: false,
  mainInterest:
    "Identifying everyday challenges and building practical digital solutions that make life easier for individuals, businesses and communities.",
  vision:
    "Solomon Arthur is interested in identifying everyday challenges and building practical digital solutions that make life easier for individuals, businesses and communities.",
  interests: [
    "Identifying everyday challenges",
    "Building useful websites and applications",
    "Creating practical digital solutions for individuals, businesses and communities",
    "Making services easier to access",
    "Helping businesses operate more efficiently",
    "Improving education through technology",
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

  // Creator / founder / developer / person behind BuzAid phrasing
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

  // Creator attributes: school, education, origin/hometown, residence, vision, interests, other projects
  if (
    /\b(creator|developer|founder|solomon|arthur|his|him)\b/.test(text) &&
    /\b(school|basic\s+school|attend\w*|study|studied|education\w*|from|origin|birth\s*place|born|location|hometown|home\s+town|live\w*|reside\w*|residence|vision|goal|mission|interest\w*|passion|care\s+about|other\s+projects?|also\s+(?:build|built|work|make)|associated\s+with|easeway)\b/.test(
      text,
    )
  ) {
    return true;
  }

  if (/\b(easeway|househub|mount\s+zion\s+methodist)\b/.test(text)) {
    return true;
  }

  return false;
}

/**
 * Returns a verified, concise local response for unambiguous standalone creator
 * questions so the assistant answers instantly without spending Gemini quota.
 * Returns null for nuanced, compound, or follow-up questions so Gemini handles them.
 */
export function tryAnswerCreatorQuestionLocally(rawMessage: string): string | null {
  if (!isCreatorIdentityQuestion(rawMessage)) return null;

  const normalized = rawMessage
    .trim()
    .toLowerCase()
    .replace(/[?!.,]+$/g, "")
    .replace(/\s+/g, " ");

  // Let compound / multi-question / long nuanced prompts go to Gemini with corrected profile
  const questionMarkCount = (rawMessage.match(/\?/g) ?? []).length;
  if (normalized.length > 90 || questionMarkCount > 1) return null;
  if (/\b(and\s+(?:where|what|who|how|which)|compare|tell\s+me\s+everything|full\s+bio)\b/.test(normalized)) {
    return null;
  }

  // Specific attribute checks FIRST (avoid over-matching broad "creator" patterns)
  // 1a. Explicitly asking if Solomon Arthur is from Yamoransa
  if (
    /\byamoransa\b/.test(normalized) &&
    /\b(from|hometown|home\s+town|born|origin|live|stay|reside)\b/.test(normalized)
  ) {
    return "Yamoransa is the location of Mount Zion Methodist School, where Solomon Arthur attended basic school. His hometown or place of origin has not been confirmed in my available information.";
  }

  // 1b. Where is the developer from / hometown / birthplace / residence (unconfirmed)
  if (
    /\b(where\s+is\s+(?:the\s+|your\s+)?(?:creator|developer|founder|solomon(?:\s+arthur)?|he)\s+from|hometown|home\s+town|place\s+of\s+origin|birth\s*place|where\s+was\s+(?:he|solomon|the\s+developer|the\s+creator)\s+born|where\s+does\s+(?:he|solomon|the\s+developer|the\s+creator)\s+(?:come\s+from|live|stay|reside)|come\s+from)\b/.test(
      normalized,
    )
  ) {
    return "His hometown or place of origin has not been confirmed in my available information.";
  }

  // 2. School / education attended
  if (
    /\b(school|basic\s+school|education|educational\s+background|where\s+did\s+(?:he|solomon|the\s+developer|the\s+creator|the\s+founder)\s+(?:attend|study|go\s+to\s+school)|what\s+school|which\s+school)\b/.test(
      normalized,
    )
  ) {
    return "He attended Mount Zion Methodist School in Yamoransa, Central Region, Ghana.";
  }

  // 3. Vision / mission / goal
  if (/\b(vision|mission|goal)\b/.test(normalized)) {
    return CREATOR_PROFILE.vision;
  }

  // 4. Interests / passion
  if (/\b(interest\w*|passion|care\s+about)\b/.test(normalized)) {
    return "Solomon Arthur is interested in identifying everyday challenges, building useful websites and applications, making services easier to access, helping businesses operate more efficiently, and improving education through technology.";
  }

  // 5. Known projects / Easeway / HouseHub
  if (/\beaseway\b/.test(normalized) && !/\bhousehub\b/.test(normalized)) {
    return "Easeway is an educational application by Solomon Arthur designed to help teachers organize student assessments and report cards.";
  }
  if (/\bhousehub\b/.test(normalized) && !/\beaseway\b/.test(normalized)) {
    return "HouseHub is a project associated with Solomon Arthur.";
  }
  if (/\b(other\s+projects?|associated\s+with|also\s+(?:built|build|made))\b/.test(normalized)) {
    return "In addition to BuzAid, Solomon Arthur is associated with Easeway (an educational app that helps teachers organize student assessments and report cards), HouseHub, and other projects.";
  }

  // 6. Who is Solomon Arthur?
  if (/\bwho\s+is\s+solomon(?:\s+arthur)?\b/.test(normalized)) {
    return "Solomon Arthur is a software developer who attended basic school at Mount Zion Methodist School, located in Yamoransa in Ghana's Central Region.";
  }

  // 7. Who created / developed / built / founded BuzAid?
  if (
    /\b(who\s+(?:created|made|built|developed|founded|is\s+behind|is\s+responsible\s+for|designed|invented|started)|brain\s+behind|person\s+behind|who\s+is\s+(?:the\s+|your\s+)?(?:creator|developer|founder|maker|author)|buzaid'?s\s+(?:creator|developer|founder))\b/.test(
      normalized,
    )
  ) {
    return "BuzAid was created and developed by Solomon Arthur, a software developer who attended Mount Zion Methodist School in Yamoransa, Central Region, Ghana.";
  }

  return null;
}

const CACHED_CREATOR_KNOWLEDGE_BLOCK = (() => {
  const projectList = CREATOR_PROFILE.knownProjects
    .map((p) => `${p.name} (${p.description})`)
    .join("; ");
  const moreProjectsNote = CREATOR_PROFILE.hasMoreProjects
    ? "; and many more projects."
    : ".";

  return [
    "CREATOR PROFILE (confirmed facts — answer creator questions naturally, concisely, and only for what was asked; do not repeat the full bio unnecessarily):",
    `- Name: ${CREATOR_PROFILE.name}.`,
    `- Profession: ${CREATOR_PROFILE.profession}.`,
    `- School attended: ${CREATOR_PROFILE.school} (located in ${CREATOR_PROFILE.schoolLocation}).`,
    `- Educational background: ${CREATOR_PROFILE.educationBackground}`,
    "- Hometown / place of origin / birthplace / current residence: NOT confirmed. CRITICAL: Do NOT say Solomon Arthur comes from Yamoransa or treat Yamoransa as his hometown, birthplace, or residence — Yamoransa is ONLY the location of the school he attended. If asked where he is from, reply: \"His hometown or place of origin has not been confirmed in my available information.\"",
    `- Main interest: ${CREATOR_PROFILE.mainInterest}`,
    `- Areas of interest: ${CREATOR_PROFILE.interests.join("; ")}.`,
    `- Vision: ${CREATOR_PROFILE.vision}`,
    `- Known projects: ${projectList}${moreProjectsNote}`,
    "- Privacy & accuracy rules for creator questions: NEVER disclose or volunteer programming languages, frameworks, frontend/backend/database technologies, hosting/deployment platforms, API providers, AI dev tools, internal workflows, or private technical architecture. NEVER invent hometown, birthplace, residence, university degrees, extra qualifications, employment history, awards, partnerships, contact details, additional projects, or completion status. Do NOT claim to know anyone's private personal relationships, social-media friends lists (e.g. Facebook friends), or personal details outside confirmed BuzAid data. If asked anything outside these confirmed details, state honestly that you don't have that confirmed information.",
  ].join("\n");
})();

export function buildCreatorKnowledgePromptBlock(): string {
  return CACHED_CREATOR_KNOWLEDGE_BLOCK;
}
