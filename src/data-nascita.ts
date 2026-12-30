// Data di nascita scritta in tre campi (gg / mm / aaaa), sempre nell'ordine italiano:
// il campo data del browser segue la lingua del dispositivo, non quella della pagina.
// Qui si controlla solo che la data esista e non sia nel futuro; i 14 anni li verifica il database.

const intero = (s: string, cifre: RegExp) => (cifre.test(s.trim()) ? Number(s.trim()) : NaN);

/** "AAAA-MM-GG" per il database, oppure null se la data non esiste. */
export function dataNascita(gg: string, mm: string, aaaa: string, oggi = new Date()): string | null {
  const g = intero(gg, /^\d{1,2}$/);
  const m = intero(mm, /^\d{1,2}$/);
  const a = intero(aaaa, /^\d{4}$/);
  if (!(a >= 1900) || !(m >= 1 && m <= 12) || !(g >= 1)) return null;
  const d = new Date(a, m - 1, g);
  if (d.getDate() !== g || d.getMonth() !== m - 1) return null; // es. 31 aprile
  const fineDiOggi = new Date(oggi.getFullYear(), oggi.getMonth(), oggi.getDate() + 1);
  if (d >= fineDiOggi) return null;
  const due = (n: number) => String(n).padStart(2, "0");
  return `${a}-${due(m)}-${due(g)}`;
}
