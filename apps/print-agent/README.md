# Agente local de impresión

Base independiente para probar el formato de una comanda. Todavía no es una aplicación de escritorio ni recibe datos del POS: no se imprimen pedidos automáticamente.

El módulo incluye `@node-escpos/core` y su adaptador de red como base para impresoras compatibles con ESC/POS. La conexión mediante estos paquetes aún no está implementada ni probada con un equipo real. Para USB en Windows falta evaluar el controlador del modelo antes de elegir el adaptador.

En Linux con CUPS configurado, desde la raíz del proyecto:

1. `pnpm --filter @mistro/print-agent test-print` muestra una comanda de ejemplo sin imprimir.
2. `lpstat -p -d` muestra las impresoras instaladas.
3. `pnpm --filter @mistro/print-agent test-print --printer NOMBRE_DE_COLA` envía **una comanda de prueba** a la cola indicada.

El envío aceptado por CUPS no confirma que el papel haya salido. El tamaño del papel, los acentos y el corte dependen del modelo y del controlador; hay que verificarlos con la impresora real. En Windows se necesitará otro adaptador.

Antes de integrar con el POS hay que definir el sistema operativo del local y el modelo y conexión de la impresora. La aplicación local futura deberá autenticar los pedidos y el local, evitar impresiones duplicadas y explicar los errores; no debe exponer un servicio de impresión abierto a la red o al navegador.
