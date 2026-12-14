import { LogOut } from "lucide-react";
import { createClient } from "@/lib/supabase/server";
import { changePassword, logout } from "@/lib/actions";
import { CardTitle, Field, PageHeader } from "@/components/ui";
import SubmitButton from "@/components/SubmitButton";

type SP = Promise<{ clave?: string }>;

const CLAVE: Record<string, { ok: boolean; text: string }> = {
  ok: { ok: true, text: "Contraseña cambiada. La próxima vez entra con la nueva." },
  actual: { ok: false, text: "La contraseña actual no es correcta." },
  distinta: { ok: false, text: "Las dos contraseñas nuevas no coinciden." },
  corta: { ok: false, text: "La contraseña nueva debe tener al menos 8 caracteres." },
  igual: { ok: false, text: "La contraseña nueva tiene que ser distinta de la actual." },
  debil: { ok: false, text: "La contraseña nueva es demasiado débil. Prueba con una más larga o con números y símbolos." },
  error: { ok: false, text: "No se ha podido cambiar la contraseña. Inténtalo de nuevo." },
};

export default async function CuentaPage({ searchParams }: { searchParams: SP }) {
  const sp = await searchParams;
  const supabase = await createClient();
  const { data } = await supabase.auth.getUser();
  const notice = sp.clave ? CLAVE[sp.clave] : undefined;

  return (
    <div className="mx-auto max-w-md">
      <PageHeader title="Cuenta" subtitle={data.user?.email ?? undefined} />
      {notice && <p className={`${notice.ok ? "notice-ok" : "notice-error"} mb-4`}>{notice.text}</p>}

      <section className="card">
        <CardTitle title="Cambiar contraseña" />
        {/* key: vacía los campos después de cada intento. */}
        <form key={sp.clave ?? "form"} action={changePassword} className="flex flex-col gap-3">
          {/* Para que el llavero del iPhone sepa de qué cuenta es la contraseña. */}
          <input type="email" name="username" autoComplete="username" value={data.user?.email ?? ""} readOnly hidden />
          <Field label="Contraseña actual">
            <input className="input" type="password" name="current" required autoComplete="current-password" />
          </Field>
          <Field label="Contraseña nueva">
            <input className="input" type="password" name="password" required minLength={8} autoComplete="new-password" />
          </Field>
          <Field label="Repite la contraseña nueva">
            <input className="input" type="password" name="repeat" required minLength={8} autoComplete="new-password" />
          </Field>
          <p className="text-xs text-gray-500">Mínimo 8 caracteres. Seguirás con la sesión abierta en este dispositivo.</p>
          <SubmitButton>Cambiar contraseña</SubmitButton>
        </form>
      </section>

      <form action={logout} className="mt-4">
        <SubmitButton className="btn w-full"><LogOut className="h-4 w-4" /> Cerrar sesión</SubmitButton>
      </form>
    </div>
  );
}
