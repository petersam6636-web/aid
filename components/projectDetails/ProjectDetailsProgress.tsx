import { CheckCircle2 } from "lucide-react";
import { PROJECT_STEPS } from "./ProjectDetails.types";

interface Props {
  currentStep: number;
  onStepSelect: (step: number) => void;
}

export default function ProjectDetailsProgress({
  currentStep,
  onStepSelect,
}: Props) {
  const step = PROJECT_STEPS[currentStep];

  const percentage = Math.round(
    ((currentStep + 1) / PROJECT_STEPS.length) * 100
  );

  return (
    <div className="mx-auto w-full max-w-md">
      <div className="flex items-center justify-between gap-4">
        <span className="text-[11px] font-medium text-slate-400">
          Step {currentStep + 1} of {PROJECT_STEPS.length}
        </span>
        <div className="flex items-center gap-2">
          <div className="h-[4px] w-12 overflow-hidden rounded-full bg-slate-100 dark:bg-slate-700">
            <div
              className="h-full rounded-full bg-blue-600 transition-all duration-500"
              style={{
                width: `${percentage}%`,
              }}
            />
          </div>
          <span className="text-[10px] font-semibold text-blue-600">
            {percentage}%
          </span>
        </div>
      </div>

      <ol
        aria-label="Project registration steps"
        className="mt-4 flex items-center"
      >
        {PROJECT_STEPS.map((item, index) => {
          const isCurrent = index === currentStep;
          const isComplete = index < currentStep;

          return (
            <li
              key={item.title}
              className="relative flex flex-1 justify-center"
            >
              {index > 0 && (
                <span
                  aria-hidden="true"
                  className={`absolute left-[-50%] top-4 h-0.5 w-full ${
                    index <= currentStep
                      ? "bg-blue-600"
                      : "bg-slate-200 dark:bg-slate-700"
                  }`}
                />
              )}
              <div className="group relative z-10">
                <button
                  type="button"
                  onClick={() => onStepSelect(index)}
                  disabled={index >= currentStep}
                  aria-current={isCurrent ? "step" : undefined}
                  aria-label={`${item.title}${isComplete ? ", completed" : isCurrent ? ", current step" : ""}`}
                  className={`flex h-8 w-8 items-center justify-center rounded-full border-2 text-[10px] font-bold transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 focus-visible:ring-offset-2 dark:focus-visible:ring-offset-[#111C2E] ${
                    isCurrent
                      ? "border-blue-600 bg-blue-600 text-white"
                      : isComplete
                        ? "border-blue-600 bg-white text-blue-600 dark:bg-[#111C2E] dark:text-blue-300"
                        : "border-slate-200 bg-white text-slate-400 dark:border-slate-700 dark:bg-[#111C2E]"
                  }`}
                >
                  {isComplete ? <CheckCircle2 size={16} /> : index + 1}
                </button>
                <span
                  role="tooltip"
                  className="pointer-events-none absolute bottom-full left-1/2 z-20 mb-2 -translate-x-1/2 whitespace-nowrap rounded-lg bg-slate-900 px-2.5 py-1.5 text-[10px] font-semibold text-white opacity-0 shadow-lg transition-opacity group-hover:opacity-100 group-focus-within:opacity-100 dark:bg-slate-700"
                >
                  {item.title}
                </span>
              </div>
            </li>
          );
        })}
      </ol>

      <div className="mt-4 text-center">
        <h2 className="text-xl font-bold tracking-tight text-slate-900 dark:text-white">
          {step.title}
        </h2>
        <p className="mt-2 text-xs leading-5 text-slate-500 dark:text-slate-400">
          {step.description}
        </p>
      </div>
    </div>
  );
}