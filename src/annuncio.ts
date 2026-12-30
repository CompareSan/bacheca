// Tipi e stati di un Annuncio (GLOSSARY.md, "Annuncio"), condivisi dai moduli della UI.

export type Tipo = "proposta" | "esperto" | "materiale";
export type Stato = "aperto" | "concluso" | "soddisfatta" | "ritirato";

export const NOME_TIPO: Record<Tipo, string> = {
  proposta: "Proposta", esperto: "Richiesta di esperto", materiale: "Richiesta di materiale",
};
