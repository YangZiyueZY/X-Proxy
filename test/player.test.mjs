/**
 * 自研视频播放器：标记、固定画幅、懒加载与脚本注入测试。
 * 运行：node --test test/player.test.mjs
 */

import { test } from 'node:test';
import assert from 'node:assert/strict';

import { renderMedia } from '../src/pages/tweet.js';
import { renderStatusPage, renderUserPage } from '../src/pages/index.js';
import { CSS } from '../src/pages/layout.js';
import { renderPlayerScript } from '../src/pages/client.js';
import { tweetOnePhoto, tweetVideoSensitive, userPage } from '../src/pages/_fixtures.mjs';

const video = {
  type: 'video',
  src: '/media/video.twimg.com/amplify_video/1/vid/avc1/720x1308/720.mp4?tag=29',
  original: '/media/video.twimg.com/amplify_video/1/vid/avc1/1408x2560/high.mp4?tag=29',
  poster: '/media/pbs.twimg.com/amplify_video_thumb/1/img/poster.jpg',
  width: 1408,
  height: 2560,
  alt: '测试视频',
};

test('renderMedia(video)：使用自研播放器、禁预加载且无原生 controls', () => {
  const html = renderMedia([video], { lang: 'zh' });
  assert.match(html, /class="xp-player/);
  assert.match(html, /data-xp-player/);
  assert.match(html, /data-src="\/media\/video\.twimg\.com/);
  assert.match(html, /data-original="\/media\/video\.twimg\.com\/amplify_video\/1\/vid\/avc1\/1408x2560/);
  assert.match(html, /preload="none"/);
  assert.match(html, /data-xp-big/);
  assert.match(html, /class="xp-player-controls"/);
  assert.match(html, /xp-player-poster/);
  assert.match(html, /loading="lazy"/);
  assert.match(html, /aria-label="视频播放器：测试视频"/);
  assert.doesNotMatch(html, /<video[^>]*\scontrols(?:\s|>)/);
});

test('renderMedia(gif)：循环播放标记，不显示静音按钮', () => {
  const html = renderMedia([Object.assign({}, video, { type: 'gif', alt: '动图' })], { lang: 'zh' });
  assert.match(html, /xp-player--gif/);
  assert.match(html, /data-loop="1"/);
  assert.doesNotMatch(html, /data-xp-mute/);
  assert.match(html, /aria-label="GIF播放器：动图"/);
});

test('无 poster 的视频仍使用统一播放器占位', () => {
  const html = renderMedia([Object.assign({}, video, { poster: null })], { lang: 'zh' });
  assert.match(html, /xp-player-poster--empty/);
  assert.match(html, /打开原视频/);
});

test('播放器 CSS：统一 4:5 舞台、离屏优化与自定义控件', () => {
  assert.match(CSS, /\.xp-player\{[^}]*aspect-ratio:4\/5/);
  assert.match(CSS, /\.xp-player-video\{[^}]*object-fit:contain/);
  assert.match(CSS, /\.tweet--list,\.tweet--reply\{content-visibility:auto/);
  assert.match(CSS, /\.xp-player-controls\{/);
  assert.match(CSS, /\.xp-player-error\{/);
  assert.match(CSS, /\.xp-player\.is-fullscreen\{/);
});

test('播放器脚本：懒加载、最多保留 2 个源、离屏释放与单播放', () => {
  const script = renderPlayerScript('zh');
  assert.match(script, /var MAX_LOADED = 2;/);
  assert.match(script, /var RELEASE_DELAY = 15000;/);
  assert.match(script, /IntersectionObserver/);
  assert.match(script, /video\.src = p\.src/);
  assert.match(script, /preload = "none"/);
  assert.match(script, /function pauseOthers/);
  assert.match(script, /function releasePlayer/);
  assert.match(script, /requestFullscreen/);
  assert.match(script, /"play":"播放"/);
  assert.match(script, /"fullscreen":"全屏"/);
});

test('播放器脚本只在含视频/播放器的页面注入', () => {
  const videoPage = renderStatusPage({ tweet: tweetVideoSensitive, replies: [], showSensitive: true });
  assert.match(videoPage, /MAX_LOADED/);
  const photoPage = renderStatusPage({ tweet: tweetOnePhoto, replies: [] });
  assert.doesNotMatch(photoPage, /MAX_LOADED/);
  const userWithVideo = renderUserPage({
    user: userPage.user,
    tweets: [tweetOnePhoto, tweetVideoSensitive],
    showSensitive: true,
  });
  assert.match(userWithVideo, /MAX_LOADED/);
});
