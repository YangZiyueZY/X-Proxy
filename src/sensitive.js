/**
 * 敏感内容过滤的共享规则（页面与 API 共用）。
 *
 * 判断依据：X 数据中的 Tweet.sensitive（来自 possibly_sensitive）。
 * 过滤策略：hide 时列表移除敏感帖子，单帖/引用帖只保留作者、时间、统计等元数据，
 * 清空正文、媒体与引用内容，并标记 filtered=true；show 时原样返回。
 */

export function tweetIsSensitive(tweet) {
  return Boolean(tweet && typeof tweet === 'object' && tweet.sensitive === true);
}

/**
 * 过滤列表中的敏感帖子。
 * @param {object[]} tweets
 * @param {boolean} showSensitive
 * @returns {{tweets: object[], hidden: number}} hidden 为被移除的顶层敏感帖子数
 */
export function filterTweets(tweets, showSensitive) {
  const list = Array.isArray(tweets) ? tweets.filter(Boolean) : [];
  if (showSensitive) return { tweets: list, hidden: 0 };
  const kept = [];
  let hidden = 0;
  for (const tweet of list) {
    if (tweetIsSensitive(tweet)) {
      hidden += 1;
      continue;
    }
    kept.push(redactSensitiveTweet(tweet, false));
  }
  return { tweets: kept, hidden };
}

/**
 * 递归清理一条帖子：敏感帖子清空内容，敏感引用帖保留元数据但清空内容。
 * 不修改原对象。
 */
export function redactSensitiveTweet(tweet, showSensitive) {
  if (!tweet || typeof tweet !== 'object') return tweet;
  if (showSensitive) return tweet;

  if (tweetIsSensitive(tweet)) {
    return Object.assign({}, tweet, {
      text: '',
      lang: '',
      media: [],
      quoted: null,
      filtered: true,
      filterReason: 'sensitive',
    });
  }

  if (tweet.quoted && typeof tweet.quoted === 'object') {
    const quoted = redactSensitiveTweet(tweet.quoted, false);
    if (quoted !== tweet.quoted) return Object.assign({}, tweet, { quoted });
  }
  return tweet;
}

/**
 * 单帖 API 用：返回清理后的帖子，并报告顶层主帖是否被隐藏。
 */
export function redactSingleTweet(tweet, showSensitive) {
  if (!tweet || typeof tweet !== 'object') return { tweet: null, hidden: 0 };
  const hidden = !showSensitive && tweetIsSensitive(tweet) ? 1 : 0;
  return { tweet: redactSensitiveTweet(tweet, showSensitive), hidden };
}
