// I Messaggi non letti nelle Conversazioni di altre Scuole. Li conta la Scuola che ospita, dove stanno i
// Messaggi e il segno di lettura: l'app li chiede al server della propria all'apertura della bacheca e poi
// ogni minuto, solo mentre la pagina si vede.
import type { DoveConversazione } from "./conversazione-altrove";

/** Una Conversazione con Messaggi non letti, con gli indirizzi da cui si apre. */
export interface NonLettiAltrove { scuola: string; non_letti: number; dove: { annuncio: string; gruppo: boolean }[] }
/** `spente`: le Scuole che non hanno risposto. */
export interface RispostaNonLetti { conversazioni: NonLettiAltrove[]; spente: string[] }

export const OGNI_MS = 60_000;

const siApreDa = (c: NonLettiAltrove, d: DoveConversazione) =>
  c.scuola === d.scuola && c.dove.some((x) => x.annuncio === d.annuncio && x.gruppo === d.gruppo);

/**
 * In tutto, o per la Conversazione che si apre da `dove`. Quella `aperta` non conta: chi la sta leggendo
 * vede già i suoi Messaggi.
 */
export function quantiNonLettiAltrove(elenco: NonLettiAltrove[], dove?: DoveConversazione, aperta?: DoveConversazione): number {
  return elenco
    .filter((c) => (!dove || siApreDa(c, dove)) && !(aperta && siApreDa(c, aperta)))
    .reduce((n, c) => n + c.non_letti, 0);
}

export interface Dipendenze {
  /** Il server della propria Scuola; null se non risponde. */
  chiedi: <T>(operazione: string, dati: unknown) => Promise<T | null>;
  /** La pagina si vede: con la bacheca in secondo piano non parte niente. */
  visibile: () => boolean;
  aggiorna: (elenco: NonLettiAltrove[]) => void;
}

export function avviaNonLettiAltrove(d: Dipendenze) {
  let elenco: NonLettiAltrove[] = [];
  let chiestoIl = -Infinity, inVolo = false, fermo = false;
  // Le Conversazioni aperte mentre una richiesta era in viaggio: la sua risposta per loro è già vecchia.
  let aperteNelFrattempo: DoveConversazione[] = [];

  async function chiedi(): Promise<void> {
    if (fermo || inVolo || !d.visibile()) return;
    inVolo = true;
    chiestoIl = Date.now();
    aperteNelFrattempo = [];
    try {
      const r = await d.chiedi<RispostaNonLetti>("non_letti_altrove", {});
      if (!r || fermo) return;
      // Di una Scuola che non risponde resta il numero di prima.
      elenco = [...elenco.filter((c) => r.spente.includes(c.scuola)), ...r.conversazioni]
        .filter((c) => !aperteNelFrattempo.some((a) => siApreDa(c, a)));
      d.aggiorna(elenco);
    } finally {
      inVolo = false;
    }
  }

  const timer = setInterval(() => void chiedi(), OGNI_MS);
  void chiedi();

  return {
    /** La pagina è tornata visibile: chiede subito, se il minuto è passato. */
    riprendi() { if (Date.now() - chiestoIl >= OGNI_MS) void chiedi(); },
    /** Aperta una Conversazione: i suoi Messaggi sono letti. */
    azzera(dove: DoveConversazione) {
      aperteNelFrattempo.push(dove);
      elenco = elenco.filter((c) => !siApreDa(c, dove));
      d.aggiorna(elenco);
    },
    ferma() {
      fermo = true;
      clearInterval(timer);
    },
  };
}
