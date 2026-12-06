# Seguridad operativa

## Acceso y despliegue

El límite de Better Auth se guarda en la base central: admite hasta 10 solicitudes de inicio de sesión por IP y minuto, incluidas las exitosas. Las instancias de la API comparten el contador. Es una protección adicional, no sustituye contraseñas seguras ni MFA.

Antes de desplegar esta versión, aplicá las migraciones de la base central con el usuario de migración y verificá que el usuario de ejecución pueda leer y escribir en `rateLimit`. El proceso de aplicación no debe usar permisos de superusuario ni de migración.

En producción, configurá `AUTH_TRUSTED_PROXY_IPS` con las direcciones IP exactas, separadas por comas, de los proxies inversos que se conectan directamente a la API. La API rechaza la autenticación si la conexión no proviene de una de esas IP o si `X-Real-IP` no contiene una IP válida. El proxy debe reemplazar esa cabecera, nunca aceptar el valor enviado por el cliente. Restringí el acceso directo a la API y a la red del proxy: la comprobación de IP no autentica procesos que compartan esa dirección. Verificá este recorrido en el VPS antes del despliegue; una IP compartida puede afectar a varios usuarios. En desarrollo local no se requiere esta configuración.

## Copias y recuperación

- Configurá y supervisá copias de PostgreSQL en el VPS y mantené una copia protegida fuera de él. Revisá su costo y retención antes de habilitarlas.
- Probá periódicamente la restauración en una base aislada, sin reemplazar la base operativa. Verificá acceso, aislamiento entre cafeterías, ventas y caja antes de considerar una recuperación válida.
- Las operaciones pendientes guardadas únicamente en una terminal sin conexión no están incluidas en la copia del servidor. Deben sincronizarse para quedar respaldadas.
- Guardá credenciales y copias en lugares protegidos. Rotá el token de ngrok y la contraseña de superadministrador que se compartieron durante las pruebas.

Referencia: [límite de Better Auth](https://better-auth.com/docs/concepts/rate-limit).
