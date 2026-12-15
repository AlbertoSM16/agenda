import { Suspense } from "react";
import { LogOut } from "lucide-react";
import AppFeedback from "@/components/AppFeedback";
import Nav, { BottomNav } from "@/components/Nav";
import { logout } from "@/lib/actions";
import { fmtDate, todayISO } from "@/lib/format";
import { createClient } from "@/lib/supabase/server";

export const dynamic = "force-dynamic";

export default async function AppLayout({ children }: { children: React.ReactNode }) {
  const supabase = await createClient();
  const today = todayISO();
  const [{ data: { user } }, tasks] = await Promise.all([
    supabase.auth.getUser(),
    supabase.from("tasks").select("id", { count: "exact", head: true }).neq("status", "hecha").lte("due_date", today),
  ]);
  const email = user?.email ?? "";
  const counts = { tasks: tasks.count ?? 0 };
  const date = fmtDate(today, { weekday: "long", day: "numeric", month: "long" });

  return (
    <div className="mx-auto min-h-screen w-full max-w-5xl px-4 pb-[calc(env(safe-area-inset-bottom)+7rem)] pt-[calc(env(safe-area-inset-top)+1rem)] sm:px-8 sm:pt-10 md:pb-16">
      <header className="flex items-center justify-between gap-4 border-b border-gray-200 pb-3 sm:pb-8">
        <div className="flex min-w-0 items-center gap-2.5">
          <div className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-gray-900 text-xs font-semibold tracking-tighter text-white">
            MA
          </div>
          <span className="whitespace-nowrap text-sm font-medium tracking-tight">Mi Agenda</span>
          <span className="text-gray-300">/</span>
          <span className="truncate text-xs text-gray-500">{date.charAt(0).toUpperCase() + date.slice(1)}</span>
        </div>
        <div className="flex shrink-0 items-center gap-2">
          <Nav counts={counts} />
          <form action={logout}>
            <button className="rounded-lg p-2 text-gray-400 max-md:-my-2 max-md:-mr-3 max-md:p-3.5 transition-colors hover:bg-gray-100 hover:text-gray-900" title={`Cerrar sesión (${email})`} aria-label="Cerrar sesión">
              <LogOut className="h-4 w-4" />
            </button>
          </form>
        </div>
      </header>

      <main className="fade-in relative min-h-[70vh] pt-5 sm:pt-10">
        {/* Antes que la página, para quitar la pantalla de carga justo cuando llega. */}
        <Suspense><AppFeedback /></Suspense>
        {children}
      </main>

      <BottomNav counts={counts} />
    </div>
  );
}
