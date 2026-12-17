"use client";

import { useMemo } from "react";

import { createClient } from "@/lib/supabase/client";
import HeroSection from "./HeroSection";
import NearbyProjects from "./NearbyProjects";

export default function HomePage() {
  const supabase = useMemo(() => createClient(), []);

  return (
    <main className="min-h-screen w-full bg-slate-50 text-slate-900 dark:bg-[#0B1220] dark:text-slate-100">
      <HeroSection supabase={supabase} />
      <NearbyProjects supabase={supabase} />
    </main>
  );
}
