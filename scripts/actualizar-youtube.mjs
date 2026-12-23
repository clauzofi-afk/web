// Actualiza data/youtube.json con los últimos videos del canal.
// Usa el feed RSS público de YouTube: no necesita claves ni contraseñas.
// Lo ejecuta GitHub Actions todos los días (.github/workflows/publicar.yml).
import { readFile, writeFile } from 'node:fs/promises';

const CONFIG = JSON.parse(await readFile(new URL('../data/config.json', import.meta.url), 'utf8'));
const SALIDA = new URL('../data/youtube.json', import.meta.url);
const MAX = 6;

const decode = (s = '') => s
  .replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>')
  .replace(/&quot;/g, '"').replace(/&#39;/g, "'");

async function obtenerChannelId() {
  if (CONFIG.youtube.channelId) return CONFIG.youtube.channelId;
  // Respaldo: lo busca en la página pública del canal a partir del @usuario.
  const r = await fetch(`https://www.youtube.com/${CONFIG.youtube.handle}`, {
    headers: { 'Accept-Language': 'es' },
  });
  const html = await r.text();
  const m = html.match(/"externalId":"(UC[\w-]{22})"/) || html.match(/channel\/(UC[\w-]{22})/);
  if (!m) throw new Error('No pude encontrar el ID del canal. Agrégalo en data/config.json → youtube.channelId');
  return m[1];
}

export function parsearFeed(xml) {
  const entradas = xml.split('<entry>').slice(1);
  return entradas.slice(0, MAX).map((e) => {
    const tag = (t) => (e.match(new RegExp(`<${t}[^>]*>([\\s\\S]*?)</${t}>`)) || [])[1];
    const id = tag('yt:videoId');
    const esShort = /\/shorts\//.test(e);
    return {
      id,
      titulo: decode(tag('title')),
      url: esShort ? `https://www.youtube.com/shorts/${id}` : `https://www.youtube.com/watch?v=${id}`,
      miniatura: `https://i.ytimg.com/vi/${id}/hqdefault.jpg`,
      publicado: tag('published'),
      vistas: Number((e.match(/<media:statistics views="(\d+)"/) || [])[1] || 0),
      tipo: esShort ? 'short' : 'video',
    };
  }).filter((v) => v.id);
}

async function main() {
  const channelId = await obtenerChannelId();
  const r = await fetch(`https://www.youtube.com/feeds/videos.xml?channel_id=${channelId}`);
  if (!r.ok) throw new Error(`YouTube respondió ${r.status}`);
  const videos = parsearFeed(await r.text());

  let anterior = null;
  try { anterior = JSON.parse(await readFile(SALIDA, 'utf8')); } catch {}
  // Si el feed vino vacío por un error temporal, no borra lo que ya había.
  if (!videos.length && anterior?.videos?.length) {
    console.log('Feed vacío: mantengo los videos anteriores.');
    return;
  }
  // Si los videos no cambiaron, no toca el archivo (así no se publica nada innecesario).
  const firma = (vs) => JSON.stringify((vs || []).map((v) => [v.id, v.titulo]));
  if (anterior && firma(anterior.videos) === firma(videos)) {
    console.log('Sin videos nuevos.');
    return;
  }
  const datos = { actualizado: new Date().toISOString(), canal: CONFIG.youtube.handle, channelId, videos };
  await writeFile(SALIDA, JSON.stringify(datos, null, 2) + '\n');
  console.log(`YouTube: ${videos.length} videos guardados.`);
}

if (import.meta.url === `file://${process.argv[1]}`) {
  main().catch((e) => { console.error(e.message); process.exit(1); });
}
