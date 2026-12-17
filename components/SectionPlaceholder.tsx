export default function SectionPlaceholder({ title }: { title: string }) {
  return (
    <main className="flex min-h-screen items-center justify-center px-5 pb-28">
      <h1 className="text-xl font-semibold text-slate-900 dark:text-slate-100">
        This is {title}
      </h1>
    </main>
  );
}
