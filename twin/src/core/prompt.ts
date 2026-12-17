// The scoring prompt files are read as written: the n8n pack carries the same text (SPEC 6.4).
import systemFile from "../../../prompts/score.system.txt?raw";
import userFile from "../../../prompts/score.user.txt?raw";

export const SYSTEM_PROMPT = systemFile.replace(/\n$/, "");
const USER_TEMPLATE = userFile.replace(/\n$/, "");

export interface LeadInput { name: string; email: string; company: string; message: string }

/** Fills {{name}} {{email}} {{company}} {{message}} in one pass, so typed text is never read as a placeholder. */
export function userMessage(lead: LeadInput): string {
  return USER_TEMPLATE.replace(/\{\{(name|email|company|message)\}\}/g, (_m, key: keyof LeadInput) => (lead[key] === "" && key === "company" ? "(not given)" : lead[key]));
}
