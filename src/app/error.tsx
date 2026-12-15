"use client";

import ErrorScreen from "@/components/ErrorScreen";

/** Fallos fuera de las secciones (por ejemplo, si falla el propio menú). */
export default function RootError(props: { error: Error & { digest?: string }; reset: () => void }) {
  return <main className="p-4"><ErrorScreen {...props} /></main>;
}
