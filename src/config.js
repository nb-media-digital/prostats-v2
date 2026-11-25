// Verbindung zu Supabase (Login und Speichern).
// Beide Werte stehen im Supabase-Dashboard unter Project Settings > API.
// Der "publishable" Schluessel darf oeffentlich im Code stehen: Die Datenbank schuetzt
// sich ueber Zugriffsregeln (Row Level Security), jeder sieht nur seine eigenen Spiele.
//
// Solange beide Werte leer sind, laeuft die App im lokalen Modus:
// kein Login, alles wird nur in diesem Browser gespeichert.

export const SUPABASE_URL = 'https://chjbflkbxgfjjlwxpita.supabase.co';
export const SUPABASE_PUBLISHABLE_KEY = 'sb_publishable_Lb0k-j-EFehdSPKTuglHEA_lyqJdX_D';
