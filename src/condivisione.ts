// Condividere un Annuncio con le altre Scuole (GLOSSARY.md, "Condiviso"): cosa ne vedono l'Autore e i
// Referenti. Chi può chiedere, approvare e interrompere lo decide il database.
import type { Stato, Tipo } from "./annuncio";
import { orarioMessaggio } from "./conversazione";
import { esc, pulsanteHTML } from "./html";
import { type Membro, nomeHTML } from "./membro";

export interface Condivisione {
  id: number;
  stato: "in_attesa" | "approvata" | "rifiutata" | "annullata" | "interrotta";
  chiesta_il: string;
  /** Il Referente che ha risposto; null anche se ha eliminato l'account. */
  decisa_da: string | null;
  decisa_il: string | null;
  motivo: string | null;
}

export interface Condivisibile {
  id: string;
  tipo: Tipo;
  titolo: string;
  autore_id: string | null;
  proposta_id: string | null;
  stato: Stato;
  nascosto: boolean;
  /** Tutte le domande che l'Utente può vedere, anche quelle passate. */
  condivisioni: Condivisione[];
}

type ConDomande = Pick<Condivisibile, "condivisioni">;

export const ultimaDomanda = (a: ConDomande): Condivisione | undefined =>
  a.condivisioni.reduce<Condivisione | undefined>((u, c) => (!u || c.id > u.id ? c : u), undefined);

/** null = nessuna domanda, oppure annullata o interrotta: si può chiedere da capo. */
export function statoCondivisione(a: ConDomande): "in_attesa" | "approvata" | "rifiutata" | null {
  const s = ultimaDomanda(a)?.stato;
  return s === "in_attesa" || s === "approvata" || s === "rifiutata" ? s : null;
}
export const eCondiviso = (a: ConDomande) => statoCondivisione(a) === "approvata";

/**
 * Il testo del pulsante sulla scheda; null = niente pulsante. Se la Scuola non è nella Federazione resta
 * solo su ciò che aveva già Condiviso: se ci torna tornerebbe visibile, quindi si deve poter interrompere.
 */
export function etichettaCondivisione(a: Condivisibile, me: string, referente: boolean, inFederazione: boolean): string | null {
  if (a.stato !== "aperto" || a.nascosto) return null;
  const stato = statoCondivisione(a);
  if (!inFederazione && stato !== "approvata") return null;
  if (a.autore_id !== me) return referente && stato === "approvata" ? "Condivisione" : null;
  if (stato === "in_attesa") return "Condivisione in attesa";
  if (stato === "rifiutata") return "Condivisione rifiutata";
  return stato === "approvata" ? "Condivisione" : "Condividi";
}

const pulsante = (azione: string, testo: string, classe = "btn") =>
  pulsanteHTML(testo, classe, { cond: azione });

/**
 * Il contenuto del foglio che si apre dalla scheda. `proposta` è quella a cui è collegata la Richiesta.
 * `daChiudere`: le Adesioni da altre Scuole che l'interruzione chiuderà (null = non ancora lette).
 */
export function condivisioneHTML(
  a: Condivisibile, proposta: ConDomande & { titolo: string } | undefined, membri: Membro[], me: string, inFederazione: boolean,
  daChiudere: number | null = null,
): string {
  const d = ultimaDomanda(a);
  const stato = statoCondivisione(a);
  const eProposta = a.tipo === "proposta";
  const risposta = d?.decisa_il ? `da ${nomeHTML(d.decisa_da, membri, me)} · ${esc(orarioMessaggio(d.decisa_il))}` : "";
  let corpo = "";
  let azione = "";

  if (stato === "approvata") {
    const visibile = !inFederazione
      ? "La Scuola ora non scambia Annunci con le altre. Quando riprende, le altre Scuole vedranno di nuovo questo Annuncio."
      : membri.some((m) => m.referente) ? "Condiviso con le altre Scuole."
      : "La Scuola ora non ha Referenti. Le altre Scuole vedranno di nuovo questo Annuncio quando ne avrà uno.";
    corpo = `<p class="note"><b>${visibile}</b><br>Approvata ${risposta}</p>
      <p class="hint">Se interrompi, le altre Scuole non vedranno più questo Annuncio${eProposta ? ", né le Richieste collegate" : ""}. Per condividerlo ancora servirà una nuova approvazione.</p>
      ${daChiudere ? `<p class="note"><b>${daChiudere === 1 ? "Si chiuderà anche 1 Adesione da un'altra Scuola" : `Si chiuderanno anche ${daChiudere} Adesioni da altre Scuole`}</b>: chi ha aderito non potrà più leggere la Conversazione.</p>` : ""}`;
    azione = pulsante("interrompi", "Interrompi");
  } else if (stato === "in_attesa") {
    corpo = `<p class="note"><b>In attesa.</b> Un Referente deve ancora rispondere alla tua domanda.</p>`;
    azione = pulsante("annulla", "Annulla la domanda");
  } else {
    if (stato === "rifiutata")
      corpo = `<p class="note"><b>Rifiutata</b> ${risposta}<br>Motivo: ${esc(d!.motivo)}</p>`;
    if (a.proposta_id && !(proposta && eCondiviso(proposta))) {
      corpo += `<p class="hint">Puoi condividere questa Richiesta solo se è Condivisa la sua Proposta${proposta ? `, 💡 <b>${esc(proposta.titolo)}</b>` : ""}. Può chiederlo l'Autore della Proposta.</p>`;
    } else {
      corpo += `<p>Se un Referente approva, gli Utenti delle altre Scuole della Federazione vedranno <b>il tuo nome, l'iniziale del cognome e la tua Scuola</b>, e se sei Personale.</p>
        <p>Vedranno anche ${eProposta ? "titolo, testo, Luogo e Quando" : "titolo e testo"}, e quante persone hanno aderito, ma non i loro nomi.</p>
        <p class="hint">Puoi interrompere la condivisione in ogni momento.</p>`;
      azione = pulsante("chiedi", stato === "rifiutata" ? "Chiedi di nuovo" : "Chiedi di condividere");
    }
  }
  return `<h3 id="condTitle">Condividi con altre Scuole</h3>
    <p class="sub">${esc(a.titolo)}</p>
    <div class="condCorpo">${corpo}</div>
    <div class="row">${pulsante("chiudi", "Chiudi", "btn ghost")}${azione}</div>`;
}
