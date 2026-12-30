// Controlli su ciò che arriva da fuori, comuni alle operazioni tra Scuole.

/** I campi di un oggetto ricevuto, ancora da controllare; nessuno se non è un oggetto. */
export const campi = (x: unknown) => (typeof x === "object" && x !== null ? x : {}) as Record<string, unknown>;

/** Nome e iniziale. Le parentesi sono vietate nei nomi: imiterebbero l'etichetta "(personale)". */
export const eNomeAbbreviato = (x: unknown): x is string => eTesto(x, 1, 70) && /^[^()（）]+\.$/.test(x);

/** I limiti sono in caratteri, come li conta Postgres: un'emoji vale uno, mentre per .length vale due. */
export const eTesto = (x: unknown, minimo: number, massimo: number): x is string =>
  typeof x === "string" && [...x].length <= massimo && x.replace(/^ +| +$/g, "").length >= minimo;
