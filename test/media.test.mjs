/**
 * 视频变体选择测试：默认 720p 级别，保留原画下载地址。
 * 运行：node --test test/media.test.mjs
 */

import { test } from 'node:test';
import assert from 'node:assert/strict';

import { pickVideoVariants } from '../src/media.js';
import { normalizeTweet } from '../src/ssr.js';

const variants = [
  { content_type: 'application/x-mpegURL', url: 'https://video.twimg.com/hls.m3u8' },
  { content_type: 'video/mp4', bitrate: 632000, url: 'https://video.twimg.com/low.mp4' },
  { content_type: 'video/mp4', bitrate: 2176000, url: 'https://video.twimg.com/720.mp4' },
  { content_type: 'video/mp4', bitrate: 10368000, url: 'https://video.twimg.com/high.mp4' },
];

test('pickVideoVariants：优先 <=2.5Mbps 的最高 MP4，original 保留最高码率', () => {
  const picked = pickVideoVariants(variants);
  assert.equal(picked.playback.url, 'https://video.twimg.com/720.mp4');
  assert.equal(picked.original.url, 'https://video.twimg.com/high.mp4');
});

test('pickVideoVariants：没有低码率时退回最高码率，空结果安全', () => {
  const highOnly = pickVideoVariants([
    { content_type: 'video/mp4', bitrate: 8000000, url: 'https://video.twimg.com/only.mp4' },
  ]);
  assert.equal(highOnly.playback.url, 'https://video.twimg.com/only.mp4');
  assert.equal(highOnly.original.url, 'https://video.twimg.com/only.mp4');

  assert.deepEqual(pickVideoVariants([]), { playback: null, original: null });
  assert.deepEqual(pickVideoVariants(null), { playback: null, original: null });
  assert.deepEqual(
    pickVideoVariants([{ content_type: 'application/x-mpegURL', url: 'https://video.twimg.com/hls.m3u8' }]),
    { playback: null, original: null },
  );
});

test('normalizeTweet：敏感视频帖子页面使用 720p 变体，original 指向 1408x2560', () => {
  const tweet = normalizeTweet({
    __typename: 'Tweet',
    rest_id: '2133774257616265673',
    core: {
      user_results: {
        result: { legacy: { name: 'DyDy_cos', screen_name: 'DyDycosplay' } },
      },
    },
    legacy: {
      full_text: 'sensitive video',
      created_at: '2026-12-18T04:00:01.000Z',
      extended_entities: {
        media: [
          {
            type: 'video',
            media_url_https: 'https://pbs.twimg.com/amplify_video_thumb/1/img/x.jpg',
            original_info: { width: 1408, height: 2560 },
            video_info: {
              variants: [
                {
                  content_type: 'video/mp4',
                  bitrate: 2176000,
                  url: 'https://video.twimg.com/amplify_video/1/vid/avc1/720x1308/720.mp4?tag=29',
                },
                {
                  content_type: 'video/mp4',
                  bitrate: 10368000,
                  url: 'https://video.twimg.com/amplify_video/1/vid/avc1/1408x2560/high.mp4?tag=29',
                },
              ],
            },
          },
        ],
      },
    },
  });
  assert.equal(tweet.media.length, 1);
  assert.match(tweet.media[0].src, /720x1308\/720\.mp4/);
  assert.match(tweet.media[0].original, /1408x2560\/high\.mp4/);
  assert.equal(tweet.media[0].poster, '/media/pbs.twimg.com/amplify_video_thumb/1/img/x?format=jpg&name=large');
});
