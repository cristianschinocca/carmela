# Agente local de impresión

Base independiente para probar el formato de una comanda. Todavía no es una aplicación de escritorio ni recibe datos del POS: no se imprimen pedidos automáticamente.

El módulo incluye `@node-escpos/core` y su adaptador de red como base para impresoras compatibles con ESC/POS. La conexión mediante estos paquetes aún no está implementada ni probada con un equipo real. Para USB en Windows falta evaluar el controlador del modelo antes de elegir el adaptador.

En Linux con CUPS configurado, desde la raíz del proyecto:

1. `pnpm --filter @mistro/print-agent test-print` muestra una comanda de ejemplo sin imprimir.
2. `lpstat -p -d` muestra las impresoras instaladas.
3. `pnpm --filter @mistro/print-agent test-print --printer NOMBRE_DE_COLA` envía **una comanda de prueba** a la cola indicada.

El envío aceptado por CUPS no confirma que el papel haya salido. El tamaño del papel, los acentos y el corte dependen del modelo y del controlador; hay que verificarlos con la impresora real. En Windows se necesitará otro adaptador.

Antes de integrar con el POS hay que definir el sistema operativo del local y el modelo y conexión de la impresora. La aplicación local futura deberá autenticar los pedidos y el local, evitar impresiones duplicadas y explicar los errores; no debe exponer un servicio de impresión abierto a la red o al navegador.

## Prueba en Windows

La sección Integraciones ofrece un ZIP con una utilidad de prueba. En Windows hay que instalar primero el controlador de la impresora, extraer el ZIP y ejecutar `Abrir-Mistro.bat`. La utilidad muestra las impresoras instaladas y envía una comanda de ejemplo a la cola de Windows. Es una utilidad portable, no un instalador ni un servicio de impresión.

La impresión real desde el POS, la cola persistente, la autenticación del dispositivo, la recuperación ante fallos y el soporte sin conexión aún no están implementados. La aceptación del trabajo por Windows no garantiza la impresión física. Es necesario validar el formato y el controlador con la impresora del local.

Para actualizar el ZIP después de modificar los archivos de `windows/`, desde la raíz del proyecto:

```sh
python3 apps/print-agent/package-windows.py
```

La lógica de `commandChanges.ts` compara líneas confirmadas por identificador y distingue altas, anulaciones y cambios de aclaración. `formatCommandTicket` genera el texto correspondiente. Estas funciones todavía no están conectadas al guardado del POS ni a una cola de impresión: no garantizan por sí solas la deduplicación entre reintentos ni la entrega física.

`LocalPrintQueue` prepara una cola persistente por cafetería: un identificador no admite otro contenido y un trabajo reclamado no se reenvía automáticamente tras un fallo. El estado `sent` significa que el adaptador aceptó el envío, no que se confirmó la impresión física; `uncertain` requiere revisión. La cola está integrada en el cliente TypeScript de la API de impresión; todavía no está conectada a la utilidad de Windows ni a un ejecutable distribuible.

## Emulador ESC/POS de red

Para pruebas locales únicamente, iniciar el emulador en puertos accesibles solo desde la propia PC:

```sh
docker compose -f compose.print-test.yaml --profile print-test up -d
pnpm --filter @mistro/print-agent verify-emulator
```

La vista del emulador está en `http://127.0.0.1:13010`. Para detenerlo sin afectar los demás servicios: `docker compose -f compose.print-test.yaml --profile print-test stop print-emulator`.

La verificación envía una comanda de ejemplo por TCP y comprueba su contenido. `pnpm --filter @mistro/print-agent test-network-print IP PUERTO` envía una prueba explícita a la dirección indicada; usarlo solamente con una impresora ESC/POS de red conocida. El adaptador de prueba elimina acentos para evitar depender de la tabla de caracteres y solicita el corte de papel; eso puede variar entre modelos. Una conexión TCP exitosa no confirma que haya papel ni que se haya impreso.

**Para la visita:** instalar el controlador en Windows, imprimir una prueba desde Windows y ejecutar la utilidad descargable en Integraciones. La impresión automática de mesas desde el POS aún no está conectada y no debe usarse como operativa real.

## Conexión de terminal en desarrollo

El propietario puede generar o revocar una credencial exclusiva de impresión mediante las rutas del backend. Se guarda únicamente su hash; el agente utiliza HTTPS fuera de localhost, sin cookies ni contraseñas de usuario. Reclamar un trabajo es atómico y un trabajo con resultado incierto no se vuelve a enviar automáticamente. La ruta de vinculación aún no está expuesta en Integraciones ni existe un instalador que gestione la credencial.

Si se pierde la respuesta al reclamar o confirmar un trabajo, puede quedar en estado reclamado y requiere revisión manual; todavía no existe una pantalla de resolución. Las comandas sin conexión y los traslados entre mesas aún no están conectados. No activar la impresión para trabajo real hasta completar esos flujos y probar la impresora del local.

### Túnel temporal de ngrok

El túnel de desarrollo usa autenticación de Google para la aplicación. Para que un agente sin navegador pueda comunicarse, la política de ngrok debe exceptuar exclusivamente las solicitudes `POST` a `/api/print-agent/claim` y `/api/print-agent/finish`; todas las demás rutas, incluida la vinculación, deben seguir protegidas. Estas dos rutas siguen requiriendo la credencial de impresión de la cafetería en la API. No habilitar un acceso público general ni colocar la credencial en la URL.

En la instalación local, la política está en `~/.config/mistro/ngrok-policy.yaml` y hay una copia previa en `~/.config/mistro/ngrok-policy.before-print.yaml`. Los cambios de política requieren reiniciar el contenedor de ngrok. La conexión HTTPS por el túnel se verificó con una cafetería temporal y un adaptador de impresión simulado, no con la aplicación de Windows ni con una impresora física.
