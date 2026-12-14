/** Informativa privacy mostrata sul sito: solo il testo, uno per lingua (le altre lingue usano l'inglese). */
export const PRIVACY_NOTICE: Record<'it' | 'en', { title: string; paragraphs: string[] }> = {
  it: {
    title: 'Informativa sulla privacy',
    paragraphs: [
      "TESTO PROVVISORIO — da sostituire con l'informativa dell'ASD.",
      'Qui verrà indicato chi tratta i tuoi dati, quali dati raccogliamo per gestire le prenotazioni, per quanto tempo li conserviamo e come puoi esercitare i tuoi diritti.',
    ],
  },
  en: {
    title: 'Privacy notice',
    paragraphs: [
      "PROVISIONAL TEXT — to be replaced with the club's privacy notice.",
      'This section will say who processes your data, which data we collect to manage bookings, how long we keep it and how you can exercise your rights.',
    ],
  },
};
