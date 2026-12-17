import type {
  DetailsField,
  LocationField,
  ProjectDetailsFormData,
  ProjectWorkingHours,
} from "./ProjectDetails.types";

// ======================================
// DEFAULT WORKING HOURS
// ======================================

export const DEFAULT_WORKING_HOURS: ProjectWorkingHours = {
  monday: {
    is_open: false,
    open: "09:00",
    close: "17:00",
  },
  tuesday: {
    is_open: false,
    open: "09:00",
    close: "17:00",
  },
  wednesday: {
    is_open: false,
    open: "09:00",
    close: "17:00",
  },
  thursday: {
    is_open: false,
    open: "09:00",
    close: "17:00",
  },
  friday: {
    is_open: false,
    open: "09:00",
    close: "17:00",
  },
  saturday: {
    is_open: false,
    open: "09:00",
    close: "17:00",
  },
  sunday: {
    is_open: false,
    open: "09:00",
    close: "17:00",
  },
};

// ======================================
// INITIAL FORM DATA
// ======================================

export function createInitialProjectData(): ProjectDetailsFormData {
  return {
    business_name: "",
    business_logo: null,
    category: "",
    description: "",

    country: "",
    city: "",

    town: "",
    village: "",
    suburb: "",

    latitude: null,
    longitude: null,

    working_hours: {
      ...DEFAULT_WORKING_HOURS,
    },
  };
}

// ======================================
// BROWSER GEOLOCATION
// ======================================

export function getBrowserLocation(): Promise<GeolocationPosition> {
  return new Promise((resolve, reject) => {
    if (
      typeof navigator === "undefined" ||
      !navigator.geolocation
    ) {
      reject(
        new Error(
          "Your browser does not support location services."
        )
      );

      return;
    }

    navigator.geolocation.getCurrentPosition(
      resolve,
      reject,
      {
        enableHighAccuracy: false,
        maximumAge: 300000,
      }
    );
  });
}

// ======================================
// LOCATION ERRORS
// ======================================

export function getLocationError(error: unknown): string {
  if (
    error instanceof Error &&
    error.message
  ) {
    return error.message;
  }

  if (
    typeof error === "object" &&
    error !== null &&
    "message" in error &&
    typeof error.message === "string" &&
    error.message.trim()
  ) {
    return error.message;
  }

  const code =
    typeof error === "object" &&
    error !== null &&
    "code" in error &&
    typeof error.code === "number"
      ? error.code
      : undefined;

  switch (code) {
    case 1:
      return "Location access was denied. Enable location permission in your browser settings or enter your address manually.";

    case 2:
      return "Your location could not be determined. Please try again.";

    case 3:
      return "The location request timed out. Please try again.";

    default:
      return "Unable to access your location. Please try again.";
  }
}

// ======================================
// OPENSTREETMAP RESPONSE
// ======================================

interface OSMAddress {
  country?: string;

  city?: string;
  municipality?: string;
  state_district?: string;

  town?: string;
  borough?: string;

  village?: string;
  hamlet?: string;
  locality?: string;

  suburb?: string;
  neighbourhood?: string;
  city_district?: string;
  quarter?: string;
  residential?: string;
}

interface OSMResponse {
  address?: OSMAddress;
  error?: string;
}

// ======================================
// ADDRESS RESULT
// ======================================

export interface ReverseLocationResult {
  location: Pick<
    ProjectDetailsFormData,
    LocationField
  >;

  details: Pick<
    ProjectDetailsFormData,
    DetailsField
  >;
}

// ======================================
// REVERSE GEOCODING CACHE
// ======================================

const addressCache = new Map<
  string,
  ReverseLocationResult
>();

let lastRequestTime = 0;

// ======================================
// OPENSTREETMAP REVERSE GEOCODING
// ======================================

export async function getOpenStreetMapAddress(
  latitude: number,
  longitude: number
): Promise<ReverseLocationResult> {
  const cacheKey = `${latitude.toFixed(5)},${longitude.toFixed(5)}`;

  const cached = addressCache.get(cacheKey);

  if (cached) {
    return cached;
  }

  // Avoid rapid repeated requests from this browser.
  const elapsed = Date.now() - lastRequestTime;

  if (elapsed < 1100) {
    await new Promise<void>((resolve) => {
      setTimeout(resolve, 1100 - elapsed);
    });
  }

  const url = new URL(
    "https://nominatim.openstreetmap.org/reverse"
  );

  url.searchParams.set("format", "jsonv2");
  url.searchParams.set("lat", String(latitude));
  url.searchParams.set("lon", String(longitude));
  url.searchParams.set("addressdetails", "1");
  url.searchParams.set("zoom", "18");
  url.searchParams.set("accept-language", "en");

  lastRequestTime = Date.now();

  const response = await fetch(url.toString(), {
    method: "GET",
    headers: {
      Accept: "application/json",
    },
    cache: "no-store",
    referrerPolicy: "strict-origin-when-cross-origin",
  });

  if (!response.ok) {
    throw new Error(
      "OpenStreetMap could not retrieve your address. Please enter it manually."
    );
  }

  const result: OSMResponse = await response.json();

  if (!result.address) {
    throw new Error(
      result.error || "No address information was found."
    );
  }

  const address = result.address;

  const formattedResult: ReverseLocationResult = {
    location: {
      country: address.country || "",

      city:
        address.city ||
        address.municipality ||
        address.state_district ||
        "",
    },

    details: {
      town:
        address.town ||
        address.borough ||
        "",

      village:
        address.village ||
        address.hamlet ||
        address.locality ||
        "",

      suburb:
        address.suburb ||
        address.neighbourhood ||
        address.city_district ||
        address.quarter ||
        address.residential ||
        "",
    },
  };

  addressCache.set(cacheKey, formattedResult);

  return formattedResult;
}