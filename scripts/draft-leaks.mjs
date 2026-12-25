// What a public build may give away about a draft: its address, its article
// number, its name in structured data and the photos that only it has. This reads
// the text of the files: a photo that lies in public/ unused is not noticed.
import { BASE_PATH, SITE_ORIGIN } from '../src/data/site.config.mjs';

/**
 * One photo under any of its addresses: the original, a resized one or a light
 * copy (src/utils/photo-sources.mjs), absolute, local or under the base path.
 * @param {string} address
 */
export function photoId(address) {
  return address.replace(/[?#].*$/, '')
    .replace(SITE_ORIGIN, '').replace(BASE_PATH, '/').replace(/^\/+/, '')
    .replace(/\/thumbs\/inside\/[^/]+\/[^/]+(?=\/[^/]+$)/, '')
    .replace(/\.\w+$/, '');
}

const ADDRESS = /(?:https?:\/\/|\/|images\/)[^\s"'`<>()\\]+/g;
const literal = (text) => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/**
 * @param {string} text A published file; HTML entities and an escaped < are understood.
 * @param {{ sku: string, slug: string, title: string, images: string[] }} draft
 * @param {{ images: string[] }[]} published Their photos are no secret.
 * @returns {string[]} What the file tells about the draft.
 */
export function draftLeaks(text, draft, published) {
  const plain = text.replace(/&(?:amp|#38|#x26);/gi, '&').replace(/&(?:quot|#34|#x22);/gi, '"').replace(/\\u003c/gi, '<');
  const leaks = [];
  if (new RegExp(`products/${literal(draft.slug)}(?![a-z0-9-])`).test(plain)) leaks.push('address');
  // Not a bare "P54": a described device may be called the same.
  if (new RegExp(`(?:артикул\\s+|sku"?\\s*[:=]\\s*")${draft.sku}(?!\\d)`, 'i').test(plain)) leaks.push('article number');
  // JSON may be written in one line or indented.
  if (new RegExp(`"name"\\s*:\\s*${literal(JSON.stringify(draft.title))}`).test(plain)) leaks.push('name');

  const own = new Set(draft.images.map(photoId));
  for (const { images } of published) for (const image of images) own.delete(photoId(image));
  if (own.size > 0) {
    const shown = (plain.match(ADDRESS) ?? []).map((address) => address.replace(/,$/, '')) // A srcset separates with commas.
      .filter((address) => own.has(photoId(address)));
    leaks.push(...new Set(shown.map((address) => `photo ${address}`)));
  }
  return leaks;
}
