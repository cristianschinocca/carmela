import { LocalPrintQueue } from "./localQueue.js";
import { formatCommandTicket } from "./ticket.js";
import type { CommandChange } from "./commandChanges.js";

type AgentConfig = { apiUrl: string; workspaceId: string; actorId: string; token: string };
type Job = { id: string; payload: { table: string; operator: string; changes: CommandChange[] } };

/** Cliente restringido a la API de impresión; la clave nunca se envía en una URL. */
export class PrintAgentClient {
  private readonly base: string;
  constructor(private readonly config: AgentConfig, private readonly queue: LocalPrintQueue) {
    const url = new URL(config.apiUrl);
    if (url.username || url.password || url.search || url.hash || url.pathname !== "/" || (url.protocol !== "https:" && !(url.protocol === "http:" && ["localhost", "127.0.0.1", "[::1]"].includes(url.hostname)))) throw new Error("La API debe usar HTTPS, salvo en localhost.");
    if (!config.workspaceId || !config.actorId || !/^[a-f0-9]{64}$/.test(config.token)) throw new Error("Credencial de impresión inválida.");
    this.base = url.origin;
  }

  private async request(path: "claim" | "finish", body: object) {
    const response = await fetch(`${this.base}/api/print-agent/${path}`, {
      method: "POST", headers: { authorization: `Bearer ${this.config.token}`, "x-print-owner": this.config.actorId, "x-print-workspace": this.config.workspaceId, "content-type": "application/json" },
      body: JSON.stringify(body), signal: AbortSignal.timeout(10000), redirect: "error",
    });
    if (!response.ok) throw new Error(`La API de impresión rechazó la solicitud (${response.status}).`);
    return response;
  }

  /** Un error o interrupción nunca vuelve a imprimir un trabajo reclamado. */
  async processNext(print: (ticket: string) => Promise<void>): Promise<"empty" | "sent" | "uncertain"> {
    const response = await this.request("claim", {});
    const result = await response.json() as { job: Job | null };
    if (!result.job) return "empty";
    const { id, payload } = result.job;
    let state: "sent" | "uncertain";
    try {
      const ticket = formatCommandTicket(payload);
      await this.queue.enqueue({ id, workspaceId: this.config.workspaceId, ticket });
      state = await this.queue.send(this.config.workspaceId, id, print) === "sent" ? "sent" : "uncertain";
    } catch { state = "uncertain"; }
    await this.request("finish", { jobId: id, state });
    return state;
  }
}
