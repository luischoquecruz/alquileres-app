# Cobro de Alquileres y Servicios

App React (Vite) para liquidar y cobrar alquileres y servicios básicos entre inquilinos. Backend en Google Apps Script sobre una Google Sheet (`Code.gs`), o modo "solo local" en el navegador si no hay URL configurada.

## Comandos

```bash
npm run dev      # servidor de desarrollo (puerto 3001)
npm test         # tests: cálculos, backend Code.gs simulado y recorrido completo de la UI
npm run lint
npm run build
```

Para desarrollar sin tocar la hoja de producción: `VITE_GAS_URL= npm run dev` (modo local).

## Estructura

| Carpeta | Contenido |
|---|---|
| `src/lib/calculos.js` | Reparto de servicios y estado de cuenta (única fuente de verdad, con tests) |
| `src/api/` | Cliente del backend (`client.js`) y backend local en `localStorage` (`local.js`) |
| `src/hooks/useDatos.js` | Estado central: carga inicial, sesión y acciones de escritura |
| `src/views/` | Vista pública, inquilino y panel admin (`views/admin/`) |
| `src/print/` | Recibos, informes imprimibles y PDF (jsPDF se carga bajo demanda) |
| `Code.gs` | Backend de Apps Script |

## Desplegar el backend (`Code.gs`)

El frontend y el backend deben actualizarse **juntos**: el frontend nuevo usa acciones (`bootstrap`, `login`, `createPago`…) que el `Code.gs` anterior no tiene.

1. Abra la hoja → Extensiones → Apps Script, reemplace el código por `Code.gs` y guarde.
2. Implementar → Gestionar implementaciones → editar la implementación existente → **Nueva versión** → Implementar. (Así la URL `/exec` no cambia.)
   - Ejecutar como: *Yo*. Quién tiene acceso: *Cualquier usuario*.
   - Al guardar, Apps Script pedirá **autorizar el envío de correos** (`MailApp`, usado por la recuperación de contraseña). Acepte con la cuenta dueña de la hoja.
3. Despliegue el frontend (Vercel: subir a `master`).
4. Inicie sesión como admin. Con `admin123` o con una contraseña temporal, la app exige cambiarla antes de permitir cualquier otra acción (el servidor también lo exige).

Migraciones automáticas (sin pérdida de datos):
- Contraseñas en texto plano → hash SHA-256 con sal en el primer login correcto de cada usuario.
- Hojas `Tarifas` / `Liquidaciones` (JSON en A1) → una fila por período en la primera escritura.
- Hoja `Pagos` → se agrega la columna `Detalle` (montos de todos los servicios, incluidos los personalizados).
- Hoja `Usuarios` → columna `debeCambiar`; hoja `Personas` → columna `pin` (hash). Se agregan solas al final.
- Hashes de contraseña con otra cantidad de iteraciones → se recalculan en el próximo login.

Recomendado antes de desplegar: Archivo → Hacer una copia de la hoja.

## Pagos parciales

Un período puede pagarse en varias partes. "Monto a pagar" propone el saldo pendiente y no acepta más que eso; cada pago se reparte entre los servicios en proporción a lo que falta de cada uno. Si una liquidación se corrige después de cobrar, la diferencia aparece como saldo pendiente (se puede cobrar) o como saldo a favor.

## Cobro rápido

*Cobro rápido* lista a los inquilinos del período elegido con su monto. Marcar la casilla registra un pago por el saldo pendiente (con el método y la fecha elegidos arriba); desmarcarla anula los pagos de ese período, previa confirmación. Para pagos parciales u otros montos se usa *Registrar Pago*.

## Pagos anulados y registro de cambios

Los pagos ya no se borran: *Anular* (en Historial o desmarcando en Cobro rápido) los marca como "Anulado" con quién, cuándo y el motivo, y *Restaurar* los recupera. Los anulados no cuentan en deudas ni reportes y solo se ven con el filtro "Anulado". La hoja `Registro` (sección *Registro de cambios*) guarda cada cambio hecho por un administrador, sin contraseñas ni PINs.

## Otras funciones

- **Exportar CSV** desde Historial y Resumen Financiero (se abre en Excel).
- **Recordatorio por WhatsApp** en Cobro rápido para cada inquilino con saldo pendiente y teléfono registrado.
- **Instalable en el celular** (PWA): desde el navegador, "Agregar a pantalla de inicio" / "Instalar app".
- **Sesiones**: al cambiar o recuperar una contraseña se cierran las demás sesiones de ese usuario.
- **Vista pública más rápida**: el servidor guarda la información pública en caché 5 minutos (un cambio hecho a mano en la hoja puede tardar ese tiempo en verse; los cambios desde la app se ven al instante).

## Integración continua

`.github/workflows/ci.yml` ejecuta lint, pruebas y compilación en cada push y pull request a `master`. El resultado aparece junto a cada commit en GitHub.

## Liquidaciones por período

Cada liquidación guarda sus propias habitaciones y personas por inquilino. Al elegir un período, el editor muestra esos valores (no los actuales de *Personas*) y permite corregirlos solo para ese mes, agregar o quitar inquilinos del período, o reemplazarlos con "Usar datos actuales".

## Recuperar una contraseña olvidada

- **Usuario con email:** en el login, "¿Olvidó su contraseña?" → recibe un código de 6 dígitos por correo (vale 15 min, 5 intentos, máximo 3 pedidos por hora). Recuperar la contraseña también quita el bloqueo por intentos fallidos.
- **Usuario sin email:** el administrador le asigna una contraseña temporal en *Usuarios*; al entrar se le obliga a cambiarla.
- **Administrador sin email que perdió el acceso:** abra la hoja `Usuarios`, escriba una contraseña temporal (texto plano) en la celda `password` de su fila e inicie sesión con ella; el servidor la convierte en hash y le obliga a cambiarla. Recomendado: ponga un email real en el campo usuario del administrador para usar el código.

## Consulta de deuda con PIN

Por defecto la consulta pública sigue igual. Para proteger las deudas: en *Personas* asigne un PIN a cada inquilino (se muestra una sola vez y se puede enviar por WhatsApp) y luego active *Configuración → Exigir PIN para consultar la deuda*. Con eso los visitantes ya no reciben los pagos de nadie: cada inquilino elige su nombre y escribe su PIN. 5 PIN incorrectos bloquean la consulta de esa persona 15 min.

## Seguridad

- El acceso admin requiere login validado en el servidor; el token de sesión dura 6 h.
- Toda escritura exige token de administrador sin cambio de contraseña pendiente; 5 intentos fallidos bloquean ese usuario 15 min.
- Contraseñas: SHA-256 con sal y 200 iteraciones, comparación en tiempo constante.
- El id de cada pago lo genera el servidor; un mismo pago enviado dos veces en 2 min se rechaza.
- Textos que empiezan con `= + - @` se guardan como texto (no como fórmula).
- Visitantes anónimos solo reciben nombre/inmueble/factores de las personas y, si la consulta con PIN está apagada, el total de cada pago. Teléfonos, emails, notas, PINs y usuarios no salen del servidor.
