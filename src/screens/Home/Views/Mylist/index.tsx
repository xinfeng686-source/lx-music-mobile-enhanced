import { useEffect, useMemo, useRef } from 'react'
import { PanResponder, View } from 'react-native'
import settingState from '@/store/setting/state'
import MusicList from './MusicList'
import MyList from './MyList'
import { useTheme } from '@/store/theme/hook'
import DrawerLayoutFixed, { type DrawerLayoutFixedType } from '@/components/common/DrawerLayoutFixed'
import { COMPONENT_IDS } from '@/config/constant'
import { scaleSizeW } from '@/utils/pixelRatio'
import type { InitState as CommonState } from '@/store/common/state'

const MAX_WIDTH = scaleSizeW(400)

export default ({ onDrawerVisibleChange }: { onDrawerVisibleChange?: (visible: boolean) => void }) => {
  const drawer = useRef<DrawerLayoutFixedType>(null)
  const theme = useTheme()
  const drawerSwipe = useMemo(() => PanResponder.create({
    onMoveShouldSetPanResponderCapture: (_, { dx, dy }) => Math.abs(dx) > 14 && Math.abs(dx) > Math.abs(dy) * 1.3,
    onPanResponderRelease: (_, { dx, dy }) => {
      if (dx < -32 && Math.abs(dx) > Math.abs(dy)) drawer.current?.closeDrawer()
    },
  }), [])
  // const [width, setWidth] = useState(0)

  useEffect(() => {
    const handleFixDrawer = (id: CommonState['navActiveId']) => {
      if (id == 'nav_love') drawer.current?.fixWidth()
    }
    const changeVisible = (visible: boolean) => {
      if (visible) {
        onDrawerVisibleChange?.(true)
        requestAnimationFrame(() => {
          drawer.current?.openDrawer()
        })
      } else {
        drawer.current?.closeDrawer()
      }
    }

    // setWidth(getWindowSise().width * 0.82)

    global.state_event.on('navActiveIdUpdated', handleFixDrawer)
    global.app_event.on('changeLoveListVisible', changeVisible)

    // 就放旋转屏幕后的宽度没有更新的问题
    // const changeEvent = onDimensionChange(({ window }) => {
    //   setWidth(window.width * 0.82)
    //   drawer.current?.setNativeProps({
    //     width: window.width,
    //   })
    // })

    return () => {
      global.state_event.off('navActiveIdUpdated', handleFixDrawer)
      global.app_event.off('changeLoveListVisible', changeVisible)
      onDrawerVisibleChange?.(false)
    // changeEvent.remove()
    }
  }, [onDrawerVisibleChange])

  const navigationView = () => (
    <View style={{ flex: 1 }} {...(settingState.setting['common.drawerLayoutPosition'] == 'right' ? drawerSwipe.panHandlers : {})}>
      <MyList />
    </View>
  )
  // console.log('render drawer content')

  return (
    <DrawerLayoutFixed
      ref={drawer}
      visibleNavNames={[COMPONENT_IDS.home]}
      // drawerWidth={width}
      widthPercentage={0.82}
      widthPercentageMax={MAX_WIDTH}
      drawerPosition={settingState.setting['common.drawerLayoutPosition']}
      drawerLockMode={settingState.setting['common.drawerLayoutPosition'] == 'left' ? 'unlocked' : 'locked-closed'}
      onDrawerOpen={() => { onDrawerVisibleChange?.(true) }}
      onDrawerClose={() => { onDrawerVisibleChange?.(false) }}
      renderNavigationView={navigationView}
      drawerBackgroundColor={theme['c-content-background']}
      style={{ elevation: 1 }}
    >
      <MusicList />
    </DrawerLayoutFixed>
  )
}
