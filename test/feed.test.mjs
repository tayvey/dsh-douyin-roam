import { strict as assert } from 'node:assert'
import test from 'node:test'
import { decodeFeed } from '../lib/model.js'
import { defaults, feedShareChoices, feedWindow } from '../lib/shared.js'
import { initial, schema } from '../lib/state.js'
import { Roam } from '../lib/engine.js'
import { LoginRequired } from '../lib/browser.js'
import { ChatLoading } from '../lib/im.js'
import { setImmediate as settle } from 'node:timers/promises'

test('feed defaults are disabled and a configured window persists', () => {
  const state = schema.parse(initial())
  assert.deepEqual(state.settings.feedWindows, [])
  assert.equal(state.settings.feedDedupDays, 30)
  assert.equal(state.settings.feedLike, true)
  assert.equal(state.settings.feedFavorite, true)
  assert.equal(state.settings.feedComment, false)
  assert.equal('feedShare' in state.settings, false)
  const saved = schema.parse({
    ...state,
    settings: { ...defaults, feedWindows: [{ from: '12:00', to: '14:00' }, { from: '22:00', to: '02:00' }], feedMaxVideos: 20 },
  })
  const at = new Date(2026, 11, 22, 23, 30).valueOf()
  const window = feedWindow(saved.settings.feedWindows, at)
  assert.equal(window?.key, '2026-12-22:22:00-02:00')
  assert.equal(new Date(window.end).getDate(), 23)
  assert.equal(new Date(window.end).getHours(), 2)
  const afternoon = new Date(2026, 11, 22, 13).valueOf()
  assert.match(feedWindow(saved.settings.feedWindows, afternoon)?.key ?? '', /12:00-14:00$/)
  assert.equal(feedWindow(saved.settings.feedWindows, new Date(2026, 11, 22, 15).valueOf()), undefined)
  const { feedWindows: _feedWindows, ...oldSettings } = defaults
  const legacy = schema.parse({
    ...initial(),
    friends: [{ id: 'friend-123', name: '好友', enabled: true, until: 0 }],
    settings: { ...oldSettings, feedFrom: '12:00', feedTo: '14:00', feedShare: true },
  })
  assert.deepEqual(legacy.settings.feedWindows, [{ from: '12:00', to: '14:00' }])
  assert.equal('feedShare' in legacy.settings, false)
  assert.equal(legacy.friends[0].enabled, true)
  assert.equal(legacy.friends[0].shareEnabled, false)
})

test('feed model output is strict, bounds share targets, and rejects unsafe comments', () => {
  const candidates = [{ id: 'friend-a', name: '甲' }, { id: 'group:123456', name: '群' }]
  assert.deepEqual(
    decodeFeed(
      JSON.stringify({ summary: '一段雪地驾驶游戏画面', like: true, favorite: false, comment: '看起来很刺激', shareTargets: [1, 2, 3, 2] }),
      candidates,
    ),
    { summary: '一段雪地驾驶游戏画面', like: true, favorite: false, comment: '看起来很刺激', shareTargets: [1, 2] },
  )
  assert.throws(
    () => decodeFeed(JSON.stringify({ summary: '作品', like: false, favorite: false, comment: '验证码123', shareTargets: [] }), candidates),
    /安全|可用/,
  )
})

test('only contacts with an explicit sharing permission become feed share candidates', () => {
  const contacts = [
    { id: 'friend-a', name: '好友甲', enabled: true, until: 0, shareEnabled: false },
    { id: 'friend-b', name: '好友乙', enabled: false, until: 0, shareEnabled: true },
    { id: 'group:123456', name: '群聊', enabled: true, until: 0, shareEnabled: true },
  ]
  assert.deepEqual(feedShareChoices(contacts).map((item) => item.id), ['friend-b', 'group:123456'])
})

test('feed verification pauses only the feed and advertisements skip model processing', async () => {
  let now = new Date(2026, 11, 25, 13).valueOf()
  let open = false
  let reads = 0
  let next = 0
  let feedCloses = 0
  const logs = []
  const state = {
    ...initial(),
    account: 'owner',
    accountName: '账号',
    roaming: true,
    settings: { ...defaults, workspace: 'work', provider: 'provider', model: 'model', feedWindows: [{ from: '12:00', to: '14:00' }] },
  }
  let feedItem = 0
  const browser = {
    open: async () => {
      open = true
    },
    close: async () => {
      open = false
    },
    alive: () => open,
    hasSession: async () => true,
    identity: async () => ({ kind: 'ready', id: 'owner', label: '账号' }),
    release: async () => {},
    feedRead: async () => {
      reads++
      if (reads === 1) throw new LoginRequired('verify')
      if (reads === 4) throw new ChatLoading('推荐流尚未加载出作品')
      if (reads === 5) throw new LoginRequired('login')
      if (reads === 6) throw new TypeError('读取失败 https://www.douyin.com/video/1234567890123456789')
      feedItem++
      return feedItem === 1 ? { id: 'ad-1', advertisement: true } : { id: 'live-1', livestream: true }
    },
    feedNext: async () => {
      next++
    },
    closeFeedTab: async () => {
      feedCloses++
    },
    feedAction: async () => ({ status: 'skipped' }),
    groups: async () => ({ items: [], partial: false }),
    mutuals: async () => ({ items: [], partial: false }),
    inspect: async () => '好友',
    read: async () => [],
    media: async () => undefined,
    send: async () => false,
    reopenIfEmpty: async () => false,
    erase: async () => {},
  }
  const models = { check: async () => {}, contextWindow: async () => 8192 }
  const runLog = { append: (entry) => logs.push(entry), flush: async () => {} }
  let saved = state
  const engine = new Roam(state, async (value) => (saved = value), browser, models, () => now, undefined, runLog)
  await engine.control('connect')
  await engine.control('start')
  await engine.tick()
  await settle()
  assert.equal(engine.view().phase, 'running')
  assert.equal(engine.view().feed.running, false)
  assert.match(engine.view().feed.lastError, /验证/)
  assert.equal(logs.findLast((entry) => entry.category === 'feed')?.details?.cause, 'verify')
  now += 30000
  await engine.tick()
  await settle()
  assert.equal(engine.view().phase, 'running')
  assert.equal(reads, 2)
  assert.equal(next, 1)
  assert.equal(saved.feed.recent[0].summary, '广告，已跳过')
  assert.equal(saved.feed.sessionCount, 1)
  now += 1
  await engine.tick()
  await settle()
  assert.equal(next, 2)
  assert.equal(saved.feed.recent[0].summary, '直播，已跳过')
  assert.equal(saved.feed.sessionCount, 2)
  now += 1
  await engine.tick()
  await settle()
  assert.equal(
    logs.findLast((entry) => entry.category === 'feed')?.details?.failure,
    '推荐流尚未加载出作品',
  )
  assert.equal(feedCloses, 1)
  now += 30000
  await engine.tick()
  await settle()
  assert.match(engine.view().feed.lastError, /登录状态暂未确认/)
  assert.doesNotMatch(engine.view().feed.lastError, /需要验证/)
  assert.equal(logs.findLast((entry) => entry.category === 'feed')?.details?.cause, 'login')
  now += 30000
  await engine.tick()
  await settle()
  const unexpected = logs.findLast((entry) => entry.category === 'feed')
  assert.equal(unexpected?.message, '推荐流处理失败，将继续复查。')
  assert.equal(unexpected?.details?.errorType, 'TypeError')
  assert.equal(unexpected?.details?.error, '读取失败 [链接]')
  await engine.stopFeed()
  assert.equal(feedCloses, 2)
  await engine.dispose()
})

test('feed cards may be skipped for live sessions before model input', async () => {
  const state = schema.parse({
    ...initial(),
    account: 'owner',
    roaming: true,
    settings: { ...defaults, workspace: 'work', provider: 'provider', model: 'model', feedWindows: [{ from: '12:00', to: '14:00' }] },
  })
  assert.equal(state.feed.sessionCount, 0)
  assert.equal(feedShareChoices([{ id: 'friend-a', name: '好友', enabled: true, until: 0, shareEnabled: false }]).length, 0)
})
