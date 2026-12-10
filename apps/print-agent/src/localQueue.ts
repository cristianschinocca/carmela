import { createHash } from "node:crypto";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";

export type PrintJob = { id: string; workspaceId: string; ticket: string };
export type PrintState = "pending" | "uncertain" | "sent";
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

/** La carpeta de la cafetería se deriva del identificador, nunca de una ruta recibida. */
export class LocalPrintQueue {
  constructor(private readonly root: string) {}

  private path(workspaceId: string, jobId: string) {
    if (!workspaceId || workspaceId.length > 200 || !uuid.test(jobId)) throw new Error("Identificador de impresión inválido.");
    return join(this.root, createHash("sha256").update(workspaceId).digest("hex"), jobId.toLowerCase());
  }

  async enqueue(job: PrintJob): Promise<void> {
    if (!job.ticket.trim() || Buffer.byteLength(job.ticket, "utf8") > 64 * 1024) throw new Error("Comanda vacía o demasiado grande.");
    const path = this.path(job.workspaceId, job.id);
    await mkdir(path, { recursive: true, mode: 0o700 });
    const content = JSON.stringify({ id: job.id.toLowerCase(), workspaceId: job.workspaceId, ticket: job.ticket });
    try { await writeFile(join(path, "job.json"), content, { flag: "wx", mode: 0o600 }); }
    catch (error) {
      if ((error as NodeJS.ErrnoException).code !== "EEXIST") throw error;
      if (await readFile(join(path, "job.json"), "utf8") !== content) throw new Error("El identificador de impresión ya corresponde a otra comanda.");
    }
  }

  async state(workspaceId: string, jobId: string): Promise<PrintState> {
    const path = this.path(workspaceId, jobId);
    await readFile(join(path, "job.json"));
    const exists = async (name: string) => {
      try { await readFile(join(path, name)); return true; }
      catch (error) { if ((error as NodeJS.ErrnoException).code === "ENOENT") return false; throw error; }
    };
    if (await exists("sent")) return "sent";
    return await exists("claimed") ? "uncertain" : "pending";
  }

  /** Un reclamo sobrevive a un cierre inesperado; nunca se reenvía solo. */
  async send(workspaceId: string, jobId: string, print: (ticket: string) => Promise<void>): Promise<PrintState> {
    const path = this.path(workspaceId, jobId);
    const job = JSON.parse(await readFile(join(path, "job.json"), "utf8")) as PrintJob;
    if (job.workspaceId !== workspaceId || job.id !== jobId.toLowerCase()) throw new Error("La comanda no corresponde a esta cafetería.");
    try { await writeFile(join(path, "claimed"), "", { flag: "wx", mode: 0o600 }); }
    catch (error) { if ((error as NodeJS.ErrnoException).code === "EEXIST") return this.state(workspaceId, jobId); throw error; }
    await print(job.ticket);
    await writeFile(join(path, "sent"), "", { flag: "wx", mode: 0o600 });
    return "sent";
  }
}
