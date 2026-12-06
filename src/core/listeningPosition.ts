import TrackPlayer, { Event, State } from 'react-native-track-player'
import { getData, saveData } from '@/plugins/storage'
import { getListMusicSync, getListMusics } from '@/utils/listManage'
import playerState from '@/store/player/state'
import { isTempId } from '@/plugins/player/utils'
import { LIST_IDS } from '@/config/constant'
import { log } from '@/utils/log'

interface Position {
  musicId: string | null
}
type Positions = Record<string, Position>
const STORAGE_KEY = 'listening_position_v1'
let positions: Positions = {}
let pendingWrite = Promise.resolve()
const listeners = new Set<() => void>()

export const getListeningPositions = () => positions
export const subscribeListeningPositions = (listener: () => void) => {
  listeners.add(listener)
  return () => { listeners.delete(listener) }
}

const publish = (next: Positions) => {
  positions = next
  for (const listener of listeners) listener()
  // Capture each snapshot and serialize writes so rapid toggles cannot restore stale data.
  pendingWrite = pendingWrite.then(async() => { await saveData(STORAGE_KEY, next) }).catch(error => {
    log.error('Save listening position failed:', String(error))
  })
}

const recordPlaying = async() => {
  const selection = playerState.playMusicInfo
  const { listId, musicInfo, isTempPlay } = selection
  if (!listId || isTempPlay || !musicInfo || !positions[listId]) return
  if (!getListMusicSync(listId).some(music => music.id == musicInfo.id)) return
  if (positions[listId].musicId == musicInfo.id) return
  const entry = positions[listId]
  const index = await TrackPlayer.getCurrentTrack()
  if (index == null) return
  const [track, state] = await Promise.all([TrackPlayer.getTrack(index), TrackPlayer.getState()])
  if (state != State.Playing || typeof track?.id != 'string' || isTempId(track.id)) return
  if (!track.id.startsWith(musicInfo.id + '__//')) return
  if (playerState.playMusicInfo !== selection || positions[listId] !== entry) return
  publish({ ...positions, [listId]: { musicId: musicInfo.id } })
}

const checkPlaying = () => {
  void recordPlaying().catch(error => { log.error('Record listening position failed:', String(error)) })
}

export const setRememberListeningPosition = (listId: string, enabled: boolean) => {
  if (listId == LIST_IDS.TEMP || listId == LIST_IDS.DOWNLOAD) return
  const next = { ...positions }
  if (enabled) next[listId] = next[listId] ?? { musicId: null }
  else delete next[listId]
  publish(next)
  if (enabled) checkPlaying()
}

const removeLists = (ids: string[]) => {
  const next = { ...positions }
  let changed = false
  for (const id of ids) {
    if (!next[id]) continue
    delete next[id]
    changed = true
  }
  if (changed) publish(next)
}

const validateSongs = async(ids: string[]) => {
  for (const id of ids) {
    const position = positions[id]
    if (!position?.musicId) continue
    const list = await getListMusics(id)
    // A newer playback event or toggle wins over this asynchronous validation.
    if (positions[id] !== position || list.some(music => music.id == position.musicId)) continue
    publish({ ...positions, [id]: { musicId: null } })
  }
}

export const initListeningPositions = async() => {
  try {
    const saved = await getData<unknown>(STORAGE_KEY)
    if (saved && typeof saved == 'object' && !Array.isArray(saved)) {
      positions = Object.fromEntries(Object.entries(saved).filter(([id, value]) => {
        return id != LIST_IDS.TEMP && id != LIST_IDS.DOWNLOAD && value && typeof value == 'object' &&
          ('musicId' in value) && (value.musicId === null || typeof value.musicId == 'string')
      }))
      await validateSongs(Object.keys(positions))
    }
  } catch (error) {
    log.error('Load listening position failed:', String(error))
  }
  // Opening a list or restoring a paused player must not count as listening.
  // The app-level play event can be skipped while the cached track ID is loading.
  TrackPlayer.addEventListener(Event.PlaybackState, ({ state }) => {
    if (state == State.Playing) checkPlaying()
  })
  global.app_event.on('myListMusicUpdate', ids => {
    void validateSongs(ids).catch(error => { log.error('Validate listening position failed:', String(error)) })
  })
  global.list_event.on('list_remove', async ids => { removeLists(ids) })
  global.list_event.on('list_data_overwrite', async data => {
    const remaining = new Set<string>([LIST_IDS.DEFAULT, LIST_IDS.LOVE, ...data.userList.map(list => list.id)])
    removeLists(Object.keys(positions).filter(id => !remaining.has(id)))
  })
}
