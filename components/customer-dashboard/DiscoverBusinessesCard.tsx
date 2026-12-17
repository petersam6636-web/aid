
import Image from "next/image";
import Link from "next/link";
import {
  ArrowRight,
  ArrowUpRight,
  MapPin,
  Store,
} from "lucide-react";

import DashboardCard from "./DashboardCard";
import type { BusinessPreview } from "./types";

type Props = {
  businesses: BusinessPreview[];
};

export default function DiscoverBusinessesCard({
  businesses,
}: Props) {
  return (
    <DashboardCard
      title="Discover businesses"
      description="Find businesses and services around you"
      icon={<Store size={19} />}
      action={
        <Link
          href="/businesses"
          className="flex items-center gap-1 text-xs font-semibold text-blue-600 hover:text-blue-700 dark:text-blue-400"
        >
          Explore all
          <ArrowRight size={14} />
        </Link>
      }
    >
      {businesses.length === 0 ? (
        <div className="flex min-h-[190px] flex-col items-center justify-center text-center">
          <Store size={30} className="text-slate-300 dark:text-slate-600" />

          <p className="mt-3 text-sm font-semibold text-slate-700 dark:text-slate-300">
            No businesses to show
          </p>

          <p className="mt-1 text-xs text-slate-400">
            Available businesses will appear here.
          </p>
        </div>
      ) : (
        <div className="grid gap-3 sm:grid-cols-2">
          {businesses.slice(0, 4).map((business) => (
            <Link
              key={business.id}
              href={business.href ?? `/businesses/${business.id}`}
              className="group flex min-w-0 items-center gap-3 rounded-2xl border border-slate-100 bg-slate-50/70 p-3 transition hover:border-blue-200 hover:bg-blue-50/60 dark:border-slate-800 dark:bg-slate-800/35 dark:hover:border-blue-500/30 dark:hover:bg-blue-500/5"
            >
              <div className="relative flex h-12 w-12 shrink-0 items-center justify-center overflow-hidden rounded-xl bg-blue-100 text-blue-600 dark:bg-blue-500/10 dark:text-blue-400">
                {business.photoUrl ? (
                  <Image
                    src={business.photoUrl}
                    alt={business.businessName}
                    width={48}
                    height={48}
                    unoptimized
                    className="h-full w-full object-cover"
                  />
                ) : (
                  <Store size={22} />
                )}
              </div>

              <div className="min-w-0 flex-1">
                <p className="truncate text-xs font-bold text-slate-900 transition group-hover:text-blue-600 dark:text-white dark:group-hover:text-blue-400">
                  {business.businessName}
                </p>

                <p className="mt-1 truncate text-[10px] text-slate-500 dark:text-slate-400">
                  {business.category}
                </p>

                {business.city && (
                  <p className="mt-1 flex items-center gap-1 truncate text-[10px] text-slate-400">
                    <MapPin size={11} />
                    {business.city}
                  </p>
                )}
              </div>

              <ArrowUpRight
                size={15}
                className="shrink-0 text-slate-400 transition group-hover:text-blue-600"
              />
            </Link>
          ))}
        </div>
      )}
    </DashboardCard>
  );
}