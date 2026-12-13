import "server-only";
import type { createClient } from "@/lib/supabase/server";
import type { Plan } from "@/lib/types";

type Supabase = Awaited<ReturnType<typeof createClient>>;

export interface PlanStatus extends Plan {
  /** Gastado con lo ahorrado contra este plan. */
  spent: number;
  /** Lo que sigue apartado: lo apartado menos lo gastado (nunca negativo). */
  available: number;
  /** % de lo apartado sobre el objetivo (null si no hay objetivo). */
  progress: number | null;
}

/**
 * Planes con lo gastado de cada uno. `reserved` es lo que los planes activos tienen apartado y sin gastar:
 * eso es lo que no está libre dentro del ahorro. Los planes hechos ya no reservan nada.
 */
export async function loadPlans(supabase: Supabase) {
  const [res, spentRes] = await Promise.all([
    supabase.from("plans").select("*").order("done").order("start_date", { nullsFirst: false }).order("created_at"),
    supabase.from("transactions").select("plan_id,amount").not("plan_id", "is", null),
  ]);
  const spentBy = new Map<string, number>();
  for (const t of (spentRes.data ?? []) as { plan_id: string; amount: number }[]) {
    spentBy.set(t.plan_id, (spentBy.get(t.plan_id) ?? 0) + Number(t.amount));
  }
  const plans: PlanStatus[] = ((res.data ?? []) as Plan[]).map((p) => {
    const allocated = Number(p.allocated);
    const target = p.target === null ? null : Number(p.target);
    const spent = spentBy.get(p.id) ?? 0;
    return {
      ...p,
      allocated,
      target,
      spent,
      available: Math.max(0, allocated - spent),
      progress: target ? Math.min(100, (allocated / target) * 100) : null,
    };
  });
  const active = plans.filter((p) => !p.done);
  const reserved = active.reduce((s, p) => s + p.available, 0);
  return { res, spentRes, plans, active, done: plans.filter((p) => p.done), reserved };
}
