import Link from "next/link";

export default function NotFound() {
  return (
    <main className="p-4">
      <div className="card mx-auto mt-6 flex max-w-md flex-col gap-3 text-center">
        <h1 className="text-lg font-semibold text-gray-900">Esto ya no está aquí</h1>
        <p className="text-sm text-gray-500">La página no existe o lo que buscas se ha borrado.</p>
        <Link href="/" className="btn-primary">Ir al Resumen</Link>
      </div>
    </main>
  );
}
