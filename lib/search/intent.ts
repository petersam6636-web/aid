export type Coordinates = {
  latitude: number;
  longitude: number;
};

export type SearchServiceItem = {
  id: string;
  name: string;
  category: string;
  price: number | null;
  peopleInQueue: number;
  peopleServed: number;
  subServices: Array<{ id: string; name: string; price: number | null }>;
};

export type SearchProjectCandidate = {
  id: string;
  businessName: string;
  businessLogo: string | null;
  category: string;
  description: string | null;
  location: string;
  country: string | null;
  city: string | null;
  town: string | null;
  village: string | null;
  suburb: string | null;
  latitude: number | null;
  longitude: number | null;
  distanceMeters: number | null;
  peopleInQueue: number;
  peopleServed: number;
  createdAt: string | null;
  services: SearchServiceItem[];
};

export type SearchProjectResult = SearchProjectCandidate & {
  matchScore: number;
  matchReason: string;
  matchedServices: string[];
};

export type SearchIntent = {
  rawQuery: string;
  cleanedQuery: string;
  keywords: string[];
  expandedKeywords: string[];
  categories: string[];
  wantsNearby: boolean;
  wantsFastQueue: boolean;
  isNaturalLanguage: boolean;
  summary: string;
  source: "local" | "ai";
};

export type SearchFallbackReason =
  | "rate_limit"
  | "quota"
  | "timeout"
  | "unavailable"
  | "config"
  | "invalid_response"
  | "network";

export type SearchApiResponse = {
  items: SearchProjectResult[];
  total: number;
  offset: number;
  limit: number;
  hasMore: boolean;
  nextOffset: number;
  categories: string[];
  intent: SearchIntent;
  aiUsed: boolean;
  aiAvailable: boolean;
  aiFallback?: boolean;
  aiFallbackReason?: SearchFallbackReason;
  aiSkippedReason?: "disabled" | "direct_match" | "short_query" | "cooldown" | "empty";
  aiError?: string;
  aiSummary?: string;
  suggestions?: string[];
  cached?: boolean;
};

export const AI_SEARCH_PREF_KEY = "buzaid-ai-search-enabled";
export const AI_SEARCH_PREF_EVENT = "buzaid:ai-search-pref-changed";

export function readStoredAiSearchPreference(defaultValue = true): boolean {
  if (typeof window === "undefined") return defaultValue;
  try {
    const raw = window.localStorage.getItem(AI_SEARCH_PREF_KEY);
    if (raw === "0" || raw === "false") return false;
    if (raw === "1" || raw === "true") return true;
    return defaultValue;
  } catch {
    return defaultValue;
  }
}

export function writeStoredAiSearchPreference(enabled: boolean): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(AI_SEARCH_PREF_KEY, enabled ? "1" : "0");
    window.dispatchEvent(
      new CustomEvent<boolean>(AI_SEARCH_PREF_EVENT, { detail: enabled }),
    );
  } catch {
    // Ignore storage quota errors on low-end devices.
  }
}

const STOP_WORDS = new Set([
  "i",
  "im",
  "i'm",
  "me",
  "my",
  "mine",
  "we",
  "us",
  "our",
  "you",
  "your",
  "a",
  "an",
  "the",
  "is",
  "are",
  "was",
  "were",
  "be",
  "been",
  "am",
  "do",
  "does",
  "did",
  "can",
  "could",
  "would",
  "should",
  "will",
  "need",
  "want",
  "wants",
  "wanted",
  "looking",
  "look",
  "find",
  "search",
  "show",
  "get",
  "give",
  "tell",
  "recommend",
  "suggest",
  "someone",
  "somebody",
  "person",
  "best",
  "good",
  "great",
  "nice",
  "top",
  "please",
  "pls",
  "help",
  "somewhere",
  "where",
  "place",
  "places",
  "spot",
  "shop",
  "shops",
  "store",
  "business",
  "businesses",
  "service",
  "services",
  "provider",
  "that",
  "which",
  "who",
  "this",
  "these",
  "those",
  "to",
  "for",
  "of",
  "in",
  "at",
  "on",
  "by",
  "with",
  "from",
  "near",
  "nearby",
  "closer",
  "close",
  "closest",
  "nearest",
  "around",
  "here",
  "there",
  "very",
  "really",
  "so",
  "just",
  "right",
  "now",
  "today",
  "fast",
  "quick",
  "short",
  "no",
  "wait",
  "waiting",
  "less",
  "busy",
  "open",
  "available",
  "any",
  "some",
  "and",
  "or",
  "but",
  "if",
  "it",
  "its",
  "about",
  "have",
  "has",
  "had",
]);

const NEARBY_PATTERNS = [
  /\bnear\s+me\b/i,
  /\bclose(?:r|st)?\s+(?:to\s+)?me\b/i,
  /\bnearby\b/i,
  /\bnearest\b/i,
  /\baround\s+me\b/i,
  /\bclose\s+by\b/i,
  /\bclosest\b/i,
  /\bcloser\b/i,
  /\bwalking\s+distance\b/i,
];

const FAST_QUEUE_PATTERNS = [
  /\bno\s+wait\b/i,
  /\bshort\s+queue\b/i,
  /\bshort\s+wait\b/i,
  /\bless\s+busy\b/i,
  /\bquick\b/i,
  /\bfast\b/i,
  /\bnot\s+busy\b/i,
  /\blow\s+wait\b/i,
  /\bright\s+now\b/i,
  /\burgent\b/i,
  /\basap\b/i,
];

const NATURAL_LANGUAGE_PATTERNS = [
  /\b(i|im|i'm|my|me|we|where|how|who|someone|somebody|somewhere|need|want|looking|find|show|help|broken|damaged|leaking|cracked|not\s+working|stopped\s+working|won't|wont|dead|fix\s+my|near\s+me|closer|closest)\b/i,
];

type SynonymGroup = {
  categories: string[];
  triggers: string[];
  expansions: string[];
  label: string;
};

const SYNONYM_GROUPS: SynonymGroup[] = [
  {
    label: "Salon & barber",
    categories: ["Salon & Barbershop", "Salon", "Barbershop", "Beauty & Wellness"],
    triggers: [
      "salon",
      "saloon",
      "hair",
      "haircut",
      "hairstyle",
      "cut",
      "barber",
      "barbershop",
      "barbing",
      "fade",
      "taper",
      "braid",
      "braids",
      "braided",
      "braiding",
      "plait",
      "cornrow",
      "cornrows",
      "twist",
      "twists",
      "locs",
      "locks",
      "dreadlocks",
      "wig",
      "weave",
      "extension",
      "beard",
      "shave",
      "grooming",
      "trim",
      "styling",
      "dye",
      "color",
      "relaxer",
      "retouch",
      "knotless",
    ],
    expansions: [
      "salon",
      "barber",
      "barbershop",
      "hair",
      "haircut",
      "braids",
      "braiding",
      "fade",
      "beard",
      "grooming",
      "styling",
      "cornrows",
      "wig",
    ],
  },
  {
    label: "Beauty & wellness",
    categories: ["Beauty & Wellness", "Spa", "Salon & Barbershop"],
    triggers: [
      "spa",
      "massage",
      "facial",
      "skin",
      "skincare",
      "nail",
      "nails",
      "manicure",
      "pedicure",
      "makeup",
      "brow",
      "brows",
      "lash",
      "lashes",
      "wax",
      "waxing",
      "beauty",
      "wellness",
      "glow",
      "relax",
      "steam",
      "acrylic",
      "gel",
    ],
    expansions: [
      "beauty",
      "wellness",
      "spa",
      "massage",
      "facial",
      "nails",
      "manicure",
      "pedicure",
      "makeup",
      "skincare",
    ],
  },
  {
    label: "Clinic & health",
    categories: ["Clinic & Hospital", "Hospital & Clinic", "Health", "Clinic", "Hospital", "Pharmacy"],
    triggers: [
      "clinic",
      "hospital",
      "doctor",
      "nurse",
      "health",
      "medical",
      "checkup",
      "sick",
      "fever",
      "pain",
      "headache",
      "lab",
      "test",
      "blood",
      "dental",
      "dentist",
      "tooth",
      "teeth",
      "eye",
      "optical",
      "vision",
      "glasses",
      "pharmacy",
      "chemist",
      "medicine",
      "medication",
      "prescription",
      "consult",
      "consultation",
      "vaccine",
      "malaria",
      "scan",
      "xray",
      "physio",
      "maternity",
    ],
    expansions: [
      "clinic",
      "hospital",
      "doctor",
      "health",
      "medical",
      "consultation",
      "lab",
      "dental",
      "pharmacy",
      "checkup",
    ],
  },
  {
    label: "Restaurant & food",
    categories: ["Restaurant", "Food & Dining", "Food", "Bakery", "Cafe"],
    triggers: [
      "restaurant",
      "food",
      "eat",
      "eating",
      "hungry",
      "lunch",
      "dinner",
      "breakfast",
      "meal",
      "meals",
      "jollof",
      "waakye",
      "rice",
      "chicken",
      "grill",
      "grilled",
      "burger",
      "pizza",
      "shawarma",
      "kebab",
      "suya",
      "takeout",
      "takeaway",
      "delivery",
      "dine",
      "cafe",
      "coffee",
      "drink",
      "juice",
      "smoothie",
      "bakery",
      "bread",
      "cake",
      "pastry",
    ],
    expansions: [
      "restaurant",
      "food",
      "meal",
      "dining",
      "grill",
      "jollof",
      "chicken",
      "takeaway",
      "kitchen",
      "bakery",
    ],
  },
  {
    label: "Device & electronics repair",
    categories: ["Repair Shop", "Electronics Repair", "Tech & Repair", "Phone Repair", "Repair"],
    triggers: [
      "repair",
      "repairs",
      "fix",
      "fixing",
      "broken",
      "cracked",
      "damaged",
      "damage",
      "screen",
      "display",
      "lcd",
      "touch",
      "phone",
      "smartphone",
      "mobile",
      "iphone",
      "android",
      "samsung",
      "tecno",
      "infinix",
      "redmi",
      "xiaomi",
      "laptop",
      "computer",
      "pc",
      "macbook",
      "notebook",
      "desktop",
      "tablet",
      "ipad",
      "battery",
      "batteries",
      "charging",
      "charger",
      "charge",
      "power",
      "port",
      "speaker",
      "microphone",
      "camera",
      "keyboard",
      "hinge",
      "motherboard",
      "water",
      "virus",
      "software",
      "format",
      "unlock",
      "flashing",
      "gadget",
      "electronics",
      "technician",
      "device",
      "appliance",
      "tv",
      "fridge",
      "freezer",
      "blender",
      "microwave",
    ],
    expansions: [
      "repair",
      "fix",
      "phone",
      "screen",
      "battery",
      "replacement",
      "laptop",
      "computer",
      "charging",
      "electronics",
      "diagnostics",
      "technician",
    ],
  },
  {
    label: "Printing & documents",
    categories: ["Printing", "Printing & Stationery", "Business Center", "Stationery", "Copy Shop", "Office Services"],
    triggers: [
      "print",
      "printing",
      "printer",
      "prints",
      "document",
      "documents",
      "doc",
      "pdf",
      "photocopy",
      "copy",
      "copies",
      "xerox",
      "scan",
      "scanning",
      "bind",
      "binding",
      "laminate",
      "lamination",
      "banner",
      "flyer",
      "flyers",
      "poster",
      "brochure",
      "card",
      "business card",
      "stationery",
      "typing",
      "typesetting",
      "cv",
      "resume",
      "passport photo",
      "paper",
    ],
    expansions: [
      "printing",
      "print",
      "photocopy",
      "documents",
      "scan",
      "binding",
      "lamination",
      "stationery",
      "banner",
      "flyer",
    ],
  },
  {
    label: "Plumbing & home repairs",
    categories: ["Plumbing", "Home Services", "Repair Shop", "Maintenance", "Handyman", "Electrical"],
    triggers: [
      "plumber",
      "plumbing",
      "pipe",
      "pipes",
      "leak",
      "leaking",
      "leakage",
      "tap",
      "faucet",
      "sink",
      "drain",
      "toilet",
      "wc",
      "flush",
      "shower",
      "water",
      "tank",
      "borehole",
      "pump",
      "heater",
      "electrician",
      "electrical",
      "wiring",
      "socket",
      "switch",
      "light",
      "carpenter",
      "carpentry",
      "door",
      "lock",
      "locksmith",
      "roof",
      "ceiling",
      "painter",
      "painting",
      "tiler",
      "handyman",
      "mason",
      "welder",
      "welding",
      "generator",
    ],
    expansions: [
      "plumber",
      "plumbing",
      "pipe",
      "leak",
      "sink",
      "drain",
      "toilet",
      "repair",
      "maintenance",
      "handyman",
      "electrician",
    ],
  },
  {
    label: "Hardware & building materials",
    categories: ["Hardware", "Building Materials", "Construction", "Supplies", "Retail"],
    triggers: [
      "building",
      "material",
      "materials",
      "hardware",
      "cement",
      "block",
      "blocks",
      "brick",
      "bricks",
      "sand",
      "gravel",
      "chippings",
      "iron",
      "rod",
      "rods",
      "steel",
      "timber",
      "wood",
      "plywood",
      "roofing",
      "sheet",
      "sheets",
      "nail",
      "nails",
      "paint",
      "tile",
      "tiles",
      "pvc",
      "wire",
      "cable",
      "tools",
      "construction",
      "plumbing supplies",
      "aggregate",
    ],
    expansions: [
      "building",
      "materials",
      "hardware",
      "cement",
      "blocks",
      "paint",
      "tiles",
      "timber",
      "roofing",
      "construction",
      "supplies",
    ],
  },
  {
    label: "Auto care & mechanic",
    categories: ["Auto Care", "Automotive", "Car Wash & Auto", "Mechanic"],
    triggers: [
      "car",
      "auto",
      "vehicle",
      "wash",
      "carwash",
      "detail",
      "detailing",
      "polish",
      "wax",
      "interior",
      "engine",
      "oil",
      "tyre",
      "tire",
      "puncture",
      "vulcanizer",
      "brake",
      "brakes",
      "mechanic",
      "alignment",
      "balancing",
      "motor",
      "battery",
      "gearbox",
      "spraying",
    ],
    expansions: [
      "auto",
      "car",
      "wash",
      "detailing",
      "interior",
      "engine",
      "oil",
      "tyre",
      "mechanic",
    ],
  },
  {
    label: "Laundry & cleaning",
    categories: ["Laundry & Cleaning", "Laundry", "Cleaning"],
    triggers: [
      "laundry",
      "dryclean",
      "dry",
      "clean",
      "cleaning",
      "iron",
      "ironing",
      "press",
      "pressing",
      "clothes",
      "shirt",
      "suit",
      "duvet",
      "curtain",
      "stain",
      "carpet",
      "sofa",
      "fold",
      "garment",
    ],
    expansions: [
      "laundry",
      "cleaning",
      "ironing",
      "pressing",
      "suit",
      "duvet",
      "stain",
      "garment",
      "wash",
    ],
  },
];

function tokenize(input: string): string[] {
  return input
    .toLocaleLowerCase()
    .replace(/[^a-z0-9\s'-]/g, " ")
    .split(/\s+/)
    .map((word) => word.replace(/^'+|'+$/g, ""))
    .filter((word) => word.length > 0);
}

function normalizeWord(word: string): string {
  if (word.length > 4 && word.endsWith("ies")) return `${word.slice(0, -3)}y`;
  if (word.length > 4 && word.endsWith("ing")) return word.slice(0, -3);
  if (word.length > 4 && word.endsWith("ed")) return word.slice(0, -2);
  if (word.length > 3 && word.endsWith("es") && !word.endsWith("ses")) {
    return word.slice(0, -2);
  }
  if (word.length > 3 && word.endsWith("s") && !word.endsWith("ss")) {
    return word.slice(0, -1);
  }
  return word;
}

/**
 * Fast bounded Damerau-Levenshtein distance for catching typos like
 * "phoen", "scren", "batry", "braber", "pirnt", "plumer", "resturant".
 */
function editDistanceWithin(a: string, b: string, maxDist: number): boolean {
  const lenA = a.length;
  const lenB = b.length;
  if (Math.abs(lenA - lenB) > maxDist) return false;
  if (a === b) return true;

  const prev = new Array<number>(lenB + 1);
  const curr = new Array<number>(lenB + 1);
  const prev2 = new Array<number>(lenB + 1);

  for (let j = 0; j <= lenB; j++) prev[j] = j;

  for (let i = 1; i <= lenA; i++) {
    curr[0] = i;
    let rowMin = curr[0];
    for (let j = 1; j <= lenB; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      let val = Math.min(prev[j] + 1, curr[j - 1] + 1, prev[j - 1] + cost);
      if (
        i > 1 &&
        j > 1 &&
        a[i - 1] === b[j - 2] &&
        a[i - 2] === b[j - 1]
      ) {
        val = Math.min(val, prev2[j - 2] + 1);
      }
      curr[j] = val;
      if (val < rowMin) rowMin = val;
    }
    if (rowMin > maxDist) return false;
    for (let j = 0; j <= lenB; j++) {
      prev2[j] = prev[j];
      prev[j] = curr[j];
    }
  }
  return prev[lenB] <= maxDist;
}

function isFuzzyTokenMatch(keyword: string, word: string): boolean {
  if (keyword === word) return true;
  if (keyword.length < 4 || word.length < 4) return false;
  const maxDist = keyword.length >= 7 || word.length >= 7 ? 2 : 1;
  return editDistanceWithin(keyword, word, maxDist);
}

export function computeDistanceMeters(
  origin: Coordinates | null | undefined,
  lat: number | null | undefined,
  lng: number | null | undefined,
): number | null {
  if (
    !origin ||
    typeof lat !== "number" ||
    typeof lng !== "number" ||
    !Number.isFinite(origin.latitude) ||
    !Number.isFinite(origin.longitude) ||
    !Number.isFinite(lat) ||
    !Number.isFinite(lng)
  ) {
    return null;
  }

  const earthRadius = 6_371_000;
  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const dLat = toRad(lat - origin.latitude);
  const dLng = toRad(lng - origin.longitude);
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos(toRad(origin.latitude)) *
      Math.cos(toRad(lat)) *
      Math.sin(dLng / 2) *
      Math.sin(dLng / 2);
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  return Math.round(earthRadius * c);
}

export function formatDistanceLabel(distanceMeters: number): string {
  if (distanceMeters < 1000) {
    return `${Math.max(50, Math.round(distanceMeters / 10) * 10)} m away`;
  }
  return `${(distanceMeters / 1000).toFixed(1)} km away`;
}

function isFuzzyTriggerMatch(keyword: string, trigger: string): boolean {
  if (keyword === trigger) return true;
  if (keyword.length < 4 || trigger.length < 4) return false;
  if (keyword[0] !== trigger[0]) return false;
  const maxDist = keyword.length >= 9 || trigger.length >= 9 ? 2 : 1;
  return editDistanceWithin(keyword, trigger, maxDist);
}

export function parseSearchIntent(rawQuery: string): SearchIntent {
  const cleanedQuery = rawQuery.trim().slice(0, 200);
  if (!cleanedQuery) {
    return {
      rawQuery: "",
      cleanedQuery: "",
      keywords: [],
      expandedKeywords: [],
      categories: [],
      wantsNearby: false,
      wantsFastQueue: false,
      isNaturalLanguage: false,
      summary: "",
      source: "local",
    };
  }

  const allTokens = tokenize(cleanedQuery);
  const wantsNearby = NEARBY_PATTERNS.some((pattern) => pattern.test(cleanedQuery));
  const wantsFastQueue = FAST_QUEUE_PATTERNS.some((pattern) =>
    pattern.test(cleanedQuery),
  );

  const keywords = Array.from(
    new Set(
      allTokens.filter((token) => token.length >= 2 && !STOP_WORDS.has(token)),
    ),
  );

  const expandedSet = new Set<string>(keywords);
  const categorySet = new Set<string>();
  const matchedLabels: string[] = [];

  const lowerCleaned = cleanedQuery.toLocaleLowerCase();
  const exactMatchedKeywords = new Set<string>();
  const exactMatchedGroups = new Set<SynonymGroup>();

  // Pass 1: exact / stemmed synonym triggers (prevents "building" -> "binding" false positives)
  for (const group of SYNONYM_GROUPS) {
    let groupMatched = false;
    for (const keyword of keywords) {
      const stem = normalizeWord(keyword);
      const hit = group.triggers.some((trigger) => {
        if (trigger.includes(" ")) return lowerCleaned.includes(trigger);
        const trigStem = normalizeWord(trigger);
        return trigger === keyword || trigger === stem || trigStem === stem;
      });
      if (hit) {
        exactMatchedKeywords.add(keyword);
        groupMatched = true;
      }
    }
    if (groupMatched) {
      exactMatchedGroups.add(group);
      matchedLabels.push(group.label);
      for (const expansion of group.expansions) expandedSet.add(expansion);
      for (const cat of group.categories) categorySet.add(cat);
    }
  }

  // Pass 2: fuzzy trigger matching ONLY for keywords that had no exact/stem match
  const unmatchedKeywords = keywords.filter((kw) => !exactMatchedKeywords.has(kw));
  if (unmatchedKeywords.length > 0) {
    for (const group of SYNONYM_GROUPS) {
      if (exactMatchedGroups.has(group)) continue;
      const fuzzyHit = unmatchedKeywords.some((keyword) =>
        group.triggers.some(
          (trigger) => !trigger.includes(" ") && isFuzzyTriggerMatch(keyword, trigger),
        ),
      );
      if (fuzzyHit) {
        matchedLabels.push(group.label);
        for (const expansion of group.expansions) expandedSet.add(expansion);
        for (const cat of group.categories) categorySet.add(cat);
      }
    }
  }

  // Detect natural language carefully so simple business/service names stay instant.
  const isNaturalLanguage =
    allTokens.length >= 4 ||
    (allTokens.length >= 3 &&
      NATURAL_LANGUAGE_PATTERNS.some((pattern) => pattern.test(cleanedQuery))) ||
    cleanedQuery.includes("?") ||
    /\b(broken|damaged|leaking|cracked|battery|print\s+some|not\s+working|won't|wont)\b/i.test(
      cleanedQuery,
    );

  const parts: string[] = [];
  if (matchedLabels.length > 0) {
    parts.push(`Looking for ${matchedLabels.slice(0, 2).join(" or ")}`);
  } else if (keywords.length > 0) {
    parts.push(`Matching "${keywords.slice(0, 3).join(" ")}"`);
  } else if (wantsNearby) {
    parts.push("Showing closest services");
  }
  if (wantsNearby) {
    parts.push(parts.length > 0 ? "closest first" : "");
  }
  if (wantsFastQueue) {
    parts.push("shorter queues first");
  }

  const summary = parts.filter(Boolean).join(" · ") || `Searching "${cleanedQuery}"`;

  return {
    rawQuery: cleanedQuery,
    cleanedQuery,
    keywords,
    expandedKeywords: Array.from(expandedSet),
    categories: Array.from(categorySet),
    wantsNearby,
    wantsFastQueue,
    isNaturalLanguage,
    summary,
    source: "local",
  };
}

function includesToken(
  haystack: string,
  haystackWords: string[],
  needle: string,
  allowFuzzy = true,
): { matched: boolean; exact: boolean } {
  if (!haystack || !needle) return { matched: false, exact: false };
  if (haystack.includes(needle)) return { matched: true, exact: true };
  const stemmed = normalizeWord(needle);
  if (stemmed.length >= 3 && haystack.includes(stemmed)) {
    return { matched: true, exact: true };
  }
  if (allowFuzzy && needle.length >= 4) {
    for (const word of haystackWords) {
      if (isFuzzyTokenMatch(needle, word)) {
        return { matched: true, exact: false };
      }
    }
  }
  return { matched: false, exact: false };
}

/**
 * Checks whether a query already strongly matches a known business name or
 * exact service/category so we skip unnecessary Gemini calls and answer instantly.
 */
export function hasStrongDirectMatch(
  candidates: SearchProjectCandidate[],
  rawQuery: string,
): boolean {
  const cleaned = rawQuery.trim().toLocaleLowerCase();
  if (cleaned.length < 2) return false;
  for (const project of candidates) {
    const name = project.businessName.toLocaleLowerCase();
    const category = project.category.toLocaleLowerCase();
    if (name === cleaned || (cleaned.length >= 4 && name.includes(cleaned))) {
      return true;
    }
    if (category === cleaned) {
      return true;
    }
    for (const svc of project.services) {
      if (svc.name.toLocaleLowerCase() === cleaned) return true;
    }
  }
  return false;
}

export function buildBroaderSuggestions(
  categories: string[],
  intent: SearchIntent,
): string[] {
  const list = new Set<string>();
  for (const cat of categories.slice(0, 4)) {
    if (cat.trim()) list.add(cat.trim());
  }
  if (intent.categories.length > 0) {
    for (const cat of intent.categories.slice(0, 2)) {
      list.add(cat);
    }
  }
  if (list.size < 3) {
    for (const fallback of ["Salon & Barbershop", "Repair Shop", "Clinic", "Restaurant"]) {
      list.add(fallback);
      if (list.size >= 4) break;
    }
  }
  return Array.from(list).slice(0, 4);
}

export function rankAndFilterProjects(
  candidates: SearchProjectCandidate[],
  intent: SearchIntent,
  options?: {
    selectedCategory?: string;
    coordinates?: Coordinates | null;
  },
): SearchProjectResult[] {
  const selectedCategory = options?.selectedCategory?.trim() || "";
  const hasCategoryFilter =
    Boolean(selectedCategory) && selectedCategory !== "All categories";
  const coords = options?.coordinates ?? null;

  const hasKeywords =
    intent.keywords.length > 0 ||
    intent.expandedKeywords.length > 0 ||
    intent.categories.length > 0;

  const lowerRaw = intent.cleanedQuery.toLocaleLowerCase();
  const keywordSet = new Set(intent.keywords);

  const scored: SearchProjectResult[] = [];

  for (const candidate of candidates) {
    if (hasCategoryFilter && candidate.category !== selectedCategory) {
      continue;
    }

    const distanceMeters =
      typeof candidate.distanceMeters === "number"
        ? candidate.distanceMeters
        : computeDistanceMeters(coords, candidate.latitude, candidate.longitude);

    const nameLower = candidate.businessName.toLocaleLowerCase();
    const nameWords = tokenize(nameLower);
    const categoryLower = candidate.category.toLocaleLowerCase();
    const categoryWords = tokenize(categoryLower);
    const descLower = (candidate.description ?? "").toLocaleLowerCase();
    const descWords = tokenize(descLower);
    const locationLower = [
      candidate.suburb,
      candidate.village,
      candidate.town,
      candidate.city,
      candidate.country,
      candidate.location,
    ]
      .filter(Boolean)
      .join(" ")
      .toLocaleLowerCase();
    const locationWords = tokenize(locationLower);

    let score = 0;
    const matchedServiceSet = new Set<string>();
    let matchedName = false;
    let matchedCategory = false;
    let matchedLocation = false;
    let directHits = 0;
    let expandedHits = 0;

    if (!hasKeywords) {
      score = 10;
    } else {
      if (lowerRaw.length >= 2 && nameLower.includes(lowerRaw)) {
        score += 140;
        matchedName = true;
        directHits += 2;
      } else if (lowerRaw.length >= 3 && categoryLower.includes(lowerRaw)) {
        score += 90;
        matchedCategory = true;
        directHits += 1;
      } else if (lowerRaw.length >= 3 && locationLower.includes(lowerRaw)) {
        score += 70;
        matchedLocation = true;
        directHits += 1;
      }

      for (const kw of intent.keywords) {
        const nameHit = includesToken(nameLower, nameWords, kw, true);
        if (nameHit.matched) {
          score += nameHit.exact ? 52 : 34;
          matchedName = true;
          directHits += 1;
        }
        const catHit = includesToken(categoryLower, categoryWords, kw, true);
        if (catHit.matched) {
          score += catHit.exact ? 46 : 30;
          matchedCategory = true;
          directHits += 1;
        }
        const locHit = includesToken(locationLower, locationWords, kw, true);
        if (locHit.matched) {
          score += locHit.exact ? 36 : 22;
          matchedLocation = true;
          directHits += 1;
        }
        const descHit = includesToken(descLower, descWords, kw, true);
        if (descHit.matched) {
          score += descHit.exact ? 18 : 10;
          directHits += 1;
        }

        for (const service of candidate.services) {
          const sNameLower = service.name.toLocaleLowerCase();
          const sNameWords = tokenize(sNameLower);
          const sCatLower = service.category.toLocaleLowerCase();
          const sCatWords = tokenize(sCatLower);
          const svcHit = includesToken(sNameLower, sNameWords, kw, true);
          const svcCatHit = includesToken(sCatLower, sCatWords, kw, true);
          if (svcHit.matched || svcCatHit.matched) {
            score += svcHit.exact ? 42 : svcCatHit.exact ? 32 : 24;
            matchedServiceSet.add(service.name);
            directHits += 1;
          }
          for (const sub of service.subServices) {
            const subLower = sub.name.toLocaleLowerCase();
            const subHit = includesToken(subLower, tokenize(subLower), kw, true);
            if (subHit.matched) {
              score += subHit.exact ? 32 : 20;
              matchedServiceSet.add(sub.name);
              directHits += 1;
            }
          }
        }
      }

      // Intent-inferred category match (award at most once per business)
      for (const inferredCat of intent.categories) {
        const inferredLower = inferredCat.toLocaleLowerCase();
        if (
          categoryLower === inferredLower ||
          categoryLower.includes(inferredLower) ||
          inferredLower.includes(categoryLower)
        ) {
          score += 42;
          matchedCategory = true;
          expandedHits += 1;
          break;
        }
      }

      // Synonym / AI-expanded keyword matches (exact substring only to prevent noise)
      for (const expanded of intent.expandedKeywords) {
        if (keywordSet.has(expanded)) continue;
        if (includesToken(nameLower, nameWords, expanded, false).matched) {
          score += 18;
          expandedHits += 1;
        }
        if (includesToken(categoryLower, categoryWords, expanded, false).matched) {
          score += 20;
          matchedCategory = true;
          expandedHits += 1;
        }
        if (includesToken(descLower, descWords, expanded, false).matched) {
          score += 9;
          expandedHits += 1;
        }
        for (const service of candidate.services) {
          const sNameLower = service.name.toLocaleLowerCase();
          const sCatLower = service.category.toLocaleLowerCase();
          if (
            includesToken(sNameLower, [], expanded, false).matched ||
            includesToken(sCatLower, [], expanded, false).matched
          ) {
            score += 22;
            matchedServiceSet.add(service.name);
            expandedHits += 1;
          }
          for (const sub of service.subServices) {
            if (includesToken(sub.name.toLocaleLowerCase(), [], expanded, false).matched) {
              score += 15;
              matchedServiceSet.add(sub.name);
              expandedHits += 1;
            }
          }
        }
      }

      if (directHits === 0 && expandedHits === 0) {
        continue;
      }
    }

    // Distance boost when user asks for closer/nearby or has coordinates
    if (typeof distanceMeters === "number") {
      const km = distanceMeters / 1000;
      const proximityBoost = Math.max(0, 45 - km * 3.5);
      score += intent.wantsNearby ? proximityBoost * 1.8 : proximityBoost * 0.35;
    }

    // Queue boost when user asks for fast/quick/no-wait
    if (intent.wantsFastQueue) {
      if (candidate.peopleInQueue === 0) score += 28;
      else if (candidate.peopleInQueue <= 2) score += 18;
      else score += Math.max(0, 12 - candidate.peopleInQueue);
    }

    const matchedServices = Array.from(matchedServiceSet).slice(0, 3);
    let matchReason = candidate.category;

    if (matchedServices.length > 0 && intent.wantsNearby && distanceMeters !== null) {
      matchReason = `Matches ${matchedServices[0]} · ${formatDistanceLabel(distanceMeters)}`;
    } else if (matchedServices.length > 0) {
      matchReason = `Matches ${matchedServices.slice(0, 2).join(", ")}`;
    } else if (matchedName) {
      matchReason = "Direct business match";
    } else if (matchedLocation) {
      matchReason = `Located in ${candidate.location}`;
    } else if (intent.wantsNearby && distanceMeters !== null) {
      matchReason = `Close to you · ${formatDistanceLabel(distanceMeters)}`;
    } else if (intent.wantsFastQueue && candidate.peopleInQueue <= 2) {
      matchReason =
        candidate.peopleInQueue === 0
          ? "No wait right now"
          : `Short queue (${candidate.peopleInQueue} waiting)`;
    } else if (matchedCategory) {
      matchReason = `${candidate.category} match`;
    }

    scored.push({
      ...candidate,
      distanceMeters,
      matchScore: Math.round(score * 10) / 10,
      matchReason,
      matchedServices,
    });
  }

  scored.sort((a, b) => {
    if (intent.wantsNearby && a.distanceMeters !== null && b.distanceMeters !== null) {
      const scoreDiff = b.matchScore - a.matchScore;
      if (Math.abs(scoreDiff) < 35) {
        return a.distanceMeters - b.distanceMeters;
      }
      return scoreDiff;
    }
    if (b.matchScore !== a.matchScore) {
      return b.matchScore - a.matchScore;
    }
    if (a.distanceMeters !== null && b.distanceMeters !== null) {
      return a.distanceMeters - b.distanceMeters;
    }
    return a.businessName.localeCompare(b.businessName);
  });

  return scored;
}
