import { getStore } from '@netlify/blobs';
import { handle } from '../../lib/logic.mjs';

export default async (req) => {
  // Silná konzistencia: všetci hneď vidia najnovší stav (pár hostí, latencia nevadí).
  const store = getStore({ name: 'kostovka', consistency: 'strong' });
  try {
    return await handle(req, store);
  } catch (e) {
    console.error(e);
    return new Response(JSON.stringify({ error: 'Chyba servera, skús znova.' }), {
      status: 500,
      headers: { 'content-type': 'application/json; charset=utf-8' },
    });
  }
};

export const config = { path: '/api/*' };
