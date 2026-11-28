# Plan: backup automático en Supabase

Estado: **propuesto**. Fecha: 2026-11-28.

## Por qué

Hoy los datos viven solo en IndexedDB del celular. Si se borran los datos del navegador, se pierde el teléfono o se cambia de celular, se pierde todo. La app la usa una sola persona y en un solo dispositivo, así que no hace falta sincronizar: hace falta **una copia en la nube, automática, con historial, que se pueda restaurar**.

Esto cambia dos decisiones de `PLAN.md`: la app deja de ser "sin backend, sin login" (el backup es opcional y la app sigue funcionando sin sesión), y la decisión 8 ("no hay botón de exportar") se reemplaza por este backup.

## Cómo funciona

```
Celular (Dexie, fuente de verdad) ── snapshot JSON ──▶ Supabase: tabla backups (1 fila por día)
          ▲                                                     │
          └──────────────── restaurar (manual) ─────────────────┘
```

- El celular sigue siendo la fuente de verdad. `db.ts`, los repositorios, los hooks y las pantallas actuales no cambian.
- Cada snapshot es el estado completo de `movements` y `accounts`. `settings` **no se sube**: la key de Groq no sale del celular.
- Hay una fila por día. La de hoy se sobreescribe con cada cambio, y las de días anteriores quedan intactas. Ninguna se borra: el historial no tiene límite de tiempo.
- Siempre hay dos copias: la del celular y la de la nube.

## Decisiones propuestas

| Decisión                  | Propuesta                                                                                                | Por qué                                                                                                             |
| ------------------------- | -------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------- |
| Proveedor                 | Supabase (Postgres + Auth + API REST)                                                                    | Postgres administrado, RLS en la base, sin backend propio.                                                          |
| Región                    | `sa-east-1` (São Paulo)                                                                                  | Es la más cercana a Colombia.                                                                                       |
| Formato                   | Una fila `jsonb` por usuario y día                                                                       | Restaurar es leer una fila. No hay tablas espejo que mantener.                                                      |
| Login                     | Email con código de 6 dígitos (OTP), `shouldCreateUser: false`                                           | Sin contraseña. La cuenta se crea a mano en el panel y el registro queda desactivado: nadie más puede abrir cuenta. |
| Cuándo se sube            | 5 s después del último cambio, al abrir la app y al volver la conexión                                   | Agrupa cambios seguidos. Si no hay internet, queda pendiente y se reintenta.                                        |
| Cómo se detecta un cambio | Hooks de Dexie (`creating`, `updating`, `deleting`) en `movements` y `accounts`                          | No hay que tocar los repositorios.                                                                                  |
| Sin conexión              | Sin cola ni marca de pendiente: al abrir la app y en cada evento `online` se sube siempre                | El snapshot es el estado completo, así que basta con mandar el último. Un `upsert` por apertura es barato.          |
| Guardia anti-borrado      | **Nunca subir un snapshot sin movimientos**                                                              | Si se borran los datos del navegador y la app arranca vacía, no debe pisar el backup de hoy con una base vacía.     |
| Restaurar                 | Elegir fecha → confirmar → validar con zod → reemplazar `movements` y `accounts` en una sola transacción | Si el JSON no es válido no se toca nada. Si falla a mitad, Dexie revierte.                                          |
| Retención                 | Ninguna: se guardan todos los días, para siempre                                                         | Decisión tuya. El espacio usado crece con el tiempo (ver Riesgos).                                                  |
| Sesión                    | Abierta hasta que cierres sesión. El token de acceso dura 1 h y `supabase-js` lo renueva solo            | Sin límite de tiempo por defecto. Instalar la app en la pantalla de inicio evita que iOS borre los datos del sitio. |
| Dónde va la UI            | Sección "Backup" al final de `AccountsPage`                                                              | No hace falta otra pestaña.                                                                                         |
| Claves en el cliente      | URL del proyecto y la anon/publishable key en variables `VITE_*`                                         | Son públicas a propósito: la protección está en RLS + la sesión. La `service_role` key nunca va al cliente.         |

## Esquema (`supabase/migrations/0001_backups.sql`)

```sql
create table backups (
  user_id     uuid not null default auth.uid() references auth.users on delete cascade,
  backup_date date not null,
  data        jsonb not null,
  updated_at  timestamptz not null default now(),
  primary key (user_id, backup_date)
);

alter table backups enable row level security;

create policy own_backups on backups for all
  using (user_id = (select auth.uid()))
  with check (user_id = (select auth.uid()));
```

Forma de `data`:

```json
{ "version": 2, "exportedAt": "2026-11-28T15:04:05.000Z", "movements": [...], "accounts": [...] }
```

`version` es `db.verno`. Restaurar un snapshot de una versión más nueva que la de la app se rechaza.

`backup_date` es la fecha local del celular (`YYYY-MM-DD`), igual que `Movement.date`.

## Seguridad

| Capa                                             | Qué protege                                                     |
| ------------------------------------------------ | --------------------------------------------------------------- |
| HTTPS                                            | Los datos en tránsito                                           |
| Sesión (JWT)                                     | Solo tú lees y escribes                                         |
| RLS                                              | Con la anon key sola no se ve ninguna fila                      |
| Registro desactivado + `shouldCreateUser: false` | Nadie más puede crear cuenta                                    |
| Cifrado en reposo de Supabase                    | El disco del servidor                                           |
| Sin `settings` en el snapshot                    | La key de Groq queda solo en el celular                         |
| CSP `connect-src`                                | La app solo habla con su origen, Groq y tu proyecto de Supabase |

## Riesgos

- **Pausa del plan gratis.** Supabase pausa los proyectos gratis tras ~7 días sin actividad. Como la app sube al abrirse, usarla cada semana debería mantenerlo activo. Si se pausa, los datos no se pierden y se reactiva desde el panel. Confirmar el límite actual.
- **Restaurar pisa el backup de hoy.** Después de restaurar, el siguiente cambio sube el estado restaurado a la fila de hoy. Los días anteriores no se tocan. Por eso la confirmación avisa antes de reemplazar datos locales que no estén vacíos.
- **La sesión vive en `localStorage`**, igual que la key de Groq vive en IndexedDB. Si alguien tiene el celular desbloqueado, tiene acceso a los dos.
- **Espacio sin límite de historial.** Cada copia diaria contiene todos los movimientos, así que el total crece cada vez más rápido. Estimado sin compresión, con 10 movimientos al día: ~200 MB el primer año, ~800 MB a los 2 años, ~1,8 GB a los 3. Postgres comprime el `jsonb`, así que el número real debería ser menor. Si pasa del límite del plan gratis (~500 MB, por confirmar), las opciones son el plan Pro o adelgazar las copias viejas (por ejemplo, conservar una por mes de lo que tenga más de un año).
- **iOS borra los datos de sitios no usados.** Safari borra IndexedDB y `localStorage` de un sitio tras 7 días sin abrirlo, salvo que la app esté instalada en la pantalla de inicio. Afecta los datos de Dexie y la sesión. El backup protege los datos, pero hay que volver a iniciar sesión.
- **Tamaño del request.** Un snapshot de ~1 MB al año va por la API REST. Confirmar el límite de tamaño del body de PostgREST en Supabase.

## Tareas

Cada tarea deja la app funcionando y con los tests pasando.

### 0. Proyecto de Supabase (lo haces tú en el panel)

- [ ] Crear el proyecto en `sa-east-1`.
- [ ] Ejecutar `supabase/migrations/0001_backups.sql` en el SQL editor.
- [ ] Authentication → Users → crear tu usuario con tu email.
- [ ] Authentication → desactivar "Allow new users to sign up".
- [ ] Plantilla del email "Magic Link": usar `{{ .Token }}` para que llegue el código de 6 dígitos en vez de un link.
- [ ] Copiar la URL y la anon/publishable key a `.env.local` (ya está ignorado por `*.local`) y a las variables de entorno de Vercel.

### 1. Servicio de backup

- [x] `@supabase/supabase-js@2.119.2` (versión exacta, como el resto de `package.json`).
- [x] `src/services/supabase.ts`: cliente `supabase` (es `null` si faltan `VITE_SUPABASE_URL` o `VITE_SUPABASE_PUBLISHABLE_KEY`; la app sigue igual) y `createSupabaseBackupStore(client)` sobre la tabla `backups`. Variables documentadas en `.env.example`.
- [x] `src/services/backup.ts` con `createBackupService(store, db, delayMs)`. Recibe un `BackupStore` (`put`, `list`, `get`) para poder probarlo sin red:
  - `upload()` → snapshot `{ version, exportedAt, movements, accounts }` leído en una sola transacción, `put` con la fecha de hoy. No sube si no hay movimientos.
  - `list()` → fechas disponibles, de la más nueva a la más vieja.
  - `restore(date)` → descarga, valida con zod **antes** de tocar nada y reemplaza `movements` y `accounts` en una transacción `rw`. `settings` no se toca.
  - `schedule()` → `upload()` 5 s después del último llamado (debounce). Si falla, no rompe nada: se reintenta al abrir la app o con `online` (tarea 2).
- [x] Esquema zod del snapshot en `src/domain/backup.ts` (`parseSnapshot`): exige las 5 cuentas exactamente una vez, categoría válida para el tipo, destino solo en transferencias, y rechaza versiones más nuevas que la app.
- [x] `src/services/backup.test.ts` con fake-indexeddb y un store en memoria: con la base vacía no sube; subir y restaurar deja exactamente los mismos datos y conserva la key de Groq; un backup inválido, de versión más nueva o inexistente no cambia nada; varios `schedule()` seguidos son una sola subida; una subida fallida no lanza error.
- [x] `supabase/migrations/0001_backups.sql` con el esquema de arriba.

### 2. Disparo automático

- [x] `src/services/autoBackup.ts` → `startAutoBackup(auth, backup)`: hooks de Dexie (`creating`, `updating`, `deleting`) en `movements` y `accounts` que llaman a `schedule()`; `upload()` con `INITIAL_SESSION` (app abierta con sesión guardada), `SIGNED_IN` y el evento `online`. Todo solo con sesión; con `SIGNED_OUT` se detiene.
- [x] `main.tsx` lo arranca si hay configuración de Supabase. `backupService` se crea una vez en `src/services/supabase.ts`.
- [x] `src/services/autoBackup.test.ts`: sin sesión no hace nada; sube al abrir con sesión y al iniciar sesión; programa backup tras crear movimientos y cambiar saldos; sube al volver la conexión; se detiene con `SIGNED_OUT` y con `stop()`; una subida fallida no rompe nada.

### 3. Pantalla

- [x] `src/features/accounts/BackupSection.tsx` al final de `AccountsPage` (es de `features/` porque usa servicios, como las páginas). No se muestra si Supabase no está configurado.
  - Sin sesión: email → "Enviar código" (`signInWithOtp` con `shouldCreateUser: false`) → código → "Entrar" (`verifyOtp`). "Usar otro email" vuelve al paso anterior.
  - Con sesión: "Último backup: <fecha>", "Subir ahora", selector con todas las fechas + "Restaurar", el email de la sesión y "Cerrar sesión".
  - Simplificado: no muestra la hora del último backup ni el estado de las subidas automáticas (pendiente/error). Lo que ves es lo que hay en la nube.
- [x] `src/hooks/useSession.ts`: sesión de Supabase para la pantalla.
- [x] Confirmación de restaurar con `ModalLayout` y `Button`: "Esto reemplaza los movimientos y saldos del teléfono por los del <fecha>. No se puede deshacer."
- [x] Mensajes de error en español: sin conexión, código inválido o vencido, email sin acceso, demasiados intentos, y un genérico (incluye proyecto pausado).
- [x] Códigos de error verificados contra la documentación y el código de Supabase (2026-11-28), en `src/services/backupErrors.ts` con tests. Un email sin usuario devuelve `otp_disabled` (probado contra el proyecto real). Un código incorrecto y uno vencido devuelven el mismo `otp_expired`. Sin conexión es `status` 0. El proyecto en pausa responde 540 (la forma exacta del error no está confirmada).
- [x] "Cerrar sesión" usa `signOut({ scope: 'local' })`: cierra la sesión en el teléfono aunque no haya conexión.
- [ ] Probar el login real con tu email.

### 4. Configuración

- [x] `vercel.json`: `connect-src 'self' https://api.groq.com https://cdueyiqkwfuvdutuynxg.supabase.co` (solo tu proyecto, no `*.supabase.co`).
- [x] README: sección "Backup en la nube" (qué se sube y qué no, cuándo, restaurar, configurar Supabase, celular nuevo), seguridad, deploy con las variables en Vercel y checklist.
- [x] `npm run lint`, `npm test` (74), `npm run build`.

### 5. Verificación

- [ ] En el navegador local: crear movimientos, ver la fila de hoy en el panel de Supabase con los datos correctos.
- [ ] Modo avión: crear un movimiento, quitar el modo avión y confirmar que sube solo.
- [ ] Perfil de navegador nuevo (o borrar datos del sitio): iniciar sesión, restaurar y comparar saldos y movimientos.
- [ ] Con otro usuario de prueba (temporalmente), confirmar que no ve tus filas (RLS).
- [ ] Tu celular real.

**Se pueden hacer en paralelo:** la tarea 0 (panel de Supabase) y la tarea 1 (código y tests con cliente falso). Las tareas 2 a 5 dependen de las dos.
