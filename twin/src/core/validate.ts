// The form rules (SPEC 6.1, step 2 "Checked"): the same rules the n8n pack applies. Plain messages, one per field.
export const MESSAGE_MIN = 20;
export const MESSAGE_MAX = 1000;
const NAME_MAX = 100;
const COMPANY_MAX = 100;
const EMAIL_MAX = 254;
const EMAIL_SHAPE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

export interface Form { name: string; email: string; company: string; message: string; turnstileToken: string }
export type FormResult = { ok: true; form: Form } | { ok: false; errors: Record<string, string> };

const text = (v: unknown) => (typeof v === "string" ? v.trim() : "");

export function validateForm(body: unknown): FormResult {
  const o = (typeof body === "object" && body !== null ? body : {}) as Record<string, unknown>;
  const form: Form = { name: text(o.name), email: text(o.email), company: text(o.company), message: text(o.message), turnstileToken: typeof o.turnstileToken === "string" ? o.turnstileToken : "" };
  const errors: Record<string, string> = {};
  if (form.name === "") errors.name = "Please enter your name.";
  else if (form.name.length > NAME_MAX) errors.name = `Please keep your name under ${NAME_MAX} characters.`;
  if (form.email === "") errors.email = "Please enter your work email.";
  else if (form.email.length > EMAIL_MAX || !EMAIL_SHAPE.test(form.email)) errors.email = "That email address does not look right. Please check it, for example name@company.example.";
  if (form.company.length > COMPANY_MAX) errors.company = `Please keep the company name under ${COMPANY_MAX} characters.`;
  if (form.message.length < MESSAGE_MIN) errors.message = `Please write at least ${MESSAGE_MIN} characters so we can understand your project (you wrote ${form.message.length}).`;
  else if (form.message.length > MESSAGE_MAX) errors.message = `Please keep your message to ${MESSAGE_MAX} characters or fewer (you wrote ${form.message.length}).`;
  return Object.keys(errors).length ? { ok: false, errors } : { ok: true, form };
}
