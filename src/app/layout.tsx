import type { Metadata, Viewport } from "next";
import { Inter } from "next/font/google";
import "./globals.css";

const inter = Inter({ subsets: ["latin"], variable: "--font-inter", display: "swap" });

export const metadata: Metadata = {
  title: "Mi Agenda",
  description: "Agenda personal: tareas, finanzas, compras, vacaciones y entrenos",
  // En el iPhone, "Añadir a pantalla de inicio" la abre a pantalla completa, sin las barras de Safari.
  appleWebApp: { capable: true, title: "Agenda", statusBarStyle: "default" },
  formatDetection: { telephone: false },
};

// viewportFit "cover" hace que env(safe-area-inset-*) funcione (muesca y barra de inicio del iPhone).
export const viewport: Viewport = { width: "device-width", initialScale: 1, themeColor: "#ffffff", viewportFit: "cover" };

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="es" className={inter.variable}>
      <body>{children}</body>
    </html>
  );
}
