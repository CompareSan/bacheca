// Dalla sessione di Supabase Auth all'Utente.

interface ClientAuth {
  auth: {
    getClaims(token: string, opzioni: { jwks?: any }): Promise<{ data: { claims: Record<string, any> } | null; error: unknown }>;
  };
}

/**
 * `jwks` sono le chiavi pubbliche con cui Auth firma le sessioni; senza, è il client a chiederle. Le chiavi
 * publishable e anon non sono sessioni: passano dalla stessa intestazione, ma qui danno null.
 */
export const utenteDaSupabase = (client: ClientAuth, jwks?: unknown) =>
  async (token: string): Promise<string | null> => {
    const { data, error } = await client.auth.getClaims(token, { jwks });
    if (error || data?.claims.role !== "authenticated") return null;
    return data.claims.sub || null;
  };
