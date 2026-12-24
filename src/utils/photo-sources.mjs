// Which file an <img> loads for a catalog photo.
//
// Product JSON keeps the author's full-size file. Links (zoom, no JavaScript)
// and metadata use it as is; pages show the lighter copies the photo's own
// source publishes. Only sizes confirmed by that source are listed here.
// Shared by the components and the gallery script. scripts/check-build.mjs has
// a list of its own of what an <img> may load; a new source belongs in both.

/**
 * Printables stores a photo as <folder>/<name>.<ext> and serves WebP copies from
 * <folder>/thumbs/inside/<box>/<ext>/<name>.webp. The boxes are a closed list
 * (any other is refused with HTTP 400); a copy is fitted inside its box and is
 * never cropped.
 */
const PRINTABLES_PHOTO = /^(https:\/\/media\.printables\.com\/media\/prints\/.+)\/([^/]+)\.(jpg|jpeg|png)$/;
const PRINTABLES_COPY = /^https:\/\/media\.printables\.com\/media\/prints\/.+\/thumbs\/inside\/(\d+)x(\d+)\//;

/**
 * MakerWorld links are already resized to 1000px, which is light for a photo
 * and megabytes for an animation. The strip of thumbnails shows a narrower one.
 */
const MAKERWORLD_ANIMATION = /^(https:\/\/makerworld\.bblmw\.com\/.+\.gif\?x-oss-process=image\/resize,w_)1000(\/format,webp)$/;

/**
 * Screens whose photo frames need the larger of two copies, for <picture>.
 * There are no w descriptors because the width of a copy is unknown here: a
 * portrait is narrower than its box. Boxes and frames are both 4:3, so what
 * suits the frame suits a photo of any proportions.
 *
 * Phones do well with the smaller copy. From there up to the full 1280px layout
 * the frames are at their largest (card 550px, gallery 930px); in that layout
 * they settle at 300px and 640px, and only screens denser than 2x need more.
 */
export const LARGE_COPY =
  '(min-width: 481px) and (max-width: 1279px) and (min-resolution: 2dppx), (min-width: 1280px) and (min-resolution: 2.5dppx)';

/**
 * @typedef {{ src: string, large: string }} PhotoCopies
 *   `large` replaces `src` on the screens of LARGE_COPY.
 */

/**
 * @param {string} original Full-size URL or local path from the product data.
 * @returns {{ original: string, thumb: string, card: PhotoCopies, frame: PhotoCopies }}
 *   `thumb` — gallery strip and blurred backdrop, `card` — catalog card,
 *   `frame` — main gallery photo. All equal the original when it is light.
 */
export function photoSources(original) {
  const animation = MAKERWORLD_ANIMATION.exec(original);
  const thumb = animation ? `${animation[1]}200${animation[2]}` : original;

  const photo = PRINTABLES_PHOTO.exec(original);
  if (!photo) {
    const single = { src: original, large: original };
    return { original, thumb, card: single, frame: single };
  }

  const [, folder, name, ext] = photo;
  /** @param {number} width */
  const copy = (width) => `${folder}/thumbs/inside/${width}x${width * 0.75}/${ext}/${name}.webp`;
  return {
    original,
    thumb: copy(320),
    card: { src: copy(640), large: copy(1280) },
    frame: { src: copy(1280), large: copy(1920) },
  };
}

/**
 * Whether a loaded file is a copy of a photo that may be larger. A copy that
 * reaches no edge of its box has exactly the size of the original.
 * @param {string} url
 * @param {{ naturalWidth: number, naturalHeight: number }} size
 */
export function isReducedCopy(url, { naturalWidth, naturalHeight }) {
  const box = PRINTABLES_COPY.exec(url);
  return box !== null && (naturalWidth >= Number(box[1]) || naturalHeight >= Number(box[2]));
}
