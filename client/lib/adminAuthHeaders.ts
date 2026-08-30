/**
 * Authorization header for admin panel API calls.
 *
 * The admin panel used to call /api/admin/* with no Authorization header at all, which is why
 * several of those routes were left unauthenticated on the server — anyone on the internet could
 * read every customer's name, email and phone, and every booking. Locking the server down requires
 * the panel to actually send its token, which is what this helper is for.
 *
 * Accepts either credential because requireStaffAuthNetlify allows ADMIN and PROGRAMMER: someone
 * signed into the programmer panel can use admin screens without signing in twice.
 */
function staffToken(): string | undefined {
  for (const key of ["admin", "programmer"]) {
    const raw = localStorage.getItem(key);
    if (!raw) continue;
    try {
      const token = JSON.parse(raw).accessToken as string | undefined;
      if (token) return token;
    } catch {
      /* malformed entry — try the next one */
    }
  }
  return undefined;
}

/** `{ Authorization }` when signed in as staff, otherwise `{}`. */
export function adminAuthHeaders(): Record<string, string> {
  const token = staffToken();
  return token ? { Authorization: `Bearer ${token}` } : {};
}

/** Auth header plus JSON content type, for admin POST/PUT bodies. */
export function adminJsonHeaders(): Record<string, string> {
  return { ...adminAuthHeaders(), "Content-Type": "application/json" };
}
