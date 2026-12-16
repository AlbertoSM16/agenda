# CLAUDE.md — Mi Agenda

Agenda personal de Alberto, de **un solo usuario**: tareas, finanzas (gastos, ingresos y ahorro), lista de compras, calendario de vacaciones y entrenamientos sincronizados con Garmin. **Todo el texto de la interfaz va en español** (España). El usuario se comunica en español.

## Stack
- Next.js 15 (App Router, Server Components + **Server Actions**, sin API propia salvo `src/app/api/google/*`, `src/app/api/compras/lista`, `src/app/api/finanzas/gasto` y `src/app/api/cron`), React 19, TypeScript estricto.
- Tailwind CSS 3 (tema oscuro, ver "Diseño"), iconos `lucide-react`, fuentes Inter + JetBrains Mono vía `next/font`.
- Supabase (Postgres + Auth) con `@supabase/ssr`. Sin ORM: consultas con `supabase.from(...)`.
- Despliegue en **Vercel** (proyecto `agenda1`). Ojo: el proyecto de Vercel estuvo conectado al repo `AlbertoSM16/agenda1`, mientras que el remoto local es `AlbertoSM16/agenda`. Comprueba de qué repo despliega Vercel antes de dar por hecho que un push llega a producción.

## Comandos
```bash
npm run dev            # desarrollo (requiere .env.local)
npm run build          # compila y comprueba tipos (no hay lint ni tests configurados)
npm run garmin:login   # plan B: login de Garmin en local → bloque de tokens para pegar en la web
```
Para comprobar que compila sin `.env.local`:
`NEXT_PUBLIC_SUPABASE_URL=https://example.supabase.co NEXT_PUBLIC_SUPABASE_ANON_KEY=x npx next build`

## Estructura
```
src/middleware.ts                 refresca la sesión y redirige a /login si no hay usuario
src/app/(app)/layout.tsx          menú lateral (Nav) + contadores; todas las páginas privadas cuelgan de aquí
src/app/(app)/<sección>/page.tsx  tareas, finanzas, planes, compras, vacaciones, entrenos (+ [id], ejercicios)
src/app/(app)/page.tsx            panel "Resumen"
src/lib/actions.ts                Server Actions generales (tareas, Google Calendar, finanzas, compras, vacaciones, deleteRow)
src/lib/actions-entrenos.ts       Server Actions de entrenos, plan semanal y Garmin
src/lib/actions-avisos.ts         Server Actions de avisos (suscripción del dispositivo, prueba, preferencias)
src/lib/notifications.ts          qué avisar y cuándo (lo usa la tarea programada)
src/lib/push.ts                   envío de Web Push con VAPID
src/lib/supabase/admin.ts         cliente con la clave de servicio: SOLO en /api/cron
src/lib/form.ts                   helpers str/num/back/required/withParam para leer FormData
src/lib/format.ts                 fechas, zona horaria, euros, ritmos, duraciones
src/lib/types.ts                  tipos + configuración visual (PRIORITIES, SPORTS, KINDS, VACATION_KINDS…)
src/lib/vacations.ts              cálculos de vacaciones (días laborables, cupo del año)
src/lib/plans.ts                  planes: lo apartado, lo gastado y lo reservado del ahorro (loadPlans)
src/lib/plan.ts                   plan de entreno: planFor() = rutina + cambios de esa fecha; planLines()/planSummary() leen los ejercicios
src/lib/db.ts                     dbError(): convierte errores de Supabase en un aviso visible
src/lib/google.ts                 Google Calendar (OAuth + avisos de las tareas)
src/lib/garmin/                   cliente NO oficial de Garmin Connect (sso, api, sync, map, crypto)
src/components/ui.tsx             PageHeader, Kpi, CardTitle, Tabs, Field, Empty, DbError, ACCENTS
src/components/mobile.tsx         Sheet (hoja inferior + botón +), SectionTabs (pestañas) y MonthPager (calendario mes a mes) del móvil
src/components/AppFeedback.tsx    pantalla y barra de carga, aviso sin conexión y registro de public/sw.js
src/components/PlanDayCard.tsx    un día del plan: tarjeta + ventana (<dialog>) con la sesión entera y «Cambiar este día»
src/components/ErrorScreen.tsx    pantalla de error con "Reintentar" (la usan los error.tsx)
public/offline.html               lo que se ve al abrir la app sin conexión (lo guarda public/sw.js)
supabase/migrations/000N_*.sql    esquema; se ejecutan A MANO en el SQL Editor de Supabase, en orden
scripts/garmin-login.ts           se ejecuta con Node (strip-types); excluido del tsconfig
```

## Convenciones (síguelas)
- **Mutaciones = Server Actions** con `<form action={...}>`, sin JS de cliente. Tras guardar: `revalidatePath("/", "layout")` + `redirect(back(fd, fallback))`. El campo oculto `back` indica a dónde volver.
- **`redirect()` nunca dentro de un `try`**, porque lanza una excepción. Calcula el destino dentro del try/catch y redirige después (mira `garminLogin`).
- **Edición por URL**: `?edit=<id>` (o `?editar=1`) hace que la página rellene el formulario. Los avisos se pasan como query params (`?garmin=…`, `?gcal=…`, `?serie=…`).
- **Errores de lectura**: muestra siempre `<DbError message={dbError(res1, res2…)} />`. No ignores el `error` de Supabase, porque la página saldría vacía sin explicación.
- **Borrar**: `<DeleteButton table id back>` → `deleteRow`. Para borrar una tabla nueva, añádela a `TABLES` en `actions.ts`.
- En los `"use server"` solo se pueden **exportar funciones async**. Los helpers van en ficheros normales (`form.ts`, …).
- **Formularios**: usa `flex flex-col gap-N`, **no `space-y-N`**. React mete un input oculto como primer hijo en los forms con server actions y `space-y` descuadra el espaciado.
- Las listas con botones por fila usan forms pequeños con inputs ocultos (`id`, `back`). Mira `toggleTask` en el panel.

## Fechas y zona horaria
- Los entrenos guardan **hora local sin zona** (`timestamp`, no `timestamptz`): "2026-11-18T09:00:00".
- "Hoy" se calcula con `todayISO()` / `nowLocalISO()` usando `NEXT_PUBLIC_TZ` (por defecto `Europe/Madrid`), porque Vercel corre en UTC. **Nunca uses `new Date()` directamente para decidir el día.**
- Para formatear fechas usa `fmtDate`/`fmtTime` (tratan la cadena como UTC para que no haya desfases). `monthLabel` ya devuelve la primera letra en mayúscula; no añadas la clase `capitalize` a textos con "de" (saldría "Noviembre De 2026").
- Semanas de lunes a domingo: `mondayOf()`, `weekdayOf()` (0 = lunes).

## Base de datos (Supabase)
- Cada tabla: `id uuid`, `user_id uuid default auth.uid()`, RLS con la política `"solo propietario"` y **`grant select, insert, update, delete … to authenticated`**. Los proyectos nuevos de Supabase NO dan permisos automáticos a la API: sin el GRANT, las consultas fallan con *permission denied* y la app sale vacía.
- Las migraciones nuevas van en `supabase/migrations/000N_nombre.sql` (la siguiente es la **0020**). Recuérdale al usuario que tiene que ejecutarlas en el SQL Editor; no hay CLI de Supabase conectada.
- Las secciones de Agenda (eventos) y Notas se quitaron en diciembre de 2026. Las tablas `events` y `notes` siguen en Supabase con los datos antiguos, pero la app ya no las usa.
- **Categorías fijas** (migración 0015): las listas están en `types.ts` (`CATEGORIES` por tipo; `matchCategory` ignora mayúsculas y tildes). En los formularios hay un desplegable por tipo (`category_gasto`, `category_ingreso`…) que se muestra con `:has` según el tipo marcado; las categorías antiguas que ya no están en la lista salen como «(antigua)» al editar. Para añadir una categoría, añádela a la lista (y a `KEYWORDS` en `expense-text.ts` si el Atajo debe adivinarla).
- Tablas: `tasks`, `transactions` (`kind`: gasto | ingreso | ahorro | inversion; ahorro e inversión NO son gasto; `from_savings` = gasto pagado con lo ahorrado: cuenta como gasto pero resta del ahorro, no de la cuenta; `payment_method = 'Pluxee'` = tarjeta comedor: cuenta como gasto pero no resta de la cuenta, porque ese dinero ya viene descontado de la nómina; usa `paidFromAccount()` de `types.ts` para calcular lo que sale de la cuenta), `finance_balances` (saldos de partida, ver `src/lib/balances.ts`), `recurring_transactions` (gastos fijos; los genera `ensureRecurring` en `src/lib/recurring.ts` al abrir Finanzas o el Resumen), `shopping_items` (`list`: deseos | super; el súper es una lista rápida sin precio), `google_accounts`, `shortcut_tokens` (clave del Atajo del iPhone), `garmin_accounts`, `workouts`, `exercises`, `workout_sets`, `training_plan` (rutina tipo: un día de la semana = una sesión), `training_sessions` (migración 0019: cambios de una fecha concreta; manda sobre la rutina y lo que está a null se hereda de ella), `vacations` (`kind`: vacaciones | asuntos | festivo | otro; de `start_date` a `end_date` incluidos; solo `vacaciones` gasta del cupo, contando lunes a viernes sin festivos), `vacation_allowance` (días de vacaciones por año; si no hay fila se usan 22), `budgets` (límite de gasto por categoría y periodo de nómina), `plans` (migración 0017: viajes, escapadas… con `allocated` = lo apartado del ahorro, `target` opcional, `done`; ahorro libre = ahorro de `loadBalances` − lo apartado y no gastado de los planes activos; `transactions.plan_id` = gasto pagado con lo ahorrado que va contra un plan), `push_subscriptions` (dispositivos con avisos), `notification_prefs` (qué avisos quiere; sin fila = todos), `notification_log` (avisos enviados; la clave única evita repetirlos).
- La tarea programada usa el rol `service_role`, que se salta RLS pero **también necesita GRANT** (migración 0018). Si `/api/cron` lee o escribe una tabla nueva, concédele solo ese permiso.
- Para probar una migración: Postgres en Docker con un esquema `auth` simulado (`auth.users`, `auth.uid()` leyendo `request.jwt.claim.sub`, roles `authenticated`/`anon`).
- `supabase/import_*.sql` lleva **datos personales**: está en `.gitignore`. No lo subas nunca.

## Diseño (tema claro minimalista, modelo "Krono")
- Fondo blanco, texto en tinta (`gray-900`) y grises; superficies `bg-surface` (#F4F5F7), bordes `gray-200`, `rounded-2xl`, sombra `shadow-minimal`. Sin degradados ni sombras de color. Colores extra en `tailwind.config.ts`.
- **La escala `gray` está redefinida en `tailwind.config.ts`** con más contraste (`gray-400` = #6B7280, `gray-500` = #4B5563, bordes `gray-200` = #DADDE2). Para subir o bajar el contraste de toda la app, toca ahí, no clase por clase. Los placeholders usan #9CA3AF a propósito, para que no parezcan valores.
- Clases base en `globals.css`: `.card .card-inner .input .label .btn .btn-primary .btn-sm .badge .chip .h2 .kpi-label .notice-ok .notice-error .check`. El botón principal es tinta (`btn-primary`), no de color.
- **Monocromo**: el color solo aparece donde informa: verde = ingreso, rojo = gasto, azul (sky) = ahorro, violeta = inversión, y las insignias de deporte/tipo de vacaciones/prioridad (`types.ts`). Las secciones NO tienen color propio (`ACCENTS` en `ui.tsx` solo pinta un punto en los KPI semánticos).
- Insignias claras del tipo `bg-X-50 text-X-700 border-X-200`. Cifras en `font-mono`, que es Inter con números tabulares (no hay fuente monoespaciada).
- Menú: pestañas arriba (`Nav`) desde `md`, y en móvil barra inferior (`BottomNav`) con Resumen, Tareas, Finanzas, Entrenos y "Más" (Planes, Compras, Vacaciones, Avisos, Cuenta: cambiar contraseña con `changePassword`, que comprueba la actual antes de `updateUser`). Contenido centrado en `max-w-5xl`.
- Gráficos hechos a mano (SVG/CSS): `Donut.tsx` (escala de grises) y barras con `style={{ height: % }}`. Sin librerías de gráficos.
- Nuevas páginas: `<PageHeader title subtitle>` + `<Kpi>` + `<CardTitle href>`. Prueba también a 390 px de ancho.

## Móvil (se usa sobre todo desde el iPhone, instalada en la pantalla de inicio)
- **En el ordenador no cambia nada**: todo lo de móvil va con `max-md:` / `md:hidden`. Comprueba siempre a 390 px y a 1280 px.
- `src/components/mobile.tsx` (cliente):
  - `<Sheet title trigger defaultOpen closeHref>`: en el móvil, los formularios van en una hoja que sube desde abajo; en el ordenador se ven en su sitio (`md:contents`). `trigger="fab"` = botón + flotante; un texto = botón normal. Al editar (`?edit=`), `defaultOpen` + `key={id}` + `closeHref` (la URL sin `edit`). El borrar de la edición va dentro de la hoja, después del form (no anidar forms) y con `md:hidden`.
  - `<SectionTabs id tabs initial>`: pestañas solo en el móvil. Cada bloque lleva `data-panel="pestaña"`; los que no lo llevan se ven siempre. La pestaña va en `?vista=` y se copia sola a los campos `back`. Los enlaces que deban caer en otra pestaña llevan `&vista=…`.
  - En las listas del móvil se toca la fila para editar; los botones Editar/Borrar por fila solo se ven en el ordenador.
- Formularios dentro de hoja: quita el aspecto de tarjeta en el móvil (`max-md:border-0 max-md:p-0 max-md:shadow-none`) y oculta su título (`max-md:hidden`), porque ya lo pone la hoja.
- **Legibilidad y toque**: en el móvil ningún texto baja de 12 px. Usa `text-3xs` / `text-2xs` / `text-xs` (crecen solos en el móvil, ver `--fs-*` en `globals.css`), **no** `text-[10px]`. Lo que se toca mide al menos 44 px: `.btn` ya lo hace; en enlaces y casillas pequeños añade `.tap`, que agranda la zona sin cambiar el dibujo.
- Verde, rojo y azul de texto: tono **700** (el 600 no llega al contraste AA sobre `bg-surface`).
- **No añadas `loading.tsx`**: con Next 15.5, los enlaces que solo cambian `?parámetros` (otra nómina, otro año) se quedaban colgados. La pantalla de carga la pone `AppFeedback`.
- Sin conexión, `AppFeedback` no deja enviar formularios (para no perder lo escrito). `sw.js` solo guarda `offline.html`, nunca datos; si cambias ese fichero, sube `CACHE`.
- `.input` mide 16 px en el móvil para que el iPhone no haga zoom al tocar un campo.
- App instalable: `src/app/manifest.ts`, iconos en `public/icons/` y `src/app/apple-icon.png` (regenerables con Inter SemiBold, "MA" blanco sobre tinta). `/manifest.webmanifest` está en `PUBLIC_PATHS` del middleware. `viewportFit: "cover"`: usa `env(safe-area-inset-*)` en lo que vaya pegado a los bordes.
- Pestañas: Finanzas (Resumen / Movimientos / Fijos / Saldos), Entrenos (Semana / Historial / Garmin), Vacaciones (Calendario / Periodos y cupo). Tareas, Planes, Compras (Deseos) y Vacaciones abren su formulario con el botón +.
- `?nuevo=1` abre directamente la hoja de alta (Finanzas, Tareas, Vacaciones, Entrenos): lo usan los botones rápidos del Resumen.

## Plan de entrenamiento
- Para saber qué toca un día usa siempre `planFor(fecha, rutina, sesiones)`, no `training_plan` directamente.
- `details`: un ejercicio por línea, `nombre · series · peso · descanso` separado por « · ». La tarjeta enseña nombre y series; la ventana, todo. Usa `text(fd, …)` (no `str`) para leer textos de varias líneas.
- `saveSession` guarda a null lo que coincide con la rutina, para que los pesos se cambien en un solo sitio. La semana se elige con `?semana=AAAA-MM-DD`.

## Integraciones
- **Google Calendar** (`src/lib/google.ts`): sincroniza solo de la agenda a Google. Las **tareas con fecha y hora** se copian como evento de 15 min con aviso (`upsertGoogleTask`); al marcarlas hechas se borra. Las tareas `kind='compra'` ("Hacer la compra") **no** van a Google. Variables: `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`. La conexión (conectar, sincronizar, desconectar) está en Tareas. Si falla, la tarea se guarda igualmente y se avisa con `?gcal=error_sync`.
- **Tarea programada** (`vercel.json` → `schedules`, cada 15 min, Europe/Madrid; Vercel Schedules en beta, Hobby = mínimo 15 min con 15 min de margen y 5.000 ejecuciones al mes): `GET /api/cron` con `Authorization: Bearer CRON_SECRET`. Usa el cliente de servicio (`SUPABASE_SERVICE_ROLE_KEY`, filtra por `user_id`). Solo hace los avisos (`runNotifications`). Garmin **no** se sincroniza aquí: el usuario no lo quiere; sigue con `<AutoSync />` al abrir Entrenos. Las Cron Jobs antiguas de Vercel no sirven: en Hobby solo van una vez al día.
- **Avisos (Web Push)**: `public/sw.js` los muestra; `PushToggle` (página Avisos) pide permiso y guarda la suscripción. En el iPhone solo funcionan con la app instalada en la pantalla de inicio (iOS 16.4+), y el permiso se pide dentro del toque. Tareas a su hora (o la de su aviso; sin hora, a las 9:00), presupuestos al 80 % y al 100 % una vez por nómina (9–22 h), vacaciones sin planificar los lunes de noviembre y diciembre. Variables: `NEXT_PUBLIC_VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY`, `VAPID_SUBJECT` (opcional).
- **Atajo «Apuntar gasto» (Siri)**: `POST /api/finanzas/gasto?token=…` con JSON `{ texto }` (lo dictado: "12,50 en gasolina", "ayer 8 € café") o `{ cantidad, concepto, categoria?, metodo?, fecha? }`; responde `{ ok, mensaje }`. `src/lib/expense-text.ts` saca importe, concepto y "ayer", y adivina la categoría por palabras clave. Inserta con la función `shortcut_add_expense` (`security definer`, migración 0013), que usa la **misma clave** que el Atajo de la compra (`shortcut_tokens`); si no le llega categoría, usa la del último gasto con el mismo concepto, luego la adivinada, luego "Otros". Las instrucciones están en Finanzas → Movimientos. Sin Apple Pay (el usuario no lo quiere).
- **Atajo del iPhone (Recordatorios)**: "Hacer la compra" se lleva a Recordatorios con un Atajo de iOS que lee `GET /api/compras/lista?token=…` (JSON `{ titulo, lista, productos, fecha }`). La ruta no usa sesión (está en `PUBLIC_PATHS` del middleware): llama con la clave anónima a la función `shortcut_super_list(token)` (`security definer`, migración 0011). La clave se crea o se cambia en Compras → Súper (`regenerateShortcutToken`).
- **Garmin** (API NO oficial, `src/lib/garmin/`):
  - `sso.ts` hace el login como *garminconnect* 0.3 (SSO → ticket → OAuth2 de `diauth.garmin.com`), con soporte de MFA. El acceso dura ~1 día y se renueva (`renewTokens`) con un `refresh_token` de ~30 días que **cambia en cada renovación**: guarda siempre el último. La vía antigua (OAuth1 → `/oauth/exchange/user/2.0`) daba 429 desde diciembre de 2026; solo queda como último intento para sesiones antiguas. Usa solo `fetch` + `node:crypto` y debe seguir siendo compatible con Node strip-types (sin enums ni parameter properties, imports de tipos con `import type`), porque lo usa `scripts/garmin-login.ts`.
  - La contraseña **no se guarda nunca**. Los tokens se guardan cifrados con AES-256-GCM (`GARMIN_TOKEN_KEY`, 32 bytes en base64). Si cambia la clave, hay que volver a conectar.
  - `sync.ts` importa actividades nuevas (la primera vez, 180 días) con upsert por `(user_id, garmin_activity_id)`. Las vueltas se piden de forma diferida en el detalle (`ensureLaps`). Garmin da el peso de las series en gramos.
  - La sincronización automática la lanza `<AutoSync />` al abrir Entrenos si la última fue hace más de 1 h.
  - Tras un 429/403, `garminClient` guarda una pausa (`blocked`, dentro de los tokens cifrados) y no vuelve a llamar a Garmin hasta que pase (Retry-After o 6 h; 24 h si la sesión ha caducado). Volver a conectar la borra.
  - Garmin puede bloquear el login desde Vercel (403/429). Para eso está el plan B con `npm run garmin:login`.
- **Variables de entorno**: `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_ANON_KEY`, `NEXT_PUBLIC_TZ`, `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`, `GARMIN_TOKEN_KEY`, `NEXT_PUBLIC_VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY`, `CRON_SECRET`, `SUPABASE_SERVICE_ROLE_KEY` (ver `.env.example`). Las `NEXT_PUBLIC_*` se incrustan al compilar: si cambian, **hay que redesplegar**.

## Verificar cambios
1. `npm run build` (con variables de prueba si no hay `.env.local`).
2. Lógica pura (formatos, `garmin/map.ts`, firma OAuth): script de Node con `--conditions=react-server` para poder importar módulos `server-only`.
3. Visual: compilar con `NEXT_PUBLIC_SUPABASE_URL=http://localhost:<puerto>` apuntando a un **Supabase simulado** (servidor Node que responde a `/auth/v1/user` y a `/rest/v1/<tabla>` con datos de ejemplo), meter la cookie `sb-localhost-auth-token` (`base64-` + sesión JSON) y hacer capturas con `puppeteer-core` usando `/usr/bin/google-chrome`. Todo esto va en el scratchpad, no en el repo.
4. Al matar procesos, **no uses `pkill -f`/`pgrep -f` con un patrón que aparezca en tu propio comando**, porque mata tu propia shell.

## Para el usuario
- Escribe las respuestas en español, sin tecnicismos innecesarios, y dile qué pasos tiene que hacer él (ejecutar SQL, variables de entorno en Vercel, redesplegar).
- Haz commit o push solo cuando te lo pida.

## Ideas pendientes / mejoras propuestas
- Exportar movimientos o entrenos a CSV.
