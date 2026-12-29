import { serve } from './helpers.mjs';
console.log(`Läuft auf ${(await serve(Number(process.env.PORT) || 8000)).url}`);
