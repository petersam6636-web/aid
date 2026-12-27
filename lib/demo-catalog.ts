import type {
  Json,
  NearbyProject,
  ProjectRow,
  ServiceQueuesRow,
  ServiceSubRow,
  ServicesRow,
} from "@/types";

type DemoSubServiceSeed = {
  slug: string;
  name: string;
  description: string;
  price: number;
};

type DemoServiceSeed = {
  slug: string;
  service_name: string;
  category: string;
  description: string;
  price: number;
  waiting: number;
  served: number;
  subServices: DemoSubServiceSeed[];
};

type DemoProjectSeed = {
  id: string;
  user_id: string;
  business_name: string;
  business_logo: string;
  category: string;
  description: string;
  latitude: number;
  longitude: number;
  country: string;
  city: string;
  town: string;
  village: string | null;
  suburb: string;
  working_hours: Json;
  created_at: string;
  services: DemoServiceSeed[];
};

function standardHours(
  open = "08:00",
  close = "20:00",
  sundayOpen = false,
): Json {
  return {
    monday: { is_open: true, open, close },
    tuesday: { is_open: true, open, close },
    wednesday: { is_open: true, open, close },
    thursday: { is_open: true, open, close },
    friday: { is_open: true, open, close },
    saturday: { is_open: true, open: "09:00", close: "19:00" },
    sunday: sundayOpen
      ? { is_open: true, open: "10:00", close: "18:00" }
      : { is_open: false, open: "10:00", close: "18:00" },
  };
}

const DEMO_SEEDS: DemoProjectSeed[] = [
  {
    id: "11111111-1111-4111-8111-111111111101",
    user_id: "00000000-0000-4000-8000-000000000101",
    business_name: "Crown & Fade Studio",
    business_logo: "/demo-logos/crown-fade.jpg",
    category: "Salon & Barbershop",
    description:
      "Modern barbershop and grooming studio delivering sharp fades, precision beard work, and relaxing scalp treatments in the heart of Osu.",
    latitude: 5.556,
    longitude: -0.1815,
    country: "Ghana",
    city: "Accra",
    town: "Osu",
    village: null,
    suburb: "Oxford Street",
    working_hours: standardHours("08:30", "21:00", true),
    created_at: "2026-12-20T09:00:00.000Z",
    services: [
      {
        slug: "haircut",
        service_name: "Precision Haircut",
        category: "Hair",
        description: "Tailored cuts finished with a crisp razor edge and styling.",
        price: 80,
        waiting: 3,
        served: 14,
        subServices: [
          {
            slug: "skin-fade",
            name: "Skin Fade",
            description: "Seamless zero fade blended to your preferred top length.",
            price: 85,
          },
          {
            slug: "taper-fade",
            name: "Taper Fade",
            description: "Clean temple and nape taper for a sharp everyday look.",
            price: 80,
          },
          {
            slug: "executive-cut",
            name: "Executive Scissor Cut",
            description: "Classic scissor-over-comb trim with hot towel finish.",
            price: 95,
          },
        ],
      },
      {
        slug: "beard",
        service_name: "Beard Grooming",
        category: "Beard",
        description: "Full beard shaping, line-up, and nourishing oil treatment.",
        price: 55,
        waiting: 2,
        served: 9,
        subServices: [
          {
            slug: "hot-towel-shave",
            name: "Hot Towel Shave",
            description: "Steamed towel straight-razor shave with soothing balm.",
            price: 65,
          },
          {
            slug: "beard-sculpt",
            name: "Beard Sculpt & Dye",
            description: "Shape definition paired with natural-tone enhancement.",
            price: 85,
          },
        ],
      },
      {
        slug: "locs",
        service_name: "Locs & Twists",
        category: "Styling",
        description: "Protective loc maintenance, retwists, and neat parting.",
        price: 150,
        waiting: 1,
        served: 6,
        subServices: [
          {
            slug: "retwist",
            name: "Root Retwist",
            description: "Clarifying wash followed by a neat palm-roll retwist.",
            price: 140,
          },
          {
            slug: "two-strand",
            name: "Two-Strand Twists",
            description: "Defined moisturizing twists tailored to hair texture.",
            price: 170,
          },
        ],
      },
      {
        slug: "scalp-spa",
        service_name: "Wash & Scalp Therapy",
        category: "Treatment",
        description: "Deep cleanse, steam hydration, and relaxing scalp massage.",
        price: 70,
        waiting: 1,
        served: 8,
        subServices: [
          {
            slug: "charcoal-detox",
            name: "Charcoal Detox Wash",
            description: "Clears product buildup and refreshes the scalp.",
            price: 75,
          },
          {
            slug: "steam-condition",
            name: "Steam Conditioning",
            description: "Warm mist treatment to lock in moisture and shine.",
            price: 90,
          },
        ],
      },
      {
        slug: "kids-cut",
        service_name: "Kids Haircut",
        category: "Kids",
        description: "Patient, gentle haircuts in a welcoming chair for kids.",
        price: 50,
        waiting: 1,
        served: 11,
        subServices: [
          {
            slug: "school-trim",
            name: "Neat School Trim",
            description: "Clean, low-maintenance cut for school days.",
            price: 45,
          },
          {
            slug: "fade-design",
            name: "Fade + Simple Line Design",
            description: "Fresh fade finished with a clean side part or wave line.",
            price: 60,
          },
        ],
      },
    ],
  },
  {
    id: "11111111-1111-4111-8111-111111111102",
    user_id: "00000000-0000-4000-8000-000000000102",
    business_name: "MedCare Express Clinic",
    business_logo: "/demo-logos/medcare-clinic.jpg",
    category: "Hospital & Clinic",
    description:
      "Walk-in family clinic offering fast doctor consultations, lab diagnostics, pharmacy pickup, and preventive health screenings.",
    latitude: 5.635,
    longitude: -0.155,
    country: "Ghana",
    city: "Accra",
    town: "East Legon",
    village: null,
    suburb: "Boundary Road",
    working_hours: standardHours("07:00", "22:00", true),
    created_at: "2026-12-19T09:00:00.000Z",
    services: [
      {
        slug: "consultation",
        service_name: "Doctor Consultation",
        category: "General Care",
        description: "Same-day checkups with licensed physicians for adults and kids.",
        price: 120,
        waiting: 4,
        served: 22,
        subServices: [
          {
            slug: "general-gp",
            name: "General Practitioner Visit",
            description: "Comprehensive physical exam and treatment plan.",
            price: 120,
          },
          {
            slug: "pediatric",
            name: "Pediatric Consultation",
            description: "Dedicated care for infants, children, and teens.",
            price: 140,
          },
          {
            slug: "follow-up",
            name: "Follow-Up Review",
            description: "Lab result review and medication adjustment visit.",
            price: 70,
          },
        ],
      },
      {
        slug: "lab-tests",
        service_name: "Laboratory Diagnostics",
        category: "Diagnostics",
        description: "Rapid, accurate blood and wellness tests with same-day results.",
        price: 95,
        waiting: 2,
        served: 17,
        subServices: [
          {
            slug: "malaria-fbc",
            name: "Malaria & Full Blood Count",
            description: "Fast screening completed within 45 minutes.",
            price: 95,
          },
          {
            slug: "lipid-panel",
            name: "Lipid & Sugar Profile",
            description: "Cholesterol and fasting blood glucose panel.",
            price: 130,
          },
        ],
      },
      {
        slug: "pharmacy",
        service_name: "Express Pharmacy",
        category: "Pharmacy",
        description: "Quick prescription dispensing and pharmacist guidance.",
        price: 25,
        waiting: 1,
        served: 19,
        subServices: [
          {
            slug: "rx-fill",
            name: "Prescription Fill",
            description: "Join the queue ahead so your medicines are ready.",
            price: 0,
          },
          {
            slug: "med-counsel",
            name: "Medication Counseling",
            description: "Private 10-minute dosage and interaction check.",
            price: 25,
          },
        ],
      },
      {
        slug: "dental",
        service_name: "Dental Care",
        category: "Dental",
        description: "Routine cleanings, checkups, and urgent toothache relief.",
        price: 180,
        waiting: 1,
        served: 7,
        subServices: [
          {
            slug: "scaling-polish",
            name: "Scaling & Polishing",
            description: "Gentle deep cleaning to remove plaque and stains.",
            price: 180,
          },
          {
            slug: "dental-check",
            name: "Dental Exam & X-Ray",
            description: "Full oral checkup with digital imaging.",
            price: 150,
          },
        ],
      },
      {
        slug: "vitals",
        service_name: "Vitals & Screening",
        category: "Wellness",
        description: "Quick blood pressure, BMI, and preventive checks.",
        price: 45,
        waiting: 0,
        served: 15,
        subServices: [
          {
            slug: "bp-sugar",
            name: "Blood Pressure & Glucose",
            description: "Immediate readings recorded with health advice.",
            price: 45,
          },
          {
            slug: "pre-employment",
            name: "Wellness Check Package",
            description: "Vitals, vision check, and summary health card.",
            price: 210,
          },
        ],
      },
    ],
  },
  {
    id: "11111111-1111-4111-8111-111111111103",
    user_id: "00000000-0000-4000-8000-000000000103",
    business_name: "Saffron Kitchen",
    business_logo: "/demo-logos/saffron-kitchen.jpg",
    category: "Restaurant",
    description:
      "Contemporary Ghanaian and grill restaurant serving smoky jollof, charcoal platters, and chef specials with quick table seating.",
    latitude: 5.6037,
    longitude: -0.1755,
    country: "Ghana",
    city: "Accra",
    town: "Airport Residential",
    village: null,
    suburb: "Liberation Road",
    working_hours: standardHours("11:00", "23:00", true),
    created_at: "2026-12-18T09:00:00.000Z",
    services: [
      {
        slug: "dine-in",
        service_name: "Table Seating (Dine-In)",
        category: "Seating",
        description: "Hold your spot in the dining room queue before you arrive.",
        price: 0,
        waiting: 5,
        served: 31,
        subServices: [
          {
            slug: "table-2",
            name: "Table for 2",
            description: "Cozy booth or window table for two guests.",
            price: 0,
          },
          {
            slug: "table-4",
            name: "Family Table (4–6)",
            description: "Spacious table ideal for families or small groups.",
            price: 0,
          },
          {
            slug: "terrace",
            name: "Outdoor Terrace",
            description: "Open-air evening seating with lounge ambiance.",
            price: 0,
          },
        ],
      },
      {
        slug: "grill-platters",
        service_name: "Charcoal Grill Platters",
        category: "Main Dishes",
        description: "Slow-grilled meats and fresh sides prepared to order.",
        price: 165,
        waiting: 2,
        served: 18,
        subServices: [
          {
            slug: "chicken-platter",
            name: "Spiced Chicken Platter",
            description: "Half grilled chicken with kelewele and slaw.",
            price: 135,
          },
          {
            slug: "tilapia-banku",
            name: "Grilled Tilapia & Banku",
            description: "Whole seasoned tilapia with pepper sauce and shito.",
            price: 175,
          },
        ],
      },
      {
        slug: "signature-rice",
        service_name: "Signature Rice Bowls",
        category: "Main Dishes",
        description: "Aromatic party jollof, fried rice, and waakye specials.",
        price: 95,
        waiting: 2,
        served: 25,
        subServices: [
          {
            slug: "jollof-combo",
            name: "Smoky Jollof Combo",
            description: "Jollof rice with roasted chicken and fried plantain.",
            price: 95,
          },
          {
            slug: "seafood-fried",
            name: "Seafood Fried Rice",
            description: "Wok-tossed rice with prawns, calamari, and herbs.",
            price: 145,
          },
        ],
      },
      {
        slug: "takeaway",
        service_name: "Express Takeaway Pickup",
        category: "Pickup",
        description: "Order ahead and skip the counter queue on arrival.",
        price: 85,
        waiting: 3,
        served: 20,
        subServices: [
          {
            slug: "lunch-box",
            name: "Chef Lunch Box",
            description: "Balanced meal packed hot for office or home.",
            price: 85,
          },
          {
            slug: "group-pack",
            name: "Group Share Pack (4)",
            description: "Generous platter with rice, grill, and drinks.",
            price: 360,
          },
        ],
      },
      {
        slug: "drinks-desserts",
        service_name: "Drinks & Desserts",
        category: "Beverages",
        description: "Chilled house juices, mocktails, and sweet finishes.",
        price: 45,
        waiting: 0,
        served: 14,
        subServices: [
          {
            slug: "sobolo-mint",
            name: "Hibiscus Mint Sobolo",
            description: "Freshly brewed spiced hibiscus served ice-cold.",
            price: 35,
          },
          {
            slug: "mango-breeze",
            name: "Tropical Mango Mocktail",
            description: "Ripe mango, lime, and sparkling ginger blend.",
            price: 50,
          },
        ],
      },
    ],
  },
  {
    id: "11111111-1111-4111-8111-111111111104",
    user_id: "00000000-0000-4000-8000-000000000104",
    business_name: "SwiftFix Tech Hub",
    business_logo: "/demo-logos/swiftfix-tech.jpg",
    category: "Repair Shop",
    description:
      "Trusted same-day phone, tablet, and laptop repair center with genuine parts, clear pricing, and warranty support.",
    latitude: 5.5685,
    longitude: -0.2195,
    country: "Ghana",
    city: "Accra",
    town: "Circle",
    village: null,
    suburb: "Kwame Nkrumah Interchange",
    working_hours: standardHours("08:00", "19:30", false),
    created_at: "2026-12-17T09:00:00.000Z",
    services: [
      {
        slug: "screen-repair",
        service_name: "Screen Replacement",
        category: "Phones",
        description: "Crisp OEM-grade display swaps done in under 60 minutes.",
        price: 450,
        waiting: 2,
        served: 13,
        subServices: [
          {
            slug: "iphone-screen",
            name: "iPhone OLED Display",
            description: "True Tone calibrated screen with sealed gasket.",
            price: 650,
          },
          {
            slug: "android-screen",
            name: "Android LCD / AMOLED",
            description: "Quality replacement screens for Samsung, Tecno & more.",
            price: 380,
          },
        ],
      },
      {
        slug: "battery",
        service_name: "Battery Replacement",
        category: "Phones",
        description: "Restore full-day battery life with tested high-capacity cells.",
        price: 220,
        waiting: 1,
        served: 16,
        subServices: [
          {
            slug: "phone-battery",
            name: "Smartphone Battery Swap",
            description: "Includes battery health test and 3-month warranty.",
            price: 220,
          },
          {
            slug: "laptop-battery",
            name: "Laptop Battery Fitment",
            description: "Safe replacement with power calibration check.",
            price: 480,
          },
        ],
      },
      {
        slug: "laptop-service",
        service_name: "Laptop Servicing",
        category: "Computers",
        description: "Hardware diagnostics, thermal cleaning, and speed upgrades.",
        price: 180,
        waiting: 1,
        served: 9,
        subServices: [
          {
            slug: "ssd-ram",
            name: "SSD / RAM Upgrade",
            description: "Boost boot times with fast storage and data cloning.",
            price: 250,
          },
          {
            slug: "fan-paste",
            name: "Thermal Paste & Cleaning",
            description: "Dust removal and fresh cooling paste to stop overheating.",
            price: 180,
          },
        ],
      },
      {
        slug: "charging-port",
        service_name: "Charging & Audio Fix",
        category: "Hardware",
        description: "Fix loose USB ports, muted speakers, and microphone faults.",
        price: 160,
        waiting: 0,
        served: 10,
        subServices: [
          {
            slug: "port-clean",
            name: "Port Deep Clean",
            description: "Safe lint and corrosion removal for fast charging.",
            price: 60,
          },
          {
            slug: "port-swap",
            name: "Charging Port Replacement",
            description: "Micro-soldered USB-C or Lightning port repair.",
            price: 190,
          },
        ],
      },
      {
        slug: "software",
        service_name: "Software & Diagnostics",
        category: "Software",
        description: "OS reinstalls, virus cleanup, and safe data backup.",
        price: 120,
        waiting: 1,
        served: 12,
        subServices: [
          {
            slug: "os-refresh",
            name: "OS Install & Setup",
            description: "Clean Windows, macOS, or mobile software recovery.",
            price: 140,
          },
          {
            slug: "data-transfer",
            name: "Phone-to-Phone Backup",
            description: "Secure transfer of contacts, photos, and apps.",
            price: 90,
          },
        ],
      },
    ],
  },
  {
    id: "11111111-1111-4111-8111-111111111105",
    user_id: "00000000-0000-4000-8000-000000000105",
    business_name: "Serene Glow Spa",
    business_logo: "/demo-logos/serene-glow.jpg",
    category: "Beauty & Wellness",
    description:
      "Calm urban sanctuary specializing in revitalizing facials, aromatherapy massage, manicures, and bridal prep packages.",
    latitude: 5.5765,
    longitude: -0.172,
    country: "Ghana",
    city: "Accra",
    town: "Cantonments",
    village: null,
    suburb: "Switchback Road",
    working_hours: standardHours("09:00", "20:00", true),
    created_at: "2026-12-16T09:00:00.000Z",
    services: [
      {
        slug: "facials",
        service_name: "Glow Facial Therapy",
        category: "Skincare",
        description: "Customized deep cleansing and radiance treatments for every skin type.",
        price: 220,
        waiting: 2,
        served: 11,
        subServices: [
          {
            slug: "hydra-facial",
            name: "Hydra-Moisture Facial",
            description: "Gentle exfoliation with intense hyaluronic hydration.",
            price: 260,
          },
          {
            slug: "vitamin-c",
            name: "Vitamin C Brightening",
            description: "Evens skin tone and boosts natural luminosity.",
            price: 220,
          },
        ],
      },
      {
        slug: "massage",
        service_name: "Therapeutic Massage",
        category: "Body",
        description: "Relieve muscle tension in quiet, aromatherapy-scented suites.",
        price: 280,
        waiting: 1,
        served: 14,
        subServices: [
          {
            slug: "swedish-60",
            name: "Swedish Massage (60 min)",
            description: "Long, soothing strokes to restore calm and circulation.",
            price: 280,
          },
          {
            slug: "deep-tissue",
            name: "Deep Tissue Relief",
            description: "Focused pressure for tight shoulders, neck, and back.",
            price: 340,
          },
        ],
      },
      {
        slug: "nails",
        service_name: "Manicure & Pedicure",
        category: "Nails",
        description: "Spotless nail care with long-wear gel polish finishes.",
        price: 130,
        waiting: 2,
        served: 16,
        subServices: [
          {
            slug: "gel-mani",
            name: "Classic Gel Manicure",
            description: "Cuticle care, shaping, and glossy UV-cured color.",
            price: 120,
          },
          {
            slug: "spa-pedi",
            name: "Luxury Spa Pedicure",
            description: "Mineral soak, scrub, heel smoothing, and massage.",
            price: 160,
          },
        ],
      },
      {
        slug: "brows-lashes",
        service_name: "Brows & Lashes",
        category: "Beauty",
        description: "Natural framing and subtle volume tailored to your features.",
        price: 140,
        waiting: 1,
        served: 9,
        subServices: [
          {
            slug: "brow-tint",
            name: "Brow Shaping & Tint",
            description: "Clean mapping with soft, natural-looking definition.",
            price: 110,
          },
          {
            slug: "lash-lift",
            name: "Keratin Lash Lift",
            description: "Lifts and curls natural lashes for up to 6 weeks.",
            price: 210,
          },
        ],
      },
      {
        slug: "body-scrub",
        service_name: "Body Polish & Wrap",
        category: "Body",
        description: "Botanical sugar exfoliation and silky shea butter hydration.",
        price: 240,
        waiting: 0,
        served: 6,
        subServices: [
          {
            slug: "coffee-glow",
            name: "Coffee & Shea Polish",
            description: "Invigorating scrub that leaves skin smooth and toned.",
            price: 240,
          },
          {
            slug: "detox-clay",
            name: "Mineral Clay Wrap",
            description: "Warm soothing wrap to refresh and soften tired skin.",
            price: 290,
          },
        ],
      },
    ],
  },
  {
    id: "11111111-1111-4111-8111-111111111106",
    user_id: "00000000-0000-4000-8000-000000000106",
    business_name: "PrimeAuto Detailing",
    business_logo: "/demo-logos/primeauto-care.jpg",
    category: "Auto Care",
    description:
      "Premium express car wash, interior deep detailing, ceramic protection, and oil check services along Spintex Road.",
    latitude: 5.631,
    longitude: -0.095,
    country: "Ghana",
    city: "Accra",
    town: "Spintex",
    village: null,
    suburb: "Baatsona",
    working_hours: standardHours("07:30", "19:00", true),
    created_at: "2026-12-15T09:00:00.000Z",
    services: [
      {
        slug: "express-wash",
        service_name: "Exterior Foam Wash",
        category: "Wash",
        description: "Touch-safe snow foam bath, wheel degrease, and microfiber dry.",
        price: 70,
        waiting: 3,
        served: 28,
        subServices: [
          {
            slug: "saloon-wash",
            name: "Sedan / Hatchback",
            description: "Full exterior rinse, foam wash, and tire dressing.",
            price: 70,
          },
          {
            slug: "suv-wash",
            name: "SUV / Pickup Truck",
            description: "Heavy-duty rinse, undercarriage spray, and shine.",
            price: 95,
          },
        ],
      },
      {
        slug: "interior-detail",
        service_name: "Interior Deep Clean",
        category: "Detailing",
        description: "Steam sanitization for seats, carpets, dashboard, and vents.",
        price: 220,
        waiting: 1,
        served: 10,
        subServices: [
          {
            slug: "fabric-shampoo",
            name: "Seat Shampoo & Extraction",
            description: "Lifts deep stains and odors from fabric upholstery.",
            price: 240,
          },
          {
            slug: "leather-care",
            name: "Leather Clean & Condition",
            description: "Gentle pH-balanced treatment to prevent cracking.",
            price: 260,
          },
        ],
      },
      {
        slug: "polish-wax",
        service_name: "Paint Polish & Wax",
        category: "Protection",
        description: "Restores deep showroom gloss and shields against sun fade.",
        price: 380,
        waiting: 1,
        served: 6,
        subServices: [
          {
            slug: "hand-wax",
            name: "Carnauba Gloss Wax",
            description: "Smooth protective coat with water-beading finish.",
            price: 280,
          },
          {
            slug: "ceramic-spray",
            name: "Ceramic Sealant Coat",
            description: "Long-lasting hydrophobic shine against dust and rain.",
            price: 450,
          },
        ],
      },
      {
        slug: "engine-bay",
        service_name: "Engine Bay Cleaning",
        category: "Maintenance",
        description: "Safe degreasing and protective dressing for covered engines.",
        price: 110,
        waiting: 0,
        served: 8,
        subServices: [
          {
            slug: "steam-degrease",
            name: "Dry Steam Degrease",
            description: "Sensor-safe cleaning that removes oil and red dust.",
            price: 110,
          },
          {
            slug: "trim-dress",
            name: "Trim & Hose Protectant",
            description: "Restores matte black finish to plastics and rubber.",
            price: 140,
          },
        ],
      },
      {
        slug: "headlight-tyre",
        service_name: "Headlight & Tyre Care",
        category: "Maintenance",
        description: "Restore cloudy lamps and check tyre pressure and tread.",
        price: 90,
        waiting: 1,
        served: 12,
        subServices: [
          {
            slug: "headlight-restore",
            name: "Headlight Clarity Restore",
            description: "Wet-sand and UV seal for brighter night visibility.",
            price: 150,
          },
          {
            slug: "air-check",
            name: "Nitrogen / Pressure Check",
            description: "Precision inflation and visual tread safety check.",
            price: 35,
          },
        ],
      },
    ],
  },
  {
    id: "11111111-1111-4111-8111-111111111107",
    user_id: "00000000-0000-4000-8000-000000000107",
    business_name: "FreshWave Laundry",
    business_logo: "/demo-logos/freshwave-laundry.jpg",
    category: "Laundry & Dry Cleaning",
    description:
      "Fast drop-off laundry, delicate dry cleaning, steam pressing, and crisp stain removal with real-time pickup queue alerts.",
    latitude: 5.5605,
    longitude: -0.2065,
    country: "Ghana",
    city: "Accra",
    town: "Adabraka",
    village: null,
    suburb: "Castle Road",
    working_hours: standardHours("07:30", "19:30", false),
    created_at: "2026-12-14T09:00:00.000Z",
    services: [
      {
        slug: "wash-fold",
        service_name: "Wash & Fold",
        category: "Laundry",
        description: "Sorted, freshly washed, tumble-dried, and neatly folded.",
        price: 65,
        waiting: 2,
        served: 21,
        subServices: [
          {
            slug: "bag-regular",
            name: "Standard Bag (up to 5 kg)",
            description: "Everyday clothes washed with gentle detergent.",
            price: 65,
          },
          {
            slug: "bag-family",
            name: "Family Bag (up to 10 kg)",
            description: "Best value load for households and weekly laundry.",
            price: 115,
          },
        ],
      },
      {
        slug: "dry-clean",
        service_name: "Dry Cleaning",
        category: "Dry Clean",
        description: "Gentle solvent cleaning for suits, gowns, and formal wear.",
        price: 90,
        waiting: 1,
        served: 15,
        subServices: [
          {
            slug: "suit-2pc",
            name: "Two-Piece Suit",
            description: "Deep clean, lint removal, and crisp hanger press.",
            price: 120,
          },
          {
            slug: "evening-dress",
            name: "Gown / Kente Care",
            description: "Delicate care preserving beads, silk, and bright dyes.",
            price: 150,
          },
        ],
      },
      {
        slug: "ironing",
        service_name: "Steam Ironing & Press",
        category: "Pressing",
        description: "Wrinkle-free office shirts, trousers, and traditional wear.",
        price: 40,
        waiting: 1,
        served: 18,
        subServices: [
          {
            slug: "shirt-pack",
            name: "5 Shirts Press Pack",
            description: "Crisp collar shaping and hanger-ready finish.",
            price: 45,
          },
          {
            slug: "express-press",
            name: "Same-Day Single Press",
            description: "Ready within 2 hours for urgent meetings or events.",
            price: 30,
          },
        ],
      },
      {
        slug: "bedding",
        service_name: "Duvets & Bedding",
        category: "Home Care",
        description: "Deep hygienic wash for bulky blankets, sheets, and curtains.",
        price: 110,
        waiting: 0,
        served: 9,
        subServices: [
          {
            slug: "duvet-queen",
            name: "Queen / King Duvet",
            description: "Allergen-reducing wash with soft sun-fresh drying.",
            price: 110,
          },
          {
            slug: "curtain-set",
            name: "Curtain Panel Pair",
            description: "Dust extraction, gentle wash, and steam hang.",
            price: 130,
          },
        ],
      },
      {
        slug: "stain-shoe",
        service_name: "Stain & Sneaker Care",
        category: "Specialty",
        description: "Targeted spot lifting and brightening for white sneakers.",
        price: 55,
        waiting: 1,
        served: 11,
        subServices: [
          {
            slug: "oil-stain",
            name: "Stubborn Stain Treatment",
            description: "Pre-treated formula for ink, oil, coffee, and sauce.",
            price: 45,
          },
          {
            slug: "sneaker-clean",
            name: "Sneaker Deep Refresh",
            description: "Uppers, midsoles, and laces cleaned and deodorized.",
            price: 75,
          },
        ],
      },
    ],
  },
];

export const DEMO_PROJECTS: ProjectRow[] = DEMO_SEEDS.map((seed) => ({
  id: seed.id,
  user_id: seed.user_id,
  business_name: seed.business_name,
  business_logo: seed.business_logo,
  category: seed.category,
  description: seed.description,
  working_hours: seed.working_hours,
  latitude: seed.latitude,
  longitude: seed.longitude,
  country: seed.country,
  city: seed.city,
  town: seed.town,
  village: seed.village,
  suburb: seed.suburb,
  created_at: seed.created_at,
  updated_at: seed.created_at,
}));

export const DEMO_SERVICES: ServicesRow[] = DEMO_SEEDS.flatMap((seed) =>
  seed.services.map((service, index) => ({
    id: `22222222-${seed.id.slice(-4)}-4222-8222-${String(index + 1).padStart(12, "0")}`,
    project_id: seed.id,
    service_name: service.service_name,
    category: service.category,
    description: service.description,
    price: service.price,
    image_url: null,
    created_at: new Date(
      Date.parse(seed.created_at) + (5 - index) * 60_000,
    ).toISOString(),
    updated_at: seed.created_at,
  })),
);

export const DEMO_SERVICE_SUBS: ServiceSubRow[] = DEMO_SEEDS.flatMap((seed) =>
  seed.services.flatMap((service, serviceIndex) => {
    const serviceId = `22222222-${seed.id.slice(-4)}-4222-8222-${String(serviceIndex + 1).padStart(12, "0")}`;
    return service.subServices.map((sub, subIndex) => ({
      id: `33333333-${seed.id.slice(-4)}-4333-8333-${String((serviceIndex + 1) * 100 + subIndex + 1).padStart(12, "0")}`,
      service_id: serviceId,
      name: sub.name,
      description: sub.description,
      price: sub.price,
      image_url: null,
      created_at: new Date(
        Date.parse(seed.created_at) + (subIndex + 1) * 30_000,
      ).toISOString(),
      updated_at: seed.created_at,
    }));
  }),
);

export const DEMO_QUEUES: ServiceQueuesRow[] = DEMO_SEEDS.flatMap((seed) =>
  seed.services.flatMap((service, serviceIndex) => {
    const serviceId = `22222222-${seed.id.slice(-4)}-4222-8222-${String(serviceIndex + 1).padStart(12, "0")}`;
    const rows: ServiceQueuesRow[] = [];
    const now = Date.now();
    for (let i = 0; i < service.waiting; i++) {
      rows.push({
        id: `44444444-${seed.id.slice(-4)}-4444-8444-${String((serviceIndex + 1) * 1000 + i + 1).padStart(12, "0")}`,
        user_id: null,
        name: `Guest ${i + 1}`,
        phone_number: `+233 24 ${String(100 + serviceIndex).padStart(3, "0")} ${String(1000 + i + 1).padStart(4, "0")}`,
        project_id: seed.id,
        service_id: serviceId,
        queue_code: `${seed.id.slice(-2)}${serviceIndex + 1}${String(i + 1).padStart(3, "0")}`,
        pin_hash: "demo",
        served: false,
        userMode: "phoneless",
        served_at: null,
        created_at: new Date(now - (i + 1) * 8 * 60_000).toISOString(),
        cancelled: false,
        cancelled_at: null,
        called_at: null,
      });
    }
    for (let i = 0; i < service.served; i++) {
      const ts = new Date(now - (i + 1) * 20 * 60_000).toISOString();
      rows.push({
        id: `55555555-${seed.id.slice(-4)}-4555-8555-${String((serviceIndex + 1) * 1000 + i + 1).padStart(12, "0")}`,
        user_id: null,
        name: `Served Guest ${i + 1}`,
        phone_number: `+233 24 ${String(200 + serviceIndex).padStart(3, "0")} ${String(1000 + i + 1).padStart(4, "0")}`,
        project_id: seed.id,
        service_id: serviceId,
        queue_code: `${seed.id.slice(-2)}${serviceIndex + 6}${String(i + 1).padStart(3, "0")}`,
        pin_hash: "demo",
        served: true,
        userMode: "phoneless",
        served_at: ts,
        created_at: ts,
        cancelled: false,
        cancelled_at: null,
        called_at: ts,
      });
    }
    return rows;
  }),
);

function haversineMeters(
  lat1: number,
  lon1: number,
  lat2: number,
  lon2: number,
): number {
  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const R = 6_371_000;
  const dLat = toRad(lat2 - lat1);
  const dLon = toRad(lon2 - lon1);
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLon / 2) ** 2;
  return 2 * R * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

export function getDemoNearbyProjects(params: {
  p_latitude?: number;
  p_longitude?: number;
  p_limit?: number;
  p_offset?: number;
}): NearbyProject[] {
  const hasCoords =
    typeof params.p_latitude === "number" &&
    typeof params.p_longitude === "number";
  const offset = typeof params.p_offset === "number" ? params.p_offset : 0;
  const limit = typeof params.p_limit === "number" ? params.p_limit : 20;

  const built: NearbyProject[] = DEMO_PROJECTS.map((project) => {
    const services = DEMO_SERVICES.filter(
      (service) => service.project_id === project.id,
    ).map((service) => {
      const subServices = DEMO_SERVICE_SUBS.filter(
        (sub) => sub.service_id === service.id,
      );
      const queues = DEMO_QUEUES.filter(
        (q) => q.service_id === service.id && !q.cancelled,
      );
      return {
        ...service,
        people_in_queue: queues.filter((q) => !q.served).length,
        people_served: queues.filter((q) => q.served).length,
        service_sub: subServices,
      };
    });

    const waiting = services.reduce((sum, s) => sum + s.people_in_queue, 0);
    const served = services.reduce((sum, s) => sum + s.people_served, 0);
    const distanceMeters =
      hasCoords && project.latitude !== null && project.longitude !== null
        ? haversineMeters(
            params.p_latitude!,
            params.p_longitude!,
            project.latitude,
            project.longitude,
          )
        : null;

    return {
      ...project,
      distance_meters: distanceMeters,
      distance_km: distanceMeters !== null ? distanceMeters / 1000 : null,
      people_in_queue: waiting,
      people_served: served,
      people_saved: Math.max(4, Math.floor(served / 2)),
      services,
    };
  });

  if (hasCoords) {
    built.sort(
      (a, b) =>
        (a.distance_meters ?? Number.POSITIVE_INFINITY) -
        (b.distance_meters ?? Number.POSITIVE_INFINITY),
    );
  }

  return built.slice(offset, offset + limit);
}

export function getDemoTableRows(table: string): Record<string, unknown>[] {
  switch (table) {
    case "project":
      return DEMO_PROJECTS as unknown as Record<string, unknown>[];
    case "services":
      return DEMO_SERVICES as unknown as Record<string, unknown>[];
    case "service_sub":
      return DEMO_SERVICE_SUBS as unknown as Record<string, unknown>[];
    case "service_queues":
      return DEMO_QUEUES as unknown as Record<string, unknown>[];
    default:
      return [];
  }
}
