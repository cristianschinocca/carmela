# Proveedores por cafetería

El módulo compartido utiliza `shared_suppliers` y `shared_ingredient_suppliers`. La segunda tabla vincula múltiples proveedores con cada insumo mediante claves foráneas compuestas por cafetería e identificador. Ambas tablas tienen RLS activa y forzada.

Las rutas `/api/workspaces/:workspaceId/inventory/suppliers` permiten consultar a miembros activos y escribir únicamente al propietario. Alta, edición y eliminación validan los datos en el servidor. La edición y eliminación requieren la versión vigente; no se puede eliminar un proveedor vinculado a un insumo. Las asociaciones se guardan en la misma transacción que el insumo.

Antes de desplegar el backend actualizado, generar Prisma y aplicar `20261204000000_shared_suppliers` con la conexión de migraciones. La conexión de ejecución debe conservar sus permisos limitados y recibir permisos para las tablas nuevas mediante los privilegios predeterminados ya configurados. El guard de acceso exige ahora las políticas de las 30 tablas operativas y rechaza la operación si falta alguna.

Pruebas locales:

- `SHARED_SUPPLIER_TEST=1 node --import tsx --test src/inventory/suppliers.test.ts` desde `apps/api`, con la conexión de ejecución configurada. Crea datos temporales identificados por UUID y los elimina al terminar.
- `node scripts/verify-suppliers.mjs` con el frontend de prueba en `http://127.0.0.1:5187`, o configurar `POS_TEST_BASE`. Comprueba la interfaz con respuestas simuladas; no reemplaza la prueba PostgreSQL anterior.

Los pagos a proveedores existentes conservan el nombre como dato histórico del movimiento. Esta integración cubre el directorio y su relación con insumos; no modifica movimientos de caja anteriores.
