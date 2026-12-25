/**
 * 敏感内容过滤单元测试：偏好归一化、列表过滤、单帖清理与页面渲染。
 * 不访问上游网络；运行：node --test test/sensitive.test.mjs
 */

import { test } from 'node:test';
import assert from 'node:assert/strict';

import { normalizeSensitiveMode, readPrefs } from '../src/prefs.js';
import {
  tweetIsSensitive,
  filterTweets,
  redactSensitiveTweet,
  redactSingleTweet,
} from '../src/sensitive.js';
import { renderSearchPage, renderStatusPage, renderUserPage } from '../src/pages/index.js';
import { renderQuoted, renderTweetList } from '../src/pages/tweet.js';
import {
  searchPage,
  statusPageSensitive,
  tweetOnePhoto,
  tweetVideoSensitive,
  userPage,
} from '../src/pages/_fixtures.mjs';

const normalTweet = Object.assign({}, tweetOnePhoto, {
  id: 'normal-1',
  text: '这是一条正常帖子',
  sensitive: false,
});
const sensitiveTweet = Object.assign({}, tweetVideoSensitive, {
  id: 'sensitive-1',
  text: '这是一条敏感帖子',
  sensitive: true,
});

test('normalizeSensitiveMode：默认隐藏，支持常见真假值', () => {
  assert.equal(normalizeSensitiveMode(undefined), 'hide');
  assert.equal(normalizeSensitiveMode(''), 'hide');
  assert.equal(normalizeSensitiveMode('hide'), 'hide');
  assert.equal(normalizeSensitiveMode('show'), 'show');
  assert.equal(normalizeSensitiveMode('1'), 'show');
  assert.equal(normalizeSensitiveMode('true'), 'show');
  assert.equal(normalizeSensitiveMode('0'), 'hide');
  assert.equal(normalizeSensitiveMode('no'), 'hide');
  assert.equal(normalizeSensitiveMode('bogus', 'show'), 'show');
  assert.equal(normalizeSensitiveMode('bogus', 'hide'), 'hide');
});

test('readPrefs：区分未设置与显式 hide/show', () => {
  const none = readPrefs(new Request('https://example.com/', { headers: { cookie: 'xp_ui=en' } }));
  assert.equal(none.ui, 'en');
  assert.equal(none.sensitive, 'hide');
  assert.equal(none.sensitiveSet, false);

  const hide = readPrefs(new Request('https://example.com/', { headers: { cookie: 'xp_sensitive=hide' } }));
  assert.equal(hide.sensitive, 'hide');
  assert.equal(hide.sensitiveSet, true);

  const show = readPrefs(new Request('https://example.com/', { headers: { cookie: 'xp_sensitive=show' } }));
  assert.equal(show.sensitive, 'show');
  assert.equal(show.sensitiveSet, true);
});

test('filterTweets：hide 移除敏感帖子，show 全部保留', () => {
  const list = [normalTweet, sensitiveTweet];
  assert.equal(tweetIsSensitive(normalTweet), false);
  assert.equal(tweetIsSensitive(sensitiveTweet), true);

  const hidden = filterTweets(list, false);
  assert.equal(hidden.hidden, 1);
  assert.deepEqual(hidden.tweets.map((tweet) => tweet.id), ['normal-1']);

  const shown = filterTweets(list, true);
  assert.equal(shown.hidden, 0);
  assert.equal(shown.tweets.length, 2);
});

test('redactSensitiveTweet：清空正文、媒体与引用后保留元数据', () => {
  const source = Object.assign({}, sensitiveTweet, {
    quoted: normalTweet,
  });
  const redacted = redactSensitiveTweet(source, false);
  assert.equal(redacted.sensitive, true);
  assert.equal(redacted.filtered, true);
  assert.equal(redacted.filterReason, 'sensitive');
  assert.equal(redacted.text, '');
  assert.deepEqual(redacted.media, []);
  assert.equal(redacted.quoted, null);
  assert.equal(redacted.author.screenName, source.author.screenName);
  assert.equal(source.text, '这是一条敏感帖子', '不应修改原对象');

  const single = redactSingleTweet(source, false);
  assert.equal(single.hidden, 1);
  assert.equal(single.tweet.filtered, true);

  const shown = redactSingleTweet(source, true);
  assert.equal(shown.hidden, 0);
  assert.equal(shown.tweet.text, '这是一条敏感帖子');
});

test('引用帖：hide 时只显示隐藏提示，不泄漏正文与媒体', () => {
  const html = renderQuoted(sensitiveTweet, { showSensitive: false, settingsHref: '/settings?sensitive=show' });
  assert.match(html, /tweet-quoted--filtered/);
  assert.match(html, /sensitive-filter-title/);
  assert.doesNotMatch(html, /这是一条敏感帖子/);
  assert.doesNotMatch(html, /video\.twimg\.com/);

  const shown = renderQuoted(sensitiveTweet, { showSensitive: true });
  assert.match(shown, /这是一条敏感帖子/);
  assert.doesNotMatch(shown, /tweet-quoted--filtered/);
});

test('renderTweetList：hide 时敏感帖子完全不进入 HTML', () => {
  const hidden = renderTweetList([normalTweet, sensitiveTweet], { showSensitive: false });
  assert.match(hidden, /normal-1/);
  assert.doesNotMatch(hidden, /sensitive-1/);
  assert.doesNotMatch(hidden, /这是一条敏感帖子/);

  const shown = renderTweetList([normalTweet, sensitiveTweet], { showSensitive: true });
  assert.match(shown, /sensitive-1/);
  assert.match(shown, /这是一条敏感帖子/);
});

test('帖子详情页：hide 只渲染占位，show 正常渲染且不模糊', () => {
  const hidden = renderStatusPage({
    tweet: statusPageSensitive.tweet,
    replies: [],
    showSensitive: false,
    selfPath: '/status/2124455279358247003',
  });
  assert.match(hidden, /class="tweet tweet--detail sensitive filtered"/);
  assert.match(hidden, /class="sensitive-filter"/);
  assert.doesNotMatch(hidden, /这段 30 秒的延时/);
  assert.doesNotMatch(hidden, /video\.twimg\.com/);
  assert.match(hidden, /\/settings\?ui=zh&amp;tr=zh&amp;sensitive=show&amp;back=%2Fstatus%2F2124455279358247003/);
  assert.doesNotMatch(hidden, /data-reveal/);

  const shown = renderStatusPage({
    tweet: statusPageSensitive.tweet,
    replies: [],
    showSensitive: true,
  });
  assert.match(shown, /这段 30 秒的延时/);
  assert.match(shown, /<video/);
  assert.match(shown, /sensitive-badge/);
  assert.doesNotMatch(shown, /class="sensitive-filter"/);
});

test('用户主页与搜索页：隐藏敏感帖子并提示隐藏数量', () => {
  const userHtml = renderUserPage({
    user: userPage.user,
    tweets: [normalTweet, sensitiveTweet],
    showSensitive: false,
    selfPath: '/u/demo',
  });
  assert.match(userHtml, /normal-1/);
  assert.doesNotMatch(userHtml, /sensitive-1/);
  assert.doesNotMatch(userHtml, /这是一条敏感帖子/);
  assert.match(userHtml, /已隐藏 1 条敏感内容/);
  assert.match(userHtml, /显示敏感内容/);

  const searchHtml = renderSearchPage({
    query: '原神',
    product: 'Latest',
    tweets: [normalTweet, sensitiveTweet],
    cursor: null,
    showSensitive: false,
    selfPath: '/search?q=原神',
  });
  assert.match(searchHtml, /normal-1/);
  assert.doesNotMatch(searchHtml, /sensitive-1/);
  assert.match(searchHtml, /已隐藏 1 条敏感内容/);

  const shownHtml = renderSearchPage({
    query: '原神',
    product: 'Latest',
    tweets: [normalTweet, sensitiveTweet],
    cursor: null,
    showSensitive: true,
  });
  assert.match(shownHtml, /sensitive-1/);
  assert.match(shownHtml, /这是一条敏感帖子/);
  assert.doesNotMatch(shownHtml, /已隐藏/);
});
