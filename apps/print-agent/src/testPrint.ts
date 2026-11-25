import { spawn } from "node:child_process";
import { formatKitchenTicket } from "./ticket.js";

const ticket = formatKitchenTicket({ table: "Prueba", operator: "Prueba", items: [{ name: "Café", quantity: 2, note: "Sin azúcar" }, { name: "Tostado", quantity: 1 }] });
const args = process.argv.slice(2);

if (args.length === 0) {
  process.stdout.write(ticket);
} else if (args.length === 2 && args[0] === "--printer" && /^[A-Za-z0-9_.-]+$/.test(args[1]) && !args[1].startsWith("-")) {
  const printer = spawn("lp", ["-d", args[1], "-t", "Mistro - comanda de prueba", "-"], { stdio: ["pipe", "inherit", "inherit"], shell: false });
  printer.on("error", (error) => { console.error(`No se pudo iniciar CUPS: ${error.message}`); process.exitCode = 1; });
  printer.stdin.on("error", () => { process.exitCode = 1; });
  printer.on("close", (code) => { if (code !== 0) process.exitCode = 1; });
  printer.stdin.end(ticket);
} else {
  console.error("Uso: test-print [--printer NOMBRE_DE_COLA]");
  process.exitCode = 1;
}
