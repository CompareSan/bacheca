/** I motivi per cui il server rifiuta una richiesta di un Utente, con lo stato HTTP. */
export const ERRORI = { non_valida: 400, accesso: 401, non_permesso: 403, operazione_sconosciuta: 404, errore: 500 } as const;

export class ErroreUtente extends Error {
  readonly codice: keyof typeof ERRORI;
  constructor(codice: keyof typeof ERRORI) {
    super(codice);
    this.codice = codice;
  }
}
