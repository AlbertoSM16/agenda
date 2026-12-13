import "server-only";
import type { createClient } from "@/lib/supabase/server";
import { isPluxee, type FinanceBalances, type Transaction } from "@/lib/types";

type Supabase = Awaited<ReturnType<typeof createClient>>;

/**
 * Saldos actuales a partir del último cuadre (`finance_balances`):
 *   cuenta    = saldo de partida + ingresos − gastos − ahorro − inversión (sin los gastos pagados con Pluxee)
 *   ahorro    = saldo de partida + lo apartado a ahorro − gastos pagados con lo ahorrado
 *   inversión = saldo de partida + lo aportado a inversión
 * El saldo de partida es el de "al empezar el día" `as_of`, así que cuentan los movimientos de ese día.
 * Ahorro e inversión no son gastos: solo pasan dinero de la cuenta a otra "hucha".
 */
export async function loadBalances(supabase: Supabase) {
  const baseRes = await supabase.from("finance_balances").select("as_of,cash,savings,investment").maybeSingle();
  const row = baseRes.data as FinanceBalances | null;
  if (baseRes.error || !row) return { base: null, res: baseRes, movRes: null, current: null };

  const base: FinanceBalances = {
    as_of: row.as_of,
    cash: Number(row.cash),
    savings: Number(row.savings),
    investment: Number(row.investment),
  };
  const movRes = await supabase.from("transactions").select("kind,amount,from_savings,payment_method").gte("date", base.as_of);
  const sums = { gasto: 0, ingreso: 0, ahorro: 0, inversion: 0, gastoAhorro: 0 };
  for (const t of (movRes.data ?? []) as Pick<Transaction, "kind" | "amount" | "from_savings" | "payment_method">[]) {
    if (t.kind === "gasto" && t.from_savings) sums.gastoAhorro += Number(t.amount);
    else if (t.kind === "gasto" && isPluxee(t.payment_method)) continue; // tarjeta comedor: no sale de la cuenta
    else sums[t.kind] += Number(t.amount);
  }

  const cash = base.cash + sums.ingreso - sums.gasto - sums.ahorro - sums.inversion;
  const savings = base.savings + sums.ahorro - sums.gastoAhorro;
  const investment = base.investment + sums.inversion;
  return {
    base,
    res: baseRes,
    movRes,
    current: { cash, savings, investment, total: cash + savings + investment },
  };
}
