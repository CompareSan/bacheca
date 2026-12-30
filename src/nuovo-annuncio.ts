// Dati da inserire per un nuovo Annuncio, a partire da quanto scritto nel modulo "Pubblica".
// Luogo e Quando esistono solo sulle Proposte; vuoti (o soli spazi) restano da definire.

import type { Tipo } from "./annuncio";

export interface ModuloAnnuncio {
  autore_id: string;
  tipo: Tipo;
  titolo: string;
  testo: string;
  proposta_id: string | null;
  luogo: string;
  quando: string;
}

const facoltativo = (s: string) => s.trim() || null;

export function nuovoAnnuncio({ luogo, quando, proposta_id, ...resto }: ModuloAnnuncio) {
  return resto.tipo === "proposta"
    ? { ...resto, proposta_id: null, luogo: facoltativo(luogo), quando: facoltativo(quando) }
    : { ...resto, proposta_id };
}
