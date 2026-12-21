import { ToastProvider } from "@/components/ui/toast";
import { StudentNav } from "./_components/nav";
import { loadStudent } from "./_lib/context";

export default async function StudentLayout({ children }: { children: React.ReactNode }) {
  const { unread } = await loadStudent();
  return (
    <ToastProvider>
      <StudentNav badges={unread} />
      <div className="mx-auto w-full max-w-6xl px-4 pb-24 pt-6 md:px-6 md:pb-12">{children}</div>
    </ToastProvider>
  );
}
