import { formatKitchenTicket } from "./ticket.js";
import { networkPrint } from "./networkPrint.js";

const host = process.argv[2] ?? "127.0.0.1";
const port = Number(process.argv[3] ?? "19100");
const ticket = formatKitchenTicket({ table: "Prueba", operator: "Prueba", items: [{ name: "Cafe", quantity: 2, note: "Sin azucar" }, { name: "Tostado", quantity: 1 }] });
try {
  await networkPrint(host, port, ticket);
  console.log("Comanda enviada. Verificá la salida en la impresora o emulador.");
} catch (error) {
  console.error(error instanceof Error ? error.message : "No se pudo enviar la comanda.");
  process.exitCode = 1;
}
