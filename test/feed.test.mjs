import { strict as assert } from 'node:assert'
import test from 'node:test'
import { decodeFeed } from '../lib/model.js'
import { defaults, feedWindow } from '../lib/shared.js'
import { initial, schema } from '../lib/state.js'

test('feed defaults are disabled and a configured window persists', () => {
  const state = schema.parse(initial())
  assert.equal(state.settings.feedFrom, '')
  assert.equal(state.settings.feedTo, '')
  assert.equal(state.settings.feedDedupDays, 30)
  assert.equal(state.settings.feedLike, true)
  assert.equal(state.settings.feedFavorite, true)
  assert.equal(state.settings.feedComment, false)
  assert.equal(state.settings.feedShare, false)
  const saved = schema.parse({
    ...state,
    settings: { ...defaults, feedFrom: '22:00', feedTo: '02:00', feedMaxVideos: 20 },
  })
  const at = new Date(2026, 11, 22, 23, 30).valueOf()
  const window = feedWindow(saved.settings.feedFrom, saved.settings.feedTo, at)
  assert.equal(window?.key, '2026-12-22')
  assert.equal(new Date(window.end).getDate(), 23)
  assert.equal(new Date(window.end).getHours(), 2)
  assert.equal(feedWindow(saved.settings.feedFrom, saved.settings.feedTo, new Date(2026, 11, 22, 3).valueOf()), undefined)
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
