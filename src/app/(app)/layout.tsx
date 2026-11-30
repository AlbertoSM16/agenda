import { LogOut } from "lucide-react";
import Nav, { BottomNav } from "@/components/Nav";
import { logout } from "@/lib/actions";
import { addDays, fmtDate, todayISO } from "@/lib/format";
import { createClient } from "@/lib/supabase/server";

export const dynamic = "force-dynamic";

export default async function AppLayout({ children }: { children: React.ReactNode }) {
  const supabase = await createClient();
  const today = todayISO();
  const [{ data: { user } }, events, tasks] = await Promise.all([
    supabase.auth.getUser(),
    supabase.from("events").select("id", { count: "exact", head: true }).gte("starts_at", today).lt("starts_at", addDays(today, 1)),
    supabase.from("tasks").select("id", { count: "exact", head: true }).neq("status", "hecha").lte("due_date", today),
  ]);
  const email = user?.email ?? "";
  const counts = { events: events.count ?? 0, tasks: tasks.count ?? 0 };
  const date = fmtDate(today, { weekday: "long", day: "numeric", month: "long" });

  return (
    <div className="mx-auto min-h-screen w-full max-w-5xl px-4 pb-28 pt-6 sm:px-8 sm:pt-10 md:pb-16">
      <header className="flex items-center justify-between gap-4 border-b border-gray-200 pb-6 sm:pb-8">
        <div className="flex min-w-0 items-center gap-2.5">
          <div className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-gray-900 text-xs font-semibold tracking-tighter text-white">
            MA
          </div>
          <span className="text-sm font-medium tracking-tight">Mi Agenda</span>
          <span className="text-gray-300">/</span>
          <span className="truncate text-xs text-gray-500">{date.charAt(0).toUpperCase() + date.slice(1)}</span>
        </div>
        <div className="flex shrink-0 items-center gap-2">
          <Nav counts={counts} />
          <form action={logout}>
            <button className="rounded-lg p-2 text-gray-400 transition-colors hover:bg-gray-100 hover:text-gray-900" title={`Cerrar sesión (${email})`} aria-label="Cerrar sesión">
              <LogOut className="h-4 w-4" />
            </button>
          </form>
        </div>
      </header>

      <main className="fade-in pt-8 sm:pt-10">{children}</main>

      <BottomNav counts={counts} />
    </div>
  );
}
