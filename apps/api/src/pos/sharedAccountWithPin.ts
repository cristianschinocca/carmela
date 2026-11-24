import { centralDb } from "@mistro/db/central";
import { verifySharedEmployeeCode } from "../team/sharedVerify.js";
import { AccountError, type AccountChange } from "./account.js";
import { saveSharedAccount } from "./sharedAccount.js";

export async function saveSharedAccountWithPin(db: typeof centralDb, userId: string, workspaceId: string, input: AccountChange, pin: string) {
  if (!input.operatorId) throw new AccountError("operator", "Indicá el responsable.");
  const verification = await verifySharedEmployeeCode(db, userId, workspaceId, input.operatorId, pin);
  if (verification.status !== "valid") return { status: verification.status };
  const result = await saveSharedAccount(db, userId, workspaceId, input, verification.pinHash);
  return { status: "saved" as const, ...result };
}
