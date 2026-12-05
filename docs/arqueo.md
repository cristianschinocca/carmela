# Arqueo de caja

El botón de arqueo del panel lateral abre el conteo del turno actual. Los billetes se ingresan en una sola columna; Enter avanza al siguiente campo. Revisar el conteo y confirmar el cierre son dos acciones separadas. Una diferencia exige un motivo y una confirmación explícita.

## Integridad y recuperación

- El servidor calcula el efectivo esperado y verifica permisos, cafetería y versión del turno dentro de la operación transaccional existente.
- El desglose de billetes se valida contra el total contado y queda registrado en el payload de auditoría. No requiere una migración adicional.
- El cierre requiere conexión y que las ventas pendientes de este dispositivo estén sincronizadas.
- Antes de enviar se conserva el identificador y el contenido de la operación. Si se pierde la respuesta, el reintento utiliza la misma operación para evitar duplicados.
- Un cierre pendiente bloquea nuevos cobros offline del mismo navegador y cafetería. Tras confirmarlo, se invalida el turno de caja en sus copias offline.
- Las operaciones aún no sincronizadas de otra computadora no pueden detectarse desde este navegador. Deben sincronizarse antes del cierre.

## Verificación

Prueba de API con PostgreSQL local y datos temporales aislados:

```sh
docker compose exec -T api sh -c 'cd apps/api && SHARED_CASH_CLOSE_TEST=1 node --import tsx --test src/cash/cashClose.integration.test.ts'
```

Prueba de interfaz contra un servidor frontend, con API simulada:

```sh
POS_TEST_BASE=http://127.0.0.1:5187 node scripts/verify-cash-count.mjs
```

La prueba de interfaz cubre teclado, doble confirmación, diferencias, pérdida de respuesta, recarga, reintento y aislamiento de las copias offline por cafetería.
