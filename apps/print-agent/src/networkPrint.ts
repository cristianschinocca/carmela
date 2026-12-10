import { connect, isIP } from "node:net";

/** ESC/POS básico para una prueba de red. El éxito solo confirma el envío al socket. */
export function networkPrint(host: string, port: number, ticket: string, timeoutMs = 5000): Promise<void> {
  if (!(isIP(host) || host === "localhost") || !Number.isInteger(port) || port < 1 || port > 65535 || !ticket.trim() || Buffer.byteLength(ticket, "utf8") > 65536 || !Number.isFinite(timeoutMs) || timeoutMs <= 0) {
    return Promise.reject(new Error("Dirección, puerto o comanda inválidos."));
  }
  // ASCII evita depender de la página de caracteres de un modelo aún desconocido.
  const safe = ticket.normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/[^\x20-\x7e\n]/g, "?");
  const bytes = Buffer.concat([Buffer.from([0x1b, 0x40]), Buffer.from(safe, "ascii"), Buffer.from([0x0a, 0x0a, 0x1d, 0x56, 0x00])]);
  return new Promise((resolve, reject) => {
    const socket = connect({ host, port });
    let settled = false;
    const finish = (error?: Error) => {
      if (settled) return;
      settled = true;
      socket.destroy();
      if (error) reject(error); else resolve();
    };
    socket.setTimeout(timeoutMs, () => finish(new Error("La impresora no respondió a tiempo.")));
    socket.once("error", finish);
    socket.once("connect", () => socket.end(bytes, () => finish()));
  });
}
