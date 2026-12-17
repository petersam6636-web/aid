
import Image from "next/image";
import Link from "next/link";
import {
  ArrowRight,
  Bookmark,
  ChevronRight,
  Store,
} from "lucide-react";

import DashboardCard from "./DashboardCard";
import type { SavedBusinessPreview } from "./types";

type Props = {
  businesses: SavedBusinessPreview[];
};

export default function SavedBusinessesCard({
  businesses,
}: Props) {
  return (
    <DashboardCard
      title="Saved businesses"
      description="Your favourite places"
      icon={<Bookmark size={19} />}
      action={
        <Link
          href="/saved-businesses"
          aria-label="View all saved businesses"
          className="rounded-lg p-1.5 text-slate-400 transition hover:bg-blue-50 hover:text-blue-600 dark:hover:bg-blue-500/10"
        >
          <ArrowRight size={17} />
        </Link>
      }
    >
      {businesses.length === 0 ? (
        <div className="flex min-h-[190px] flex-col items-center justify-center text-center">
          <Bookmark size={29} className="text-slate-300 dark:text-slate-600" />

          <p className="mt-3 text-xs font-semibold text-slate-600 dark:text-slate-300">
            No saved businesses
          </p>

          <p className="mt-1 text-[11px] text-slate-400">
            Save businesses to access them quickly.
          </p>
        </div>
      ) : (
        <div className="space-y-3">
          {businesses.slice(0, 4).map((business) => (
            <Link
              key={business.id}
              href={business.href ?? `/businesses/${business.id}`}
              className="group flex items-center gap-3 rounded-xl p-2 transition hover:bg-slate-50 dark:hover:bg-slate-800/60"
            >
              <div className="relative flex h-11 w-11 shrink-0 items-center justify-center overflow-hidden rounded-xl bg-blue-50 text-blue-600 dark:bg-blue-500/10 dark:text-blue-400">
                {business.photoUrl ? (
                  <Image
                    src={business.photoUrl}
                    alt={business.businessName}
                    width={44}
                    height={44}
                    unoptimized
                    className="h-full w-full object-cover"
                  />
                ) : (
                  <Store size={19} />
                )}
              </div>

              <div className="min-w-0 flex-1">
                <p className="truncate text-xs font-bold text-slate-900 dark:text-white">
                  {business.businessName}
                </p>

                <p className="mt-1 truncate text-[10px] text-slate-500 dark:text-slate-400">
                  {business.category}
                </p>
              </div>

              <ChevronRight
                size={17}
                className="shrink-0 text-slate-400 transition group-hover:translate-x-0.5 group-hover:text-blue-600"
              />
            </Link>
          ))}
        </div>
      )}
    </DashboardCard>
  );
}