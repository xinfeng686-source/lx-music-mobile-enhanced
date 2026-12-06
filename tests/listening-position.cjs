const { test } = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const vm = require('node:vm')
const ts = require('typescript')
const path = require('node:path')
const { EventEmitter } = require('node:events')
const flush = async() => { for (let i = 0; i < 30; i++) await Promise.resolve() }

function setup(saved = null) {
  const app = new EventEmitter()
  const lists = new EventEmitter()
  const native = new EventEmitter()
  let nativeTrack = null
  const songs = { A: [{ id: 'a' }, { id: 'b' }, { id: 'c' }], B: [{ id: 'x' }] }
  const state = { isPlay: false, playMusicInfo: { listId: null, musicInfo: null, isTempPlay: false } }
  const disk = { value: saved, fail: false, writes: 0 }
  const modules = {
    'react-native-track-player': {
      Event: { PlaybackState: 'playbackState' },
      State: { Playing: 'playing' },
      default: {
        addEventListener: (event, callback) => native.on(event, callback),
        getCurrentTrack: async() => nativeTrack ? 0 : null,
        getTrack: async() => nativeTrack,
        getState: async() => state.isPlay ? 'playing' : 'paused',
      },
    },
    '@/plugins/player/utils': { isTempId: id => id.endsWith('//default') },
    '@/plugins/storage': {
      getData: async() => disk.value,
      saveData: async(key, value) => {
        disk.writes++
        await Promise.resolve()
        if (disk.fail) throw Error('disk unavailable')
        disk.value = JSON.parse(JSON.stringify(value))
      },
    },
    '@/utils/listManage': {
      getListMusicSync: id => songs[id] || [],
      getListMusics: async id => songs[id] || [],
    },
    '@/store/player/state': { default: state },
    '@/config/constant': { LIST_IDS: { DEFAULT: 'default', LOVE: 'love', TEMP: 'temp', DOWNLOAD: 'download' } },
    '@/utils/log': { log: { error() {} } },
  }
  const exports = {}
  const source = fs.readFileSync(path.join(__dirname, '../src/core/listeningPosition.ts'), 'utf8')
  vm.runInNewContext(ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 } }).outputText, {
    exports, require: id => modules[id], global: { app_event: app, list_event: lists },
  })
  const play = async(listId, musicId, isTempPlay = false, nativeMusicId = musicId) => {
    state.isPlay = true
    state.playMusicInfo = { listId, musicInfo: { id: musicId }, isTempPlay }
    nativeTrack = { id: nativeMusicId + '__//real-track' }
    native.emit('playbackState', { state: 'playing' })
    await flush()
  }
  return { api: exports, state, songs, disk, modules, app, lists, play }
}

test('default off, independent lists, actual play only, and restart recovery', async() => {
  const h = setup()
  await h.api.initListeningPositions()
  await h.play('A', 'a')
  assert.equal(h.api.getListeningPositions().A, undefined)
  h.state.isPlay = false
  h.api.setRememberListeningPosition('A', true)
  h.api.setRememberListeningPosition('B', true)
  h.state.playMusicInfo.musicInfo.id = 'b'
  h.app.emit('musicToggled') // Selection or paused startup restoration is not listening.
  assert.equal(h.api.getListeningPositions().A.musicId, null)
  await h.play('A', 'c')
  await h.play('B', 'x')
  assert.equal(h.api.getListeningPositions().A.musicId, 'c')
  assert.equal(h.api.getListeningPositions().B.musicId, 'x')
  await h.play('A', 'a', true)
  assert.equal(h.api.getListeningPositions().A.musicId, 'c')
  await flush()
  const restored = setup(h.disk.value)
  await restored.api.initListeningPositions()
  assert.equal(restored.api.getListeningPositions().A.musicId, 'c')
  assert.equal(restored.api.getListeningPositions().B.musicId, 'x')
})

test('disable clears, rapid writes serialize, failed write does not block the next save', async() => {
  const h = setup()
  await h.api.initListeningPositions()
  h.api.setRememberListeningPosition('A', true)
  await h.play('A', 'c')
  h.api.setRememberListeningPosition('A', false)
  await flush()
  assert.equal(h.disk.value.A, undefined)
  h.state.isPlay = false
  h.api.setRememberListeningPosition('A', true)
  assert.equal(h.api.getListeningPositions().A.musicId, null)
  h.disk.fail = true
  await flush()
  h.disk.fail = false
  await h.play('A', 'b')
  await flush()
  assert.equal(h.disk.value.A.musicId, 'b')
})

test('sort preserves song identity; removal clears song and playlist deletion clears switch', async() => {
  const h = setup({ A: { musicId: 'c' }, B: { musicId: 'x' } })
  await h.api.initListeningPositions()
  h.songs.A.reverse()
  h.app.emit('myListMusicUpdate', ['A'])
  await flush()
  assert.equal(h.api.getListeningPositions().A.musicId, 'c')
  h.songs.A = [{ id: 'a' }]
  h.app.emit('myListMusicUpdate', ['A'])
  await flush()
  assert.equal(h.api.getListeningPositions().A.musicId, null)
  h.lists.emit('list_remove', ['B'])
  assert.equal(h.api.getListeningPositions().B, undefined)
  h.lists.emit('list_data_overwrite', { userList: [] })
  assert.equal(h.api.getListeningPositions().A, undefined)
})

test('startup clears stale song IDs and ignores malformed or temporary records', async() => {
  const h = setup({ A: { musicId: 'deleted' }, B: { musicId: 'x' }, bad: { musicId: 123 }, temp: { musicId: 'c' }, download: { musicId: 'c' } })
  await h.api.initListeningPositions()
  assert.equal(h.api.getListeningPositions().A.musicId, null)
  assert.equal(h.api.getListeningPositions().B.musicId, 'x')
  assert.equal(h.api.getListeningPositions().bad, undefined)
  assert.equal(h.api.getListeningPositions().temp, undefined)
  assert.equal(h.api.getListeningPositions().download, undefined)
})

test('a pending list validation cannot erase a newer successful playback', async() => {
  const h = setup({ A: { musicId: 'c' } })
  await h.api.initListeningPositions()
  let resolve
  h.modules['@/utils/listManage'].getListMusics = () => new Promise(done => { resolve = done })
  h.app.emit('myListMusicUpdate', ['A'])
  await h.play('A', 'b')
  resolve([])
  await flush()
  assert.equal(h.api.getListeningPositions().A.musicId, 'b')
})

test('subscribers get changed snapshots and unsubscribing stops updates', async() => {
  const h = setup()
  await h.api.initListeningPositions()
  const initial = h.api.getListeningPositions()
  let changes = 0
  const unsubscribe = h.api.subscribeListeningPositions(() => { changes++ })
  h.api.setRememberListeningPosition('A', true)
  assert.notEqual(h.api.getListeningPositions(), initial)
  assert.equal(changes, 1)
  unsubscribe()
  await h.play('A', 'c')
  assert.equal(changes, 1)
})

test('native playback for the previous song must not bookmark a newly selected song', async() => {
  const h = setup({ A: { musicId: 'a' } })
  await h.api.initListeningPositions()
  await h.play('A', 'c', false, 'a')
  assert.equal(h.api.getListeningPositions().A.musicId, 'a')
  await h.play('A', 'c')
  assert.equal(h.api.getListeningPositions().A.musicId, 'c')
})
