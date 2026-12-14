/**
 * src/pages/_fixtures.mjs
 * CONTRACT.md 数据结构的完整样例（1/2/3/4 张图、视频、引用、敏感、空数据）。
 * 纯数据模块、无副作用，供 _preview.mjs 与集成测试复用。
 */

const NOW = Date.now();
const ago = (hours) => new Date(NOW - hours * 3600 * 1000).toISOString();


/* ============================== 样例数据 ============================== */
export const quotedTweet = {
  id: "2124400000000000123",
  url: "https://x.com/designnotes/status/2124400000000000123",
  createdAt: ago(9),
  text: "被引用的那一条：设计令牌终于统一了，卡片圆角 16px、细边框、无阴影。",
  lang: "zh",
  author: {
    name: "Design Notes",
    screenName: "designnotes",
    avatar: "/media/pbs.twimg.com/profile_images/1700000001/notes_400x400.jpg",
    verified: false,
  },
  stats: null,
  media: [],
  quoted: null,
  replyTo: null,
  sensitive: false,
};

// 1 张图 + 引用 + 回复对象 + 认证作者
export const tweetOnePhoto = {
  id: "2124455279358247136",
  url: "https://x.com/ItsMell326821/status/2124455279358247136",
  createdAt: ago(3.2),
  text: "凌晨三点的城市\n路灯把雨照成金色。#摄影 顺手贴一下原片 https://example.com/gallery/42?from=timeline&via=share 。",
  lang: "zh",
  author: {
    name: "Douyin cos",
    screenName: "ItsMell326821",
    avatar: "/media/pbs.twimg.com/profile_images/1700000000/TkqBcOQ8_400x400.jpg",
    verified: true,
  },
  stats: { replies: 3, reposts: 12, likes: 2150, views: "12.3K" },
  media: [
    {
      type: "photo",
      src: "/media/pbs.twimg.com/media/HXuUxrmakAAW0PQ?format=jpg&name=large",
      poster: null,
      width: 1200,
      height: 1600,
      alt: "夜色中的街角，雨水反射着路灯",
    },
  ],
  quoted: quotedTweet,
  replyTo: { screenName: "nightwalk", id: "2124400000000000000" },
  sensitive: false,
};

// 2 张图
export const tweetTwoPhotos = {
  id: "2124455279358247001",
  url: "https://x.com/ItsMell326821/status/2124455279358247001",
  createdAt: ago(20),
  text: "同一卷胶片的两张，选不出来就都发。",
  lang: "zh",
  author: {
    name: "Douyin cos",
    screenName: "ItsMell326821",
    avatar: "/media/pbs.twimg.com/profile_images/1700000000/TkqBcOQ8_400x400.jpg",
    verified: true,
  },
  stats: { replies: 0, reposts: 5, likes: 88, views: 3204 },
  media: [
    {
      type: "photo",
      src: "/media/pbs.twimg.com/media/HXuUxrmakAAW0PR?format=jpg&name=large",
      poster: null,
      width: 1600,
      height: 1067,
      alt: "雨夜街道",
    },
    {
      type: "photo",
      src: "/media/pbs.twimg.com/media/HXuUxrmakAAW0PS?format=jpg&name=large",
      poster: null,
      width: 1067,
      height: 1600,
      alt: "便利店门口",
    },
  ],
  quoted: null,
  replyTo: null,
  sensitive: false,
};

// 4 张图 + 空头像 + stats 为 null + @提及/#话题
export const tweetFourPhotos = {
  id: "2124455279358247002",
  url: "https://x.com/ItsMell326821/status/2124455279358247002",
  createdAt: ago(30),
  text: "和 @nightwalk 一起扫街的四张。#胶片 #上海",
  lang: "zh",
  author: {
    name: "夜行观察",
    screenName: "nightwalker_sh",
    avatar: "",
    verified: false,
  },
  stats: null,
  media: [0, 1, 2, 3].map((index) => ({
    type: "photo",
    src: "/media/pbs.twimg.com/media/HXuUxrmakAAW0P" + index + "?format=jpg&name=large",
    poster: null,
    width: index % 2 === 0 ? 1200 : 900,
    height: index % 2 === 0 ? 900 : 1200,
    alt: "街头速写 " + (index + 1),
  })),
  quoted: null,
  replyTo: null,
  sensitive: false,
};

// 视频 + 敏感内容
export const tweetVideoSensitive = {
  id: "2124455279358247003",
  url: "https://x.com/ItsMell326821/status/2124455279358247003",
  createdAt: ago(2),
  text: "这段 30 秒的延时，值得开声音（内容可能敏感，默认模糊）。",
  lang: "zh",
  author: {
    name: "Douyin cos",
    screenName: "ItsMell326821",
    avatar: "/media/pbs.twimg.com/profile_images/1700000000/TkqBcOQ8_400x400.jpg",
    verified: true,
  },
  stats: { replies: 8, reposts: 44, likes: 1203, views: "88.1K" },
  media: [
    {
      type: "video",
      src: "/media/video.twimg.com/ext_tw_video/1700000000000/pu/vid/1280x720/abc.mp4",
      poster: "/media/pbs.twimg.com/ext_tw_video_thumb/1700000000000/pu/img/poster.jpg",
      width: 1280,
      height: 720,
      alt: "雨夜延时",
    },
  ],
  quoted: null,
  replyTo: null,
  sensitive: true,
};

// 极端：空作者、空正文、无媒体、null stats、无时间
export const tweetEdgeCase = {
  id: "1",
  url: "",
  createdAt: null,
  text: "",
  lang: "",
  author: {},
  stats: null,
  media: [],
  quoted: null,
  replyTo: null,
  sensitive: false,
};

// 日文帖（用于验证 lang='ja' → 翻译目标 ja 时前端跳过、以及「译自 日语」来源）
export const tweetJa = {
  id: "2124455279358247004",
  url: "https://x.com/tokyo_night/status/2124455279358247004",
  createdAt: ago(4),
  text: "東京の夜は静かだ。雨上がりの路地が好き。\n#夜景 #写真",
  lang: "ja",
  author: {
    name: "東京の夜",
    screenName: "tokyo_night",
    avatar: "/media/pbs.twimg.com/profile_images/1700000003/tokyo_400x400.jpg",
    verified: false,
  },
  stats: { replies: 2, reposts: 7, likes: 310, views: "4,120" },
  media: [],
  quoted: null,
  replyTo: null,
  sensitive: false,
};

export const replyOne = {
  id: "2124455279358247137",
  url: "https://x.com/nightwalk/status/2124455279358247137",
  createdAt: ago(2),
  text: "这张光太好了，方便问下镜头吗？",
  lang: "zh",
  author: {
    name: "夜行",
    screenName: "nightwalk",
    avatar: "/media/pbs.twimg.com/profile_images/1700000002/night_400x400.jpg",
    verified: false,
  },
  stats: { replies: 1, reposts: 0, likes: 9, views: 120 },
  media: [],
  quoted: null,
  replyTo: { screenName: "ItsMell326821" },
  sensitive: false,
};

export const replyTwo = {
  id: "2124455279358247138",
  url: "https://x.com/photo_tin/status/2124455279358247138",
  createdAt: ago(1),
  text: "35mm 定焦，光圈开到 1.4。#摄影",
  lang: "zh",
  author: {
    name: "Tin",
    screenName: "photo_tin",
    avatar: "",
    verified: true,
  },
  stats: { replies: 0, reposts: 2, likes: 31, views: 2040 },
  media: [],
  quoted: null,
  replyTo: { screenName: "nightwalk" },
  sensitive: false,
};

export const statusPage = {
  tweet: tweetOnePhoto,
  replies: [replyOne, replyTwo],
};

export const statusPageNoReplies = { tweet: tweetTwoPhotos, replies: [] };

export const statusPageSensitive = { tweet: tweetVideoSensitive, replies: [replyTwo] };

/** 英文界面样例（UI 全英文，帖子内容仍为原语言） */
export const statusPageEn = Object.assign({}, statusPage, { lang: "en", tr: "en" });

/** 英文界面 + 翻译目标日语（验证「译自 日语」与 data-lang="ja"） */
export const statusPageJa = { tweet: tweetJa, replies: [replyOne], lang: "en", tr: "ja" };

export const userPage = {
  user: {
    id: "1234567890",
    name: "Douyin cos",
    screenName: "ItsMell326821",
    avatar: "/media/pbs.twimg.com/profile_images/1700000000/TkqBcOQ8_400x400.jpg",
    banner: null,
    bio: "夜拍 / 胶片 / 城市观察。\n合作请私信。",
    location: "上海",
    website: "https://example.com/portfolio",
    followers: 12345,
    following: 678,
    verified: true,
    joinedAt: "2024-01-01T00:00:00.000Z",
  },
  tweets: [tweetTwoPhotos, tweetFourPhotos],
};

export const userPageWithBanner = {
  user: Object.assign({}, userPage.user, {
    banner: "/media/pbs.twimg.com/profile_banners/1234567890/1700000000/1500x500.jpg",
  }),
  tweets: [],
};

export const userPageEn = Object.assign({}, userPage, { lang: "en", tr: "en" });

export const searchPage = {
  query: "原神",
  product: "Latest",
  tweets: [tweetFourPhotos, tweetOnePhoto],
  cursor: "DAABCgABGZ123==",
};

export const searchPageTop = {
  query: "原神",
  product: "Top",
  tweets: [tweetOnePhoto],
  cursor: null,
};

export const searchPageEmpty = {
  query: "一个没有结果的关键词",
  product: "Latest",
  tweets: [],
  cursor: null,
};

export const searchPageEn = Object.assign({}, searchPage, { lang: "en", tr: "en" });

/** 全部样例的命名空间导出，便于测试按名取用。 */
export const fixtures = {
  quotedTweet,
  tweetOnePhoto,
  tweetTwoPhotos,
  tweetFourPhotos,
  tweetVideoSensitive,
  tweetEdgeCase,
  tweetJa,
  replyOne,
  replyTwo,
  statusPage,
  statusPageNoReplies,
  statusPageSensitive,
  statusPageEn,
  statusPageJa,
  userPage,
  userPageWithBanner,
  userPageEn,
  searchPage,
  searchPageTop,
  searchPageEmpty,
  searchPageEn,
};
