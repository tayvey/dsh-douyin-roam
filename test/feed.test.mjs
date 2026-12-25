import { strict as assert } from 'node:assert'
import test from 'node:test'
import { decodeFeed } from '../lib/model.js'
import { defaults, feedShareChoices, feedWindow } from '../lib/shared.js'
import { initial, schema } from '../lib/state.js'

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
