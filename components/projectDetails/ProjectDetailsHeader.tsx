import { Store } from "lucide-react";

export default function ProjectDetailsHeader() {
  return (
    <div className="relative">
      <div className="relative h-[85px] w-full overflow-visible rounded-t-[24px] bg-gradient-to-r from-blue-700 via-blue-600 to-blue-300">
        <div className="absolute left-0 right-0 top-1/2 z-10 mx-auto -mt-8 flex h-[68px] w-[68px] translate-y-1/2 items-center justify-center rounded-full border-[5px] border-white bg-white shadow-sm dark:border-[#111C2E] dark:bg-[#111C2E]">
          <div className="flex h-full w-full items-center justify-center rounded-full bg-blue-50 text-blue-600 dark:bg-blue-500/10 dark:text-blue-300">
            <Store size={29} strokeWidth={1.8} />
          </div>
        </div>
      </div>
      <div className="h-[42px]" />
    </div>
  );
}