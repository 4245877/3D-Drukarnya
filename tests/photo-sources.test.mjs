import test from 'node:test';
import assert from 'node:assert/strict';
import { isReducedCopy, photoSources } from '../src/utils/photo-sources.mjs';
import { BASE_PATH, SITE_URL } from '../src/data/site.config.mjs';
import { href, toAbsoluteUrl } from '../src/utils/urls.ts';

const folder = 'https://media.printables.com/media/prints/1/images/2_ab';

test('local links and photos keep the site base while external images keep their host', () => {
  assert.equal(href(), BASE_PATH);
  assert.equal(href(''), BASE_PATH);
  assert.equal(href('/'), BASE_PATH);
  assert.equal(href('#order-title'), `${BASE_PATH}#order-title`);
  for (const path of ['images/item.png', '/images/item.png']) {
    assert.equal(href(path), `${BASE_PATH}images/item.png`);
    assert.equal(toAbsoluteUrl(path), `${SITE_URL}images/item.png`);
  }
  const external = `${folder}/item.jpg?size=1&format=webp`;
  assert.equal(toAbsoluteUrl(external), external);
  assert.equal(toAbsoluteUrl(external.slice('https:'.length)), external);
});

test('a Printables original gives way to its light copies everywhere but the zoom', () => {
  const { original, thumb, card, frame } = photoSources(`${folder}/photo.name.jpeg`);
  assert.equal(original, `${folder}/photo.name.jpeg`);
  // The CDN answers HTTP 400 to any size outside its own list.
  const copy = (box) => `${folder}/thumbs/inside/${box}/jpeg/photo.name.webp`;
  assert.equal(thumb, copy('320x240'));
  assert.deepEqual(card, { src: copy('640x480'), large: copy('1280x960') });
  assert.deepEqual(frame, { src: copy('1280x960'), large: copy('1920x1440') });
});
test('photos that are already light keep their single URL', () => {
  for (const url of [
    'https://makerworld.bblmw.com/makerworld/model/1/design/a.jpg?x-oss-process=image/resize,w_1000/format,webp',
    '/3D-Drukarnya/images/products/p42/preview.png',
  ]) {
    const single = { src: url, large: url };
    assert.deepEqual(photoSources(url), { original: url, thumb: url, card: single, frame: single });
  }
});
test('a MakerWorld animation is small in the strip and full in the frame', () => {
  const url = 'https://makerworld.bblmw.com/makerworld/model/1/design/a.gif?x-oss-process=image/resize,w_1000/format,webp';
  const { thumb, frame } = photoSources(url);
  assert.equal(thumb, url.replace('w_1000', 'w_200'));
  assert.equal(frame.src, url);
});
test('only a copy that reaches the edge of its box may stand for a larger photo', () => {
  const { src, large } = photoSources(`${folder}/photo.jpg`).frame;
  // Real copies: P40, the portrait P39, P31 (its original is no larger), P49.
  for (const [url, naturalWidth, naturalHeight, reduced] of [
    [src, 1280, 851, true], [src, 540, 960, true], [src, 1280, 721, true], [src, 800, 600, false],
    [large, 1920, 1277, true], [large, 1280, 721, false],
    ['https://makerworld.bblmw.com/a.jpg?x-oss-process=image/resize,w_1000/format,webp', 1000, 750, false],
  ]) {
    assert.equal(isReducedCopy(url, { naturalWidth, naturalHeight }), reduced, `${naturalWidth}×${naturalHeight} ${url}`);
  }
});
