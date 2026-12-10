/// <reference types="jest" />

import { toImageProcessorUrl } from '../imageProcessorUrl.js';

const REQUEST_ORIGIN = 'http://request.test';
const originalEnv = { ...process.env };

beforeEach(() => {
  process.env.BASE_URL = 'https://app.test';
  process.env.INTERNAL_URL = 'http://app:3000';
});

afterAll(() => {
  process.env = originalEnv;
});

test('sends the app’s own images through INTERNAL_URL', () => {
  const expected = 'http://app:3000/images/parts/1/a.png';
  expect(toImageProcessorUrl('/images/parts/1/a.png', REQUEST_ORIGIN)).toBe(expected);
  expect(toImageProcessorUrl('https://app.test/images/parts/1/a.png', REQUEST_ORIGIN)).toBe(
    expected,
  );
});

test('keeps the URL of images on other sites', () => {
  const url = 'https://vendor.test/images/tool.png';
  expect(toImageProcessorUrl(url, REQUEST_ORIGIN)).toBe(url);
});

test('falls back to BASE_URL, then the request origin', () => {
  delete process.env.INTERNAL_URL;
  expect(toImageProcessorUrl('/images/a.png', REQUEST_ORIGIN)).toBe(
    'https://app.test/images/a.png',
  );

  delete process.env.BASE_URL;
  expect(toImageProcessorUrl('/images/a.png', REQUEST_ORIGIN)).toBe(
    'http://request.test/images/a.png',
  );
});
