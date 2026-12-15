"use client";

import { startTransition, useEffect, useState } from "react";
import { useRouter } from "next/navigation";

/** Pantalla de error en español, con botón para reintentar. La usan los error.tsx. */
export default function ErrorScreen({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  const router = useRouter();
  const [offline, setOffline] = useState(false);
  useEffect(() => {
    console.error(error);
    setOffline(!navigator.onLine);
  }, [error]);

  return (
    <div role="alert" className="card mx-auto mt-6 flex max-w-md flex-col gap-3 text-center">
      <h1 className="text-lg font-semibold text-gray-900">{offline ? "Sin conexión" : "Algo ha fallado"}</h1>
      <p className="text-sm text-gray-500">
        {offline
          ? "No se ha podido conectar. Comprueba tu internet y vuelve a probar."
          : "Esta pantalla no se ha podido cargar. Si estabas guardando algo, comprueba si se ha guardado antes de repetirlo."}
      </p>
      <button type="button" className="btn-primary" onClick={() => startTransition(() => { router.refresh(); reset(); })}>Reintentar</button>
      {/* Con <a> y no <Link>: recarga la app entera, por si lo que falla es la página ya cargada. */}
      {/* eslint-disable-next-line @next/next/no-html-link-for-pages */}
      <a href="/" className="btn">Ir al Resumen</a>
      {error.digest && <p className="text-xs text-gray-400">Código: {error.digest}</p>}
    </div>
  );
}
