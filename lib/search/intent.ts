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
  aiError?: string;
  aiSummary?: string;
};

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
  "best",
  "good",
  "great",
  "nice",
  "top",
  "please",
  "pls",
  "help",
  "somewhere",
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
  /\bnear\b/i,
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
];

type SynonymGroup = {
  categories: string[];
  triggers: string[];
  expansions: string[];
};

const SYNONYM_GROUPS: SynonymGroup[] = [
  {
    categories: ["Salon & Barbershop", "Beauty & Wellness"],
    triggers: [
      "salon",
      "saloon",
      "hair",
      "haircut",
      "cut",
      "barber",
      "barbershop",
      "fade",
      "taper",
      "braid",
      "braids",
      "braiding",
      "twist",
      "locks",
      "locs",
      "dreadlocks",
      "wig",
      "weave",
      "beard",
      "shave",
      "grooming",
      "trim",
      "styling",
      "dye",
      "color",
      "relaxe",
      "relaxer",
      "cornrow",
      "barbing",
    ],
    expansions: [
      "salon",
      "barbershop",
      "hair",
      "haircut",
      "fade",
      "beard",
      "grooming",
      "braids",
      "styling",
      "scalp",
    ],
  },
  {
    categories: ["Beauty & Wellness"],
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
    categories: ["Clinic & Hospital", "Hospital & Clinic", "Health"],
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
      "pharmacy",
      "medicine",
      "medication",
      "prescription",
      "consult",
      "consultation",
      "vaccine",
      "bp",
      "malaria",
      "scan",
      "xray",
      "physio",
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
    categories: ["Restaurant", "Food & Dining"],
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
    ],
  },
  {
    categories: ["Repair Shop", "Electronics Repair", "Tech & Repair"],
    triggers: [
      "repair",
      "fix",
      "broken",
      "cracked",
      "screen",
      "phone",
      "iphone",
      "android",
      "samsung",
      "laptop",
      "computer",
      "pc",
      "macbook",
      "tablet",
      "ipad",
      "battery",
      "charging",
      "charger",
      "port",
      "speaker",
      "microphone",
      "camera",
      "water",
      "damage",
      "software",
      "format",
      "unlock",
      "gadget",
      "electronics",
      "technician",
      "device",
      "appliance",
      "tv",
    ],
    expansions: [
      "repair",
      "fix",
      "phone",
      "screen",
      "laptop",
      "battery",
      "charging",
      "electronics",
      "diagnostics",
    ],
  },
  {
    categories: ["Auto Care", "Automotive", "Car Wash & Auto"],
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
      "brake",
      "mechanic",
      "alignment",
      "ac",
      "vehicle",
      "motor",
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
    categories: ["Laundry & Cleaning", "Laundry"],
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
      "wash",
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
  if (word.length > 3 && word.endsWith("es") && !word.endsWith("ses")) {
    return word.slice(0, -2);
  }
  if (word.length > 3 && word.endsWith("s") && !word.endsWith("ss")) {
    return word.slice(0, -1);
  }
  return word;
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

  for (const group of SYNONYM_GROUPS) {
    const matched = keywords.some((keyword) => {
      const stem = normalizeWord(keyword);
      return group.triggers.some(
        (trigger) =>
          trigger === keyword ||
          trigger === stem ||
          normalizeWord(trigger) === stem,
      );
    });
    if (matched) {
      for (const expansion of group.expansions) expandedSet.add(expansion);
      for (const cat of group.categories) categorySet.add(cat);
    }
  }

  const isNaturalLanguage =
    allTokens.length >= 3 ||
    /\b(i|need|want|looking|find|show|near me|closer|closest|broken|fix my|where)\b/i.test(
      cleanedQuery,
    );

  const parts: string[] = [];
  if (keywords.length > 0) {
    parts.push(`Matching "${keywords.slice(0, 3).join(" ")}"`);
  } else if (wantsNearby) {
    parts.push("Showing closest services");
  }
  if (wantsNearby) {
    parts.push(parts.length > 0 ? "prioritized by distance" : "");
  }
  if (wantsFastQueue) {
    parts.push("favoring shorter queues");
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

function includesToken(haystack: string, needle: string): boolean {
  if (!haystack || !needle) return false;
  if (haystack.includes(needle)) return true;
  const stemmed = normalizeWord(needle);
  return stemmed.length >= 3 && haystack.includes(stemmed);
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
    const categoryLower = candidate.category.toLocaleLowerCase();
    const descLower = (candidate.description ?? "").toLocaleLowerCase();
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

    let score = 0;
    const matchedServiceSet = new Set<string>();
    let matchedName = false;
    let matchedCategory = false;
    let matchedLocation = false;
    let directHits = 0;
    let expandedHits = 0;

    if (!hasKeywords) {
      // Browse mode or pure "near me" / "quick" query
      score = 10;
    } else {
      if (lowerRaw.length >= 2 && nameLower.includes(lowerRaw)) {
        score += 120;
        matchedName = true;
        directHits += 2;
      } else if (lowerRaw.length >= 3 && categoryLower.includes(lowerRaw)) {
        score += 80;
        matchedCategory = true;
        directHits += 1;
      } else if (lowerRaw.length >= 3 && locationLower.includes(lowerRaw)) {
        score += 70;
        matchedLocation = true;
        directHits += 1;
      }

      for (const kw of intent.keywords) {
        if (includesToken(nameLower, kw)) {
          score += 48;
          matchedName = true;
          directHits += 1;
        }
        if (includesToken(categoryLower, kw)) {
          score += 42;
          matchedCategory = true;
          directHits += 1;
        }
        if (includesToken(locationLower, kw)) {
          score += 36;
          matchedLocation = true;
          directHits += 1;
        }
        if (includesToken(descLower, kw)) {
          score += 18;
          directHits += 1;
        }

        for (const service of candidate.services) {
          const sNameLower = service.name.toLocaleLowerCase();
          const sCatLower = service.category.toLocaleLowerCase();
          if (includesToken(sNameLower, kw) || includesToken(sCatLower, kw)) {
            score += 34;
            matchedServiceSet.add(service.name);
            directHits += 1;
          }
          for (const sub of service.subServices) {
            if (includesToken(sub.name.toLocaleLowerCase(), kw)) {
              score += 26;
              matchedServiceSet.add(sub.name);
              directHits += 1;
            }
          }
        }
      }

      // Intent-inferred category match
      for (const inferredCat of intent.categories) {
        const inferredLower = inferredCat.toLocaleLowerCase();
        if (
          categoryLower === inferredLower ||
          categoryLower.includes(inferredLower) ||
          inferredLower.includes(categoryLower)
        ) {
          score += 38;
          matchedCategory = true;
          expandedHits += 1;
        }
      }

      // Synonym / AI-expanded keyword matches
      const keywordSet = new Set(intent.keywords);
      for (const expanded of intent.expandedKeywords) {
        if (keywordSet.has(expanded)) continue;
        if (includesToken(nameLower, expanded)) {
          score += 14;
          expandedHits += 1;
        }
        if (includesToken(categoryLower, expanded)) {
          score += 16;
          matchedCategory = true;
          expandedHits += 1;
        }
        if (includesToken(descLower, expanded)) {
          score += 8;
          expandedHits += 1;
        }
        for (const service of candidate.services) {
          if (
            includesToken(service.name.toLocaleLowerCase(), expanded) ||
            includesToken(service.category.toLocaleLowerCase(), expanded)
          ) {
            score += 14;
            matchedServiceSet.add(service.name);
            expandedHits += 1;
          }
          for (const sub of service.subServices) {
            if (includesToken(sub.name.toLocaleLowerCase(), expanded)) {
              score += 10;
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
    // When user explicitly asks for closer/nearby and both have distance, strongly blend distance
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
