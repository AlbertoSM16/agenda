import type { MetadataRoute } from "next";

/** Permite instalar la agenda en la pantalla de inicio y abrirla a pantalla completa, como una app. */
export default function manifest(): MetadataRoute.Manifest {
  return {
    name: "Mi Agenda",
    short_name: "Agenda",
    description: "Tareas, finanzas, compras, vacaciones y entrenos",
    lang: "es",
    start_url: "/",
    scope: "/",
    display: "standalone",
    orientation: "portrait",
    background_color: "#ffffff",
    theme_color: "#ffffff",
    icons: [
      { src: "/icons/icon-192.png", sizes: "192x192", type: "image/png" },
      { src: "/icons/icon-512.png", sizes: "512x512", type: "image/png" },
      { src: "/icons/icon-maskable-512.png", sizes: "512x512", type: "image/png", purpose: "maskable" },
    ],
  };
}
