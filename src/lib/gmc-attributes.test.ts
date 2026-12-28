import assert from 'node:assert/strict';
import test from 'node:test';
import { deriveGoogleProductCategory } from './gmc-attributes';

const categoryFor = (category: string, title: string, gmcCategory?: string) =>
  deriveGoogleProductCategory({
    category,
    title,
    meta: gmcCategory ? { gmc_category: gmcCategory } : undefined,
  });

test('replaces stale Home & Garden metadata with device categories', () => {
  assert.equal(categoryFor('PHONE', 'Nothing Phone 4a Unlocked 5G', 'Home & Garden'), '543514');
  assert.equal(categoryFor('Video Game Consoles', 'PlayStation 5 Pro Console', 'Home & Garden'), '1294');
  assert.equal(categoryFor('Video Game Consoles', 'Nintendo Switch 2 Console', '536'), '1294');
});

test('classifies every non-device group that previously fell back to Home & Garden', () => {
  assert.equal(categoryFor('Log Splitters', 'Champion 34-Ton Gas Log Splitter'), '7030');
  assert.equal(categoryFor('Outdoor Canopies and Gazebos', '11 x 11 ft Pop-Up Gazebo'), '716');
  assert.equal(categoryFor('Grills and Smokers', 'Z Grills Wood Pellet Grill and Smoker'), '2985');
  assert.equal(categoryFor('Outdoor Playsets', 'Woodland Climber II with Slide'), '6271');
  assert.equal(categoryFor('Frozen Drink Makers', 'Ninja SLUSHi Frozen Drink Maker', 'Home & Garden'), '5156');
});

test('keeps a specific category supplied by product metadata', () => {
  assert.equal(categoryFor('Coffee Makers', 'Espresso Machine', '2901'), '2901');
});

test('does not invent Home & Garden for an unknown product', () => {
  assert.equal(categoryFor('Miscellaneous', 'Unclassified Product'), '');
});
