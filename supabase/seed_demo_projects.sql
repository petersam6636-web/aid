-- =============================================================================
-- Buzaid — Demo Projects, Services & Sub-Services Seed (PostgreSQL / Supabase)
-- =============================================================================
-- Inserts 7 realistic businesses across Buzaid's core industries, with
-- 5 services each (35 total) and 73 sub-services.
--
-- Usage in Supabase SQL Editor:
--   Replace `v_owner_id` below with an existing `auth.users(id)` UUID (for
--   example your own business-owner test account) if you want all 7 demo
--   businesses owned by that account, or adjust each row's `user_id` manually.
--   Logos point to `/demo-logos/*.jpg` served from the app's `public/` folder.
-- =============================================================================

DO $$
DECLARE
  v_owner_id uuid;
BEGIN
  -- Pick the first existing user in auth.users as the default owner if present.
  SELECT id INTO v_owner_id FROM auth.users ORDER BY created_at ASC LIMIT 1;

  IF v_owner_id IS NULL THEN
    RAISE EXCEPTION 'No user found in auth.users. Create an account first or set v_owner_id explicitly.';
  END IF;

  -- 1) 7 Demo Projects
  INSERT INTO public.project (
    id, user_id, business_name, business_logo, category, description,
    working_hours, latitude, longitude, country, city, town, village, suburb
  ) VALUES
    (
      '11111111-1111-4111-8111-111111111101', v_owner_id,
      'Crown & Fade Studio', '/demo-logos/crown-fade.jpg', 'Salon & Barbershop',
      'Modern barbershop and grooming studio delivering sharp fades, precision beard work, and relaxing scalp treatments in the heart of Osu.',
      '{"monday":{"is_open":true,"open":"08:30","close":"21:00"},"tuesday":{"is_open":true,"open":"08:30","close":"21:00"},"wednesday":{"is_open":true,"open":"08:30","close":"21:00"},"thursday":{"is_open":true,"open":"08:30","close":"21:00"},"friday":{"is_open":true,"open":"08:30","close":"21:00"},"saturday":{"is_open":true,"open":"09:00","close":"19:00"},"sunday":{"is_open":true,"open":"10:00","close":"18:00"}}'::jsonb,
      5.556, -0.1815, 'Ghana', 'Accra', 'Osu', NULL, 'Oxford Street'
    ),
    (
      '11111111-1111-4111-8111-111111111102', v_owner_id,
      'MedCare Express Clinic', '/demo-logos/medcare-clinic.jpg', 'Hospital & Clinic',
      'Walk-in family clinic offering fast doctor consultations, lab diagnostics, pharmacy pickup, and preventive health screenings.',
      '{"monday":{"is_open":true,"open":"07:00","close":"22:00"},"tuesday":{"is_open":true,"open":"07:00","close":"22:00"},"wednesday":{"is_open":true,"open":"07:00","close":"22:00"},"thursday":{"is_open":true,"open":"07:00","close":"22:00"},"friday":{"is_open":true,"open":"07:00","close":"22:00"},"saturday":{"is_open":true,"open":"09:00","close":"19:00"},"sunday":{"is_open":true,"open":"10:00","close":"18:00"}}'::jsonb,
      5.635, -0.155, 'Ghana', 'Accra', 'East Legon', NULL, 'Boundary Road'
    ),
    (
      '11111111-1111-4111-8111-111111111103', v_owner_id,
      'Saffron Kitchen', '/demo-logos/saffron-kitchen.jpg', 'Restaurant',
      'Contemporary Ghanaian and grill restaurant serving smoky jollof, charcoal platters, and chef specials with quick table seating.',
      '{"monday":{"is_open":true,"open":"11:00","close":"23:00"},"tuesday":{"is_open":true,"open":"11:00","close":"23:00"},"wednesday":{"is_open":true,"open":"11:00","close":"23:00"},"thursday":{"is_open":true,"open":"11:00","close":"23:00"},"friday":{"is_open":true,"open":"11:00","close":"23:00"},"saturday":{"is_open":true,"open":"09:00","close":"19:00"},"sunday":{"is_open":true,"open":"10:00","close":"18:00"}}'::jsonb,
      5.6037, -0.1755, 'Ghana', 'Accra', 'Airport Residential', NULL, 'Liberation Road'
    ),
    (
      '11111111-1111-4111-8111-111111111104', v_owner_id,
      'SwiftFix Tech Hub', '/demo-logos/swiftfix-tech.jpg', 'Repair Shop',
      'Trusted same-day phone, tablet, and laptop repair center with genuine parts, clear pricing, and warranty support.',
      '{"monday":{"is_open":true,"open":"08:00","close":"19:30"},"tuesday":{"is_open":true,"open":"08:00","close":"19:30"},"wednesday":{"is_open":true,"open":"08:00","close":"19:30"},"thursday":{"is_open":true,"open":"08:00","close":"19:30"},"friday":{"is_open":true,"open":"08:00","close":"19:30"},"saturday":{"is_open":true,"open":"09:00","close":"19:00"},"sunday":{"is_open":false,"open":"10:00","close":"18:00"}}'::jsonb,
      5.5685, -0.2195, 'Ghana', 'Accra', 'Circle', NULL, 'Kwame Nkrumah Interchange'
    ),
    (
      '11111111-1111-4111-8111-111111111105', v_owner_id,
      'Serene Glow Spa', '/demo-logos/serene-glow.jpg', 'Beauty & Wellness',
      'Calm urban sanctuary specializing in revitalizing facials, aromatherapy massage, manicures, and bridal prep packages.',
      '{"monday":{"is_open":true,"open":"09:00","close":"20:00"},"tuesday":{"is_open":true,"open":"09:00","close":"20:00"},"wednesday":{"is_open":true,"open":"09:00","close":"20:00"},"thursday":{"is_open":true,"open":"09:00","close":"20:00"},"friday":{"is_open":true,"open":"09:00","close":"20:00"},"saturday":{"is_open":true,"open":"09:00","close":"19:00"},"sunday":{"is_open":true,"open":"10:00","close":"18:00"}}'::jsonb,
      5.5765, -0.172, 'Ghana', 'Accra', 'Cantonments', NULL, 'Switchback Road'
    ),
    (
      '11111111-1111-4111-8111-111111111106', v_owner_id,
      'PrimeAuto Detailing', '/demo-logos/primeauto-care.jpg', 'Auto Care',
      'Premium express car wash, interior deep detailing, ceramic protection, and oil check services along Spintex Road.',
      '{"monday":{"is_open":true,"open":"07:30","close":"19:00"},"tuesday":{"is_open":true,"open":"07:30","close":"19:00"},"wednesday":{"is_open":true,"open":"07:30","close":"19:00"},"thursday":{"is_open":true,"open":"07:30","close":"19:00"},"friday":{"is_open":true,"open":"07:30","close":"19:00"},"saturday":{"is_open":true,"open":"09:00","close":"19:00"},"sunday":{"is_open":true,"open":"10:00","close":"18:00"}}'::jsonb,
      5.631, -0.095, 'Ghana', 'Accra', 'Spintex', NULL, 'Baatsona'
    ),
    (
      '11111111-1111-4111-8111-111111111107', v_owner_id,
      'FreshWave Laundry', '/demo-logos/freshwave-laundry.jpg', 'Laundry & Dry Cleaning',
      'Fast drop-off laundry, delicate dry cleaning, steam pressing, and crisp stain removal with real-time pickup queue alerts.',
      '{"monday":{"is_open":true,"open":"07:30","close":"19:30"},"tuesday":{"is_open":true,"open":"07:30","close":"19:30"},"wednesday":{"is_open":true,"open":"07:30","close":"19:30"},"thursday":{"is_open":true,"open":"07:30","close":"19:30"},"friday":{"is_open":true,"open":"07:30","close":"19:30"},"saturday":{"is_open":true,"open":"09:00","close":"19:00"},"sunday":{"is_open":false,"open":"10:00","close":"18:00"}}'::jsonb,
      5.5605, -0.2065, 'Ghana', 'Accra', 'Adabraka', NULL, 'Castle Road'
    )
  ON CONFLICT (id) DO NOTHING;

  -- 2) 35 Services (5 per project)
  INSERT INTO public.services (id, project_id, service_name, category, description, price) VALUES
    -- Crown & Fade Studio
    ('22222222-1101-4222-8222-000000000001', '11111111-1111-4111-8111-111111111101', 'Precision Haircut', 'Hair', 'Tailored cuts finished with a crisp razor edge and styling.', 80),
    ('22222222-1101-4222-8222-000000000002', '11111111-1111-4111-8111-111111111101', 'Beard Grooming', 'Beard', 'Full beard shaping, line-up, and nourishing oil treatment.', 55),
    ('22222222-1101-4222-8222-000000000003', '11111111-1111-4111-8111-111111111101', 'Locs & Twists', 'Styling', 'Protective loc maintenance, retwists, and neat parting.', 150),
    ('22222222-1101-4222-8222-000000000004', '11111111-1111-4111-8111-111111111101', 'Wash & Scalp Therapy', 'Treatment', 'Deep cleanse, steam hydration, and relaxing scalp massage.', 70),
    ('22222222-1101-4222-8222-000000000005', '11111111-1111-4111-8111-111111111101', 'Kids Haircut', 'Kids', 'Patient, gentle haircuts in a welcoming chair for kids.', 50),
    -- MedCare Express Clinic
    ('22222222-1102-4222-8222-000000000001', '11111111-1111-4111-8111-111111111102', 'Doctor Consultation', 'General Care', 'Same-day checkups with licensed physicians for adults and kids.', 120),
    ('22222222-1102-4222-8222-000000000002', '11111111-1111-4111-8111-111111111102', 'Laboratory Diagnostics', 'Diagnostics', 'Rapid, accurate blood and wellness tests with same-day results.', 95),
    ('22222222-1102-4222-8222-000000000003', '11111111-1111-4111-8111-111111111102', 'Express Pharmacy', 'Pharmacy', 'Quick prescription dispensing and pharmacist guidance.', 25),
    ('22222222-1102-4222-8222-000000000004', '11111111-1111-4111-8111-111111111102', 'Dental Care', 'Dental', 'Routine cleanings, checkups, and urgent toothache relief.', 180),
    ('22222222-1102-4222-8222-000000000005', '11111111-1111-4111-8111-111111111102', 'Vitals & Screening', 'Wellness', 'Quick blood pressure, BMI, and preventive checks.', 45),
    -- Saffron Kitchen
    ('22222222-1103-4222-8222-000000000001', '11111111-1111-4111-8111-111111111103', 'Table Seating (Dine-In)', 'Seating', 'Hold your spot in the dining room queue before you arrive.', 0),
    ('22222222-1103-4222-8222-000000000002', '11111111-1111-4111-8111-111111111103', 'Charcoal Grill Platters', 'Main Dishes', 'Slow-grilled meats and fresh sides prepared to order.', 165),
    ('22222222-1103-4222-8222-000000000003', '11111111-1111-4111-8111-111111111103', 'Signature Rice Bowls', 'Main Dishes', 'Aromatic party jollof, fried rice, and waakye specials.', 95),
    ('22222222-1103-4222-8222-000000000004', '11111111-1111-4111-8111-111111111103', 'Express Takeaway Pickup', 'Pickup', 'Order ahead and skip the counter queue on arrival.', 85),
    ('22222222-1103-4222-8222-000000000005', '11111111-1111-4111-8111-111111111103', 'Drinks & Desserts', 'Beverages', 'Chilled house juices, mocktails, and sweet finishes.', 45),
    -- SwiftFix Tech Hub
    ('22222222-1104-4222-8222-000000000001', '11111111-1111-4111-8111-111111111104', 'Screen Replacement', 'Phones', 'Crisp OEM-grade display swaps done in under 60 minutes.', 450),
    ('22222222-1104-4222-8222-000000000002', '11111111-1111-4111-8111-111111111104', 'Battery Replacement', 'Phones', 'Restore full-day battery life with tested high-capacity cells.', 220),
    ('22222222-1104-4222-8222-000000000003', '11111111-1111-4111-8111-111111111104', 'Laptop Servicing', 'Computers', 'Hardware diagnostics, thermal cleaning, and speed upgrades.', 180),
    ('22222222-1104-4222-8222-000000000004', '11111111-1111-4111-8111-111111111104', 'Charging & Audio Fix', 'Hardware', 'Fix loose USB ports, muted speakers, and microphone faults.', 160),
    ('22222222-1104-4222-8222-000000000005', '11111111-1111-4111-8111-111111111104', 'Software & Diagnostics', 'Software', 'OS reinstalls, virus cleanup, and safe data backup.', 120),
    -- Serene Glow Spa
    ('22222222-1105-4222-8222-000000000001', '11111111-1111-4111-8111-111111111105', 'Glow Facial Therapy', 'Skincare', 'Customized deep cleansing and radiance treatments for every skin type.', 220),
    ('22222222-1105-4222-8222-000000000002', '11111111-1111-4111-8111-111111111105', 'Therapeutic Massage', 'Body', 'Relieve muscle tension in quiet, aromatherapy-scented suites.', 280),
    ('22222222-1105-4222-8222-000000000003', '11111111-1111-4111-8111-111111111105', 'Manicure & Pedicure', 'Nails', 'Spotless nail care with long-wear gel polish finishes.', 130),
    ('22222222-1105-4222-8222-000000000004', '11111111-1111-4111-8111-111111111105', 'Brows & Lashes', 'Beauty', 'Natural framing and subtle volume tailored to your features.', 140),
    ('22222222-1105-4222-8222-000000000005', '11111111-1111-4111-8111-111111111105', 'Body Polish & Wrap', 'Body', 'Botanical sugar exfoliation and silky shea butter hydration.', 240),
    -- PrimeAuto Detailing
    ('22222222-1106-4222-8222-000000000001', '11111111-1111-4111-8111-111111111106', 'Exterior Foam Wash', 'Wash', 'Touch-safe snow foam bath, wheel degrease, and microfiber dry.', 70),
    ('22222222-1106-4222-8222-000000000002', '11111111-1111-4111-8111-111111111106', 'Interior Deep Clean', 'Detailing', 'Steam sanitization for seats, carpets, dashboard, and vents.', 220),
    ('22222222-1106-4222-8222-000000000003', '11111111-1111-4111-8111-111111111106', 'Paint Polish & Wax', 'Protection', 'Restores deep showroom gloss and shields against sun fade.', 380),
    ('22222222-1106-4222-8222-000000000004', '11111111-1111-4111-8111-111111111106', 'Engine Bay Cleaning', 'Maintenance', 'Safe degreasing and protective dressing for covered engines.', 110),
    ('22222222-1106-4222-8222-000000000005', '11111111-1111-4111-8111-111111111106', 'Headlight & Tyre Care', 'Maintenance', 'Restore cloudy lamps and check tyre pressure and tread.', 90),
    -- FreshWave Laundry
    ('22222222-1107-4222-8222-000000000001', '11111111-1111-4111-8111-111111111107', 'Wash & Fold', 'Laundry', 'Sorted, freshly washed, tumble-dried, and neatly folded.', 65),
    ('22222222-1107-4222-8222-000000000002', '11111111-1111-4111-8111-111111111107', 'Dry Cleaning', 'Dry Clean', 'Gentle solvent cleaning for suits, gowns, and formal wear.', 90),
    ('22222222-1107-4222-8222-000000000003', '11111111-1111-4111-8111-111111111107', 'Steam Ironing & Press', 'Pressing', 'Wrinkle-free office shirts, trousers, and traditional wear.', 40),
    ('22222222-1107-4222-8222-000000000004', '11111111-1111-4111-8111-111111111107', 'Duvets & Bedding', 'Home Care', 'Deep hygienic wash for bulky blankets, sheets, and curtains.', 110),
    ('22222222-1107-4222-8222-000000000005', '11111111-1111-4111-8111-111111111107', 'Stain & Sneaker Care', 'Specialty', 'Targeted spot lifting and brightening for white sneakers.', 55)
  ON CONFLICT (id) DO NOTHING;

  -- 3) 73 Sub-Services
  INSERT INTO public.service_sub (id, service_id, name, description, price) VALUES
    -- Crown & Fade Studio
    ('33333333-1101-4333-8333-000000000101', '22222222-1101-4222-8222-000000000001', 'Skin Fade', 'Seamless zero fade blended to your preferred top length.', 85),
    ('33333333-1101-4333-8333-000000000102', '22222222-1101-4222-8222-000000000001', 'Taper Fade', 'Clean temple and nape taper for a sharp everyday look.', 80),
    ('33333333-1101-4333-8333-000000000103', '22222222-1101-4222-8222-000000000001', 'Executive Scissor Cut', 'Classic scissor-over-comb trim with hot towel finish.', 95),
    ('33333333-1101-4333-8333-000000000201', '22222222-1101-4222-8222-000000000002', 'Hot Towel Shave', 'Steamed towel straight-razor shave with soothing balm.', 65),
    ('33333333-1101-4333-8333-000000000202', '22222222-1101-4222-8222-000000000002', 'Beard Sculpt & Dye', 'Shape definition paired with natural-tone enhancement.', 85),
    ('33333333-1101-4333-8333-000000000301', '22222222-1101-4222-8222-000000000003', 'Root Retwist', 'Clarifying wash followed by a neat palm-roll retwist.', 140),
    ('33333333-1101-4333-8333-000000000302', '22222222-1101-4222-8222-000000000003', 'Two-Strand Twists', 'Defined moisturizing twists tailored to hair texture.', 170),
    ('33333333-1101-4333-8333-000000000401', '22222222-1101-4222-8222-000000000004', 'Charcoal Detox Wash', 'Clears product buildup and refreshes the scalp.', 75),
    ('33333333-1101-4333-8333-000000000402', '22222222-1101-4222-8222-000000000004', 'Steam Conditioning', 'Warm mist treatment to lock in moisture and shine.', 90),
    ('33333333-1101-4333-8333-000000000501', '22222222-1101-4222-8222-000000000005', 'Neat School Trim', 'Clean, low-maintenance cut for school days.', 45),
    ('33333333-1101-4333-8333-000000000502', '22222222-1101-4222-8222-000000000005', 'Fade + Simple Line Design', 'Fresh fade finished with a clean side part or wave line.', 60),
    -- MedCare Express Clinic
    ('33333333-1102-4333-8333-000000000101', '22222222-1102-4222-8222-000000000001', 'General Practitioner Visit', 'Comprehensive physical exam and treatment plan.', 120),
    ('33333333-1102-4333-8333-000000000102', '22222222-1102-4222-8222-000000000001', 'Pediatric Consultation', 'Dedicated care for infants, children, and teens.', 140),
    ('33333333-1102-4333-8333-000000000103', '22222222-1102-4222-8222-000000000001', 'Follow-Up Review', 'Lab result review and medication adjustment visit.', 70),
    ('33333333-1102-4333-8333-000000000201', '22222222-1102-4222-8222-000000000002', 'Malaria & Full Blood Count', 'Fast screening completed within 45 minutes.', 95),
    ('33333333-1102-4333-8333-000000000202', '22222222-1102-4222-8222-000000000002', 'Lipid & Sugar Profile', 'Cholesterol and fasting blood glucose panel.', 130),
    ('33333333-1102-4333-8333-000000000301', '22222222-1102-4222-8222-000000000003', 'Prescription Fill', 'Join the queue ahead so your medicines are ready.', 0),
    ('33333333-1102-4333-8333-000000000302', '22222222-1102-4222-8222-000000000003', 'Medication Counseling', 'Private 10-minute dosage and interaction check.', 25),
    ('33333333-1102-4333-8333-000000000401', '22222222-1102-4222-8222-000000000004', 'Scaling & Polishing', 'Gentle deep cleaning to remove plaque and stains.', 180),
    ('33333333-1102-4333-8333-000000000402', '22222222-1102-4222-8222-000000000004', 'Dental Exam & X-Ray', 'Full oral checkup with digital imaging.', 150),
    ('33333333-1102-4333-8333-000000000501', '22222222-1102-4222-8222-000000000005', 'Blood Pressure & Glucose', 'Immediate readings recorded with health advice.', 45),
    ('33333333-1102-4333-8333-000000000502', '22222222-1102-4222-8222-000000000005', 'Wellness Check Package', 'Vitals, vision check, and summary health card.', 210),
    -- Saffron Kitchen
    ('33333333-1103-4333-8333-000000000101', '22222222-1103-4222-8222-000000000001', 'Table for 2', 'Cozy booth or window table for two guests.', 0),
    ('33333333-1103-4333-8333-000000000102', '22222222-1103-4222-8222-000000000001', 'Family Table (4–6)', 'Spacious table ideal for families or small groups.', 0),
    ('33333333-1103-4333-8333-000000000103', '22222222-1103-4222-8222-000000000001', 'Outdoor Terrace', 'Open-air evening seating with lounge ambiance.', 0),
    ('33333333-1103-4333-8333-000000000201', '22222222-1103-4222-8222-000000000002', 'Spiced Chicken Platter', 'Half grilled chicken with kelewele and slaw.', 135),
    ('33333333-1103-4333-8333-000000000202', '22222222-1103-4222-8222-000000000002', 'Grilled Tilapia & Banku', 'Whole seasoned tilapia with pepper sauce and shito.', 175),
    ('33333333-1103-4333-8333-000000000301', '22222222-1103-4222-8222-000000000003', 'Smoky Jollof Combo', 'Jollof rice with roasted chicken and fried plantain.', 95),
    ('33333333-1103-4333-8333-000000000302', '22222222-1103-4222-8222-000000000003', 'Seafood Fried Rice', 'Wok-tossed rice with prawns, calamari, and herbs.', 145),
    ('33333333-1103-4333-8333-000000000401', '22222222-1103-4222-8222-000000000004', 'Chef Lunch Box', 'Balanced meal packed hot for office or home.', 85),
    ('33333333-1103-4333-8333-000000000402', '22222222-1103-4222-8222-000000000004', 'Group Share Pack (4)', 'Generous platter with rice, grill, and drinks.', 360),
    ('33333333-1103-4333-8333-000000000501', '22222222-1103-4222-8222-000000000005', 'Hibiscus Mint Sobolo', 'Freshly brewed spiced hibiscus served ice-cold.', 35),
    ('33333333-1103-4333-8333-000000000502', '22222222-1103-4222-8222-000000000005', 'Tropical Mango Mocktail', 'Ripe mango, lime, and sparkling ginger blend.', 50),
    -- SwiftFix Tech Hub
    ('33333333-1104-4333-8333-000000000101', '22222222-1104-4222-8222-000000000001', 'iPhone OLED Display', 'True Tone calibrated screen with sealed gasket.', 650),
    ('33333333-1104-4333-8333-000000000102', '22222222-1104-4222-8222-000000000001', 'Android LCD / AMOLED', 'Quality replacement screens for Samsung, Tecno & more.', 380),
    ('33333333-1104-4333-8333-000000000201', '22222222-1104-4222-8222-000000000002', 'Smartphone Battery Swap', 'Includes battery health test and 3-month warranty.', 220),
    ('33333333-1104-4333-8333-000000000202', '22222222-1104-4222-8222-000000000002', 'Laptop Battery Fitment', 'Safe replacement with power calibration check.', 480),
    ('33333333-1104-4333-8333-000000000301', '22222222-1104-4222-8222-000000000003', 'SSD / RAM Upgrade', 'Boost boot times with fast storage and data cloning.', 250),
    ('33333333-1104-4333-8333-000000000302', '22222222-1104-4222-8222-000000000003', 'Thermal Paste & Cleaning', 'Dust removal and fresh cooling paste to stop overheating.', 180),
    ('33333333-1104-4333-8333-000000000401', '22222222-1104-4222-8222-000000000004', 'Port Deep Clean', 'Safe lint and corrosion removal for fast charging.', 60),
    ('33333333-1104-4333-8333-000000000402', '22222222-1104-4222-8222-000000000004', 'Charging Port Replacement', 'Micro-soldered USB-C or Lightning port repair.', 190),
    ('33333333-1104-4333-8333-000000000501', '22222222-1104-4222-8222-000000000005', 'OS Install & Setup', 'Clean Windows, macOS, or mobile software recovery.', 140),
    ('33333333-1104-4333-8333-000000000502', '22222222-1104-4222-8222-000000000005', 'Phone-to-Phone Backup', 'Secure transfer of contacts, photos, and apps.', 90),
    -- Serene Glow Spa
    ('33333333-1105-4333-8333-000000000101', '22222222-1105-4222-8222-000000000001', 'Hydra-Moisture Facial', 'Gentle exfoliation with intense hyaluronic hydration.', 260),
    ('33333333-1105-4333-8333-000000000102', '22222222-1105-4222-8222-000000000001', 'Vitamin C Brightening', 'Evens skin tone and boosts natural luminosity.', 220),
    ('33333333-1105-4333-8333-000000000201', '22222222-1105-4222-8222-000000000002', 'Swedish Massage (60 min)', 'Long, soothing strokes to restore calm and circulation.', 280),
    ('33333333-1105-4333-8333-000000000202', '22222222-1105-4222-8222-000000000002', 'Deep Tissue Relief', 'Focused pressure for tight shoulders, neck, and back.', 340),
    ('33333333-1105-4333-8333-000000000301', '22222222-1105-4222-8222-000000000003', 'Classic Gel Manicure', 'Cuticle care, shaping, and glossy UV-cured color.', 120),
    ('33333333-1105-4333-8333-000000000302', '22222222-1105-4222-8222-000000000003', 'Luxury Spa Pedicure', 'Mineral soak, scrub, heel smoothing, and massage.', 160),
    ('33333333-1105-4333-8333-000000000401', '22222222-1105-4222-8222-000000000004', 'Brow Shaping & Tint', 'Clean mapping with soft, natural-looking definition.', 110),
    ('33333333-1105-4333-8333-000000000402', '22222222-1105-4222-8222-000000000004', 'Keratin Lash Lift', 'Lifts and curls natural lashes for up to 6 weeks.', 210),
    ('33333333-1105-4333-8333-000000000501', '22222222-1105-4222-8222-000000000005', 'Coffee & Shea Polish', 'Invigorating scrub that leaves skin smooth and toned.', 240),
    ('33333333-1105-4333-8333-000000000502', '22222222-1105-4222-8222-000000000005', 'Mineral Clay Wrap', 'Warm soothing wrap to refresh and soften tired skin.', 290),
    -- PrimeAuto Detailing
    ('33333333-1106-4333-8333-000000000101', '22222222-1106-4222-8222-000000000001', 'Sedan / Hatchback', 'Full exterior rinse, foam wash, and tire dressing.', 70),
    ('33333333-1106-4333-8333-000000000102', '22222222-1106-4222-8222-000000000001', 'SUV / Pickup Truck', 'Heavy-duty rinse, undercarriage spray, and shine.', 95),
    ('33333333-1106-4333-8333-000000000201', '22222222-1106-4222-8222-000000000002', 'Seat Shampoo & Extraction', 'Lifts deep stains and odors from fabric upholstery.', 240),
    ('33333333-1106-4333-8333-000000000202', '22222222-1106-4222-8222-000000000002', 'Leather Clean & Condition', 'Gentle pH-balanced treatment to prevent cracking.', 260),
    ('33333333-1106-4333-8333-000000000301', '22222222-1106-4222-8222-000000000003', 'Carnauba Gloss Wax', 'Smooth protective coat with water-beading finish.', 280),
    ('33333333-1106-4333-8333-000000000302', '22222222-1106-4222-8222-000000000003', 'Ceramic Sealant Coat', 'Long-lasting hydrophobic shine against dust and rain.', 450),
    ('33333333-1106-4333-8333-000000000401', '22222222-1106-4222-8222-000000000004', 'Dry Steam Degrease', 'Sensor-safe cleaning that removes oil and red dust.', 110),
    ('33333333-1106-4333-8333-000000000402', '22222222-1106-4222-8222-000000000004', 'Trim & Hose Protectant', 'Restores matte black finish to plastics and rubber.', 140),
    ('33333333-1106-4333-8333-000000000501', '22222222-1106-4222-8222-000000000005', 'Headlight Clarity Restore', 'Wet-sand and UV seal for brighter night visibility.', 150),
    ('33333333-1106-4333-8333-000000000502', '22222222-1106-4222-8222-000000000005', 'Nitrogen / Pressure Check', 'Precision inflation and visual tread safety check.', 35),
    -- FreshWave Laundry
    ('33333333-1107-4333-8333-000000000101', '22222222-1107-4222-8222-000000000001', 'Standard Bag (up to 5 kg)', 'Everyday clothes washed with gentle detergent.', 65),
    ('33333333-1107-4333-8333-000000000102', '22222222-1107-4222-8222-000000000001', 'Family Bag (up to 10 kg)', 'Best value load for households and weekly laundry.', 115),
    ('33333333-1107-4333-8333-000000000201', '22222222-1107-4222-8222-000000000002', 'Two-Piece Suit', 'Deep clean, lint removal, and crisp hanger press.', 120),
    ('33333333-1107-4333-8333-000000000202', '22222222-1107-4222-8222-000000000002', 'Gown / Kente Care', 'Delicate care preserving beads, silk, and bright dyes.', 150),
    ('33333333-1107-4333-8333-000000000301', '22222222-1107-4222-8222-000000000003', '5 Shirts Press Pack', 'Crisp collar shaping and hanger-ready finish.', 45),
    ('33333333-1107-4333-8333-000000000302', '22222222-1107-4222-8222-000000000003', 'Same-Day Single Press', 'Ready within 2 hours for urgent meetings or events.', 30),
    ('33333333-1107-4333-8333-000000000401', '22222222-1107-4222-8222-000000000004', 'Queen / King Duvet', 'Allergen-reducing wash with soft sun-fresh drying.', 110),
    ('33333333-1107-4333-8333-000000000402', '22222222-1107-4222-8222-000000000004', 'Curtain Panel Pair', 'Dust extraction, gentle wash, and steam hang.', 130),
    ('33333333-1107-4333-8333-000000000501', '22222222-1107-4222-8222-000000000005', 'Stubborn Stain Treatment', 'Pre-treated formula for ink, oil, coffee, and sauce.', 45),
    ('33333333-1107-4333-8333-000000000502', '22222222-1107-4222-8222-000000000005', 'Sneaker Deep Refresh', 'Uppers, midsoles, and laces cleaned and deodorized.', 75)
  ON CONFLICT (id) DO NOTHING;
END $$;
