/** The duplicate key's email part (SPEC 6.3): spaces trimmed, letters lowercased, nothing else folded (no plus or dot rules). */
export function normaliseEmail(email: string): string {
  return email.trim().toLowerCase();
}
