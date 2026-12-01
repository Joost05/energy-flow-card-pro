import assert from 'node:assert/strict';
import { test } from 'node:test';
import { estimateWidth, fitText } from '../src/helpers/textFit';

test('names are shortened by width, not by character count', () => {
  assert.equal(fitText('AD', 66, 12), 'AD');
  for (const name of ['Wohnzimmer Licht Wand', 'Waschmaschine', 'WWWWWWWWWWWW', 'Küche (Steckdosen)']) {
    const fitted = fitText(name, 66, 12);
    assert.ok(fitted.endsWith('…'), name);
    assert.ok(estimateWidth(fitted, 12) <= 66, `${fitted} is too wide`);
  }
  // Narrow letters leave room for more of them than wide ones.
  assert.ok(fitText('iiiiiiiiiiiiiiiiiiiiiiiiiiiiii', 66, 12).length > fitText('mmmmmmmmmmmmmmmmmmmmmmmmmmmmmm', 66, 12).length);
});

test('no space before the ellipsis', () => {
  assert.ok(!/\s…$/.test(fitText('Licht (Küche, Flur)', 40, 12)));
});
