import type { APIRoute } from 'astro';
import { getConfig } from '@ccms/core';

export const prerender = false;

export const GET: APIRoute = async ({ params }) => {
  const collection = params.collection;
  const id = params.id;
  if (!collection || !id) {
    return new Response(JSON.stringify({ error: 'missing_params' }), {
      status: 400,
      headers: { 'content-type': 'application/json' },
    });
  }

  try {
    const entry = await getConfig().source.get(collection, id);
    return new Response(JSON.stringify(entry), {
      headers: { 'content-type': 'application/json' },
    });
  } catch (err) {
    return new Response(JSON.stringify({ error: (err as Error).message }), {
      status: 404,
      headers: { 'content-type': 'application/json' },
    });
  }
};
