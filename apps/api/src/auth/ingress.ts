import { isIP } from "node:net";
import type { RequestHandler } from "express";

/** Solo el proxy configurado puede proporcionar la dirección usada por el límite de intentos. */
export function requireAuthClientIp(production: boolean, trustedProxyIps: readonly string[] = []): RequestHandler {
  return (req, res, next) => {
    const remote = req.socket.remoteAddress ?? "";
    const normalizedRemote = remote.startsWith("::ffff:") && isIP(remote.slice(7)) === 4 ? remote.slice(7) : remote;
    if (production && (!trustedProxyIps.includes(normalizedRemote) || !isIP(req.get("x-real-ip") ?? ""))) {
      return res.status(503).json({ error: "No se pudo verificar la conexión." });
    }
    return next();
  };
}
