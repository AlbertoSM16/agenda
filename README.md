# 📒 Mi Agenda

Agenda personal web para volcar todo en un solo sitio:

- **Resumen**: tareas de hoy y de la semana, balance del mes, entrenos, lista de compras y próximas vacaciones.
- **Tareas**: prioridad, fecha límite, estado, filtros (pendientes / hechas / todas).
- **Finanzas**: gastos e ingresos diarios, balance mensual, gasto medio diario y desglose por categoría.
- **Vacaciones**: calendario del año donde marcas vacaciones, festivos y asuntos propios. Cuenta los días laborables gastados y los que te quedan del cupo anual.
- **Presupuestos**: en Finanzas → Resumen, un límite por categoría y nómina con una barra de cuánto llevas.
- **Avisos**: notificaciones en el móvil de tareas, presupuestos y vacaciones sin usar.
- **Compras**: lista de cosas que quieres comprar con precio estimado y prioridad. Al marcar algo como comprado puede registrarse solo como gasto.

Stack: Next.js 15 (App Router, Server Actions) + Tailwind CSS, con Supabase (Postgres + Auth). Se despliega en Vercel.

## 1. Configurar Supabase

1. Crea un proyecto en [supabase.com](https://supabase.com).
2. Ve a **SQL Editor** y ejecuta, en orden, cada fichero de `supabase/migrations/` (`0001_init.sql` … `0005_entrenos.sql`). El `0004` es imprescindible: sin él Supabase responde *permission denied* y la app sale vacía.
3. En **Authentication → Sign In / Providers → Email**, desactiva **Allow new users to sign up** para que nadie más pueda registrarse.
4. En **Authentication → Users → Add user → Create new user**, crea tu usuario con tu email y contraseña (marca *Auto Confirm User*).
5. En **Project Settings → API** copia la **Project URL** y la clave **anon / publishable**.

Todas las tablas tienen Row Level Security: cada usuario solo puede ver y modificar sus propios datos.

## 2. Ejecutarlo en local

```bash
cp .env.example .env.local   # y rellena las variables
npm install
npm run dev                  # http://localhost:3000
```

## 3. Desplegar en Vercel

1. Sube el repositorio a GitHub.
2. En [vercel.com](https://vercel.com) → **Add New → Project** e importa el repositorio (Vercel detecta Next.js solo).
3. En **Environment Variables** añade:
   - `NEXT_PUBLIC_SUPABASE_URL`
   - `NEXT_PUBLIC_SUPABASE_ANON_KEY`
   - `NEXT_PUBLIC_TZ` = `Europe/Madrid` (u otra zona; se usa para saber qué día es "hoy")
4. **Deploy**. Cada `git push` volverá a desplegar automáticamente.

## 4. Conectar Google Calendar (avisos en el móvil)

Las tareas con fecha y hora pueden copiarse automáticamente en tu Google Calendar como un evento de 15 minutos, con el aviso que elijas en el campo **Aviso**. Así Google te avisará en el móvil. Al marcar la tarea como hecha o borrarla, se quita de Google.

1. Ejecuta `supabase/migrations/0002_google_calendar.sql` en el SQL Editor de Supabase.
2. En [console.cloud.google.com](https://console.cloud.google.com) crea un proyecto (o usa uno que ya tengas).
3. **APIs y servicios → Biblioteca**: busca **Google Calendar API** y pulsa *Habilitar*.
4. **APIs y servicios → Pantalla de consentimiento de OAuth** (Google Auth Platform):
   - Tipo de usuario **Externo**; rellena el nombre de la app y tu email.
   - En *Acceso a datos / Permisos* añade `.../auth/calendar.events` y `.../auth/calendar.readonly`.
   - En *Público*, pulsa **Publicar app** para ponerla *En producción*. **Importante:** si la dejas en modo *Prueba*, Google caduca la conexión cada 7 días. Al conectar te saldrá el aviso "Google no ha verificado esta app": pulsa *Configuración avanzada → Ir a (tu app)*. Es normal en una app de uso personal.
5. **Credenciales → Crear credenciales → ID de cliente de OAuth** → tipo *Aplicación web*. En **URIs de redireccionamiento autorizados** añade:
   - `http://localhost:3000/api/google/callback`
   - `https://TU-APP.vercel.app/api/google/callback` (y tu dominio propio si tienes uno)
6. Copia el *ID de cliente* y el *Secreto* a `GOOGLE_CLIENT_ID` y `GOOGLE_CLIENT_SECRET`, en `.env.local` y en las variables de entorno de Vercel. Después vuelve a desplegar.
7. En la app, ve a **Tareas → Conectar Google Calendar** y acepta los permisos. Con **Sincronizar tareas** subes a Google las tareas pendientes con fecha y hora que ya tenías.

Notas:
- La sincronización va de la agenda a Google. Los cambios que hagas directamente en Google no vuelven a la agenda. Si borras un aviso en Google y luego editas la tarea en la agenda, se vuelve a crear.
- El aviso "Predeterminado de Google" usa los avisos por defecto de tu calendario. Puedes elegir "Sin aviso" o desde "a la hora del evento" hasta "1 semana antes".

### Avisos en el móvil

Una tarea programada de Vercel pasa cada 15 minutos y manda los avisos que toquen. Garmin no se sincroniza ahí: sigue actualizándose al abrir Entrenos.

1. Ejecuta `supabase/migrations/0014_presupuestos_avisos.sql` en el SQL Editor de Supabase.
2. En Vercel → Settings → Environment Variables añade:
   - `NEXT_PUBLIC_VAPID_PUBLIC_KEY` y `VAPID_PRIVATE_KEY`, generadas con `npx web-push generate-vapid-keys`.
   - `CRON_SECRET`, una cadena aleatoria (`openssl rand -hex 32`).
   - `SUPABASE_SERVICE_ROLE_KEY`, en Supabase → Project Settings → API Keys → clave secreta. Es una clave muy delicada: solo va en Vercel, nunca en el código.
3. Vuelve a desplegar.
4. En el iPhone, abre la app **desde el icono de la pantalla de inicio**, ve a **Más → Avisos** y pulsa **Activar avisos en este dispositivo**. En Safari normal el iPhone no deja recibir avisos.

### Apuntar gastos con Siri

Con un Atajo del iPhone puedes decir «Oye Siri, apuntar gasto» y dictar el gasto («12,50 en gasolina», «Mercadona 34 euros», «ayer 8 € café»). La agenda saca el importe y el concepto, y pone sola la categoría.

1. Ejecuta `supabase/migrations/0013_atajo_gastos.sql` en el SQL Editor de Supabase.
2. En la app, ve a **Finanzas → Movimientos → Apuntar gastos con Siri**. Copia la dirección privada, o créala si no la tienes. Es la misma que la del Atajo de la compra.
3. Sigue los pasos de «Cómo crear el Atajo» que aparecen allí.

### Recordatorios del iPhone

Cada tarea pendiente tiene un botón 🔔 **Recordatorio**. Desde el iPhone (o el iPad o el Mac) abre la app **Atajos** y crea el recordatorio con el título, las notas, la prioridad y un aviso a las 9:00 del día de la tarea. Es en un solo sentido: si luego cambias o completas la tarea en la agenda, el recordatorio no cambia.

Hay que crear el atajo una sola vez, en la app **Atajos → +**, con el nombre exacto **Agenda a Recordatorios**:
1. **Obtener diccionario de** → *Entrada del atajo*.
2. **Obtener valor del diccionario**: clave `titulo`. Repite con `notas`, `fecha` y `prioridad` (cuatro acciones).
3. **Obtener fechas de** → el valor de `fecha`.
4. **Añadir recordatorio nuevo**: título = `titulo`. Pulsa *Más* y pon aviso = *Fechas*, notas = `notas` y la lista que quieras.
5. (Opcional) **Mostrar notificación** "Recordatorio creado".

La primera vez, iOS te pedirá permiso para abrir Atajos desde Safari y para acceder a Recordatorios.

## 5. Entrenamientos y Garmin

La sección **🏃 Entrenos** guarda tus sesiones de bici, carrera, gimnasio y natación:
- Resumen de la semana y del mes por deporte, horas por semana (últimas 8 semanas) e historial filtrable.
- Detalle de cada entreno con las métricas de su deporte: ritmo/km en carrera, km/h y potencia en bici, ritmo/100 m y SWOLF en natación, vueltas, FC, efecto de entrenamiento, VO₂máx…
- Gimnasio: series con ejercicio, repeticiones y peso, y la página **Ejercicios y progreso** con el 1RM estimado por sesión.
- RPE y notas en cualquier entreno, y entrenos manuales.

### Conectar Garmin (API no oficial)

> ⚠️ Garmin no ofrece su API a particulares, así que se usa la **API no oficial** de Garmin Connect (la misma que usan proyectos como *garth*). Puede dejar de funcionar si Garmin cambia algo y no está permitida por sus términos de uso. Tu contraseña **no se guarda**: solo se usa una vez para obtener un acceso (token), que se guarda **cifrado** en Supabase.

1. Ejecuta `supabase/migrations/0005_entrenos.sql` en el SQL Editor de Supabase.
2. Genera una clave de cifrado con `openssl rand -base64 32` y guárdala como `GARMIN_TOKEN_KEY` en Vercel (*Settings → Environment Variables*) y en `.env.local`. Vuelve a desplegar. **No cambies la clave después**: si lo haces, tendrás que volver a conectar Garmin.
3. En **Entrenos → Conectar con Garmin Connect** introduce tu email y contraseña de Garmin. Si tienes la verificación en dos pasos activada, te pedirá el código.
4. La primera sincronización importa los últimos 6 meses. Después la agenda sincroniza sola cada vez que abres Entrenos (si ha pasado más de 1 h), y también puedes pulsar **Sincronizar ahora**.

**Plan B: si Garmin bloquea el login desde Vercel** (error 403/429). Garmin a veces rechaza los inicios de sesión que llegan desde servidores. En ese caso, en tu ordenador:

```bash
npm run garmin:login      # requiere Node 22.18 o superior
```

Inicia sesión allí (con el código MFA si te lo pide), copia el bloque de texto que aparece y pégalo en **Entrenos → Plan B: pegar tokens**. Puedes hacerlo aunque Garmin siga apareciendo como conectado (**Volver a conectar**): no se pierde ningún entreno.

**Cuánto dura la conexión:** la agenda renueva el acceso sola al sincronizar. Si pasas más de unos 30 días sin abrir Entrenos, Garmin puede pedirte que vuelvas a conectar. Si Garmin frena las peticiones (429), la agenda deja de insistir unas horas y te dice cuándo volverá a probar.

## Estructura

```
supabase/migrations/               esquema de la base de datos y políticas RLS
src/middleware.ts                   sesión y redirección a /login
src/lib/actions.ts                  Server Actions (crear, editar, borrar…)
src/lib/supabase/server.ts          cliente Supabase en el servidor
src/lib/google.ts                   API de Google Calendar (OAuth y avisos de las tareas)
src/app/api/google/…                conexión OAuth con Google
src/lib/garmin/                     cliente de Garmin (login, cifrado de tokens, sincronización)
scripts/garmin-login.ts             plan B: login de Garmin desde tu ordenador
src/app/(app)/…                     páginas: resumen, tareas, finanzas, compras, vacaciones, entrenos
src/components/                     componentes compartidos
```
