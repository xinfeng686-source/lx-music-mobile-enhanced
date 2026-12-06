const { test } = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const vm = require('node:vm')
const ts = require('typescript')
const path = require('node:path')

function rowRenderer() {
  let theme
  const jsx = (type, props) => ({ type, props })
  const modules = {
    react: { memo: fn => fn, useRef: () => ({ current: null }) },
    'react/jsx-runtime': { jsx, jsxs: jsx },
    'react-native': { View: 'View', TouchableOpacity: 'TouchableOpacity' },
    '@/config/constant': { LIST_ITEM_HEIGHT: 50 },
    '@/components/common/Icon': { Icon: 'Icon' },
    '@/utils/tools': { createStyle: value => value },
    '@/store/theme/hook': { useTheme: () => theme },
    '@/store/common/hook': { useAssertApiSupport: () => true },
    '@/utils/pixelRatio': { scaleSizeH: value => value },
    '@/components/common/Text': { default: 'Text' },
    '@/components/common/Badge': { default: 'Badge' },
    '@/lang': { useI18n: () => () => '上次听到' },
  }
  const exports = {}
  const source = fs.readFileSync(path.join(__dirname, '../src/screens/Home/Views/Mylist/MusicList/ListItem.tsx'), 'utf8')
  vm.runInNewContext(ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020, jsx: ts.JsxEmit.ReactJSX } }).outputText, { exports, require: id => modules[id] })
  return (colors, remembered, activeIndex = -1) => {
    theme = colors
    return exports.default({
      item: { id: 'c', name: 'Song C', singer: 'Singer', source: 'kw', meta: {} },
      index: 2, activeIndex, isRemembered: remembered, selectedList: [], rowInfo: { rowWidth: 360 },
    })
  }
}
function nodes(node) {
  if (!node || typeof node !== 'object') return []
  const children = node.props?.children
  return [node, ...(Array.isArray(children) ? children : [children]).flatMap(nodes)]
}

test('bookmark and existing playback triangle render independently', () => {
  const render = rowRenderer()
  for (const activeIndex of [-1, 2]) {
    const tree = nodes(render({}, true, activeIndex))
    assert.equal(tree.filter(n => n.props?.children === '上次听到').length, 1)
    assert.equal(tree.some(n => n.type === 'Icon' && n.props.name === 'play-outline'), activeIndex === 2)
  }
  assert.equal(nodes(render({}, false, 2)).some(n => n.props?.children === '上次听到'), false)
})

test('bookmark font, background, border and shadow follow every built-in theme', () => {
  const exports = {}
  const source = fs.readFileSync(path.join(__dirname, '../src/theme/themes/themes.ts'), 'utf8')
  vm.runInNewContext(ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS } }).outputText, { exports })
  const render = rowRenderer()
  for (const theme of exports.default) {
    const colors = theme.config.themeColors
    const active = { ...colors, isDark: theme.isDark, 'c-primary-font': colors['c-primary'], 'c-primary-background': colors['c-primary-light-400-alpha-700'] }
    const tree = nodes(render(active, true))
    const label = tree.find(n => n.type === 'Text' && n.props.children === '上次听到')
    const pill = tree.find(n => n.type === 'View' && n.props.children === label)
    assert.equal(label.props.color, theme.isDark ? colors['c-primary'] : colors['c-primary-dark-300'], theme.id)
    assert.equal(pill.props.style.backgroundColor, colors['c-primary-light-400-alpha-700'], theme.id)
    assert.equal(pill.props.style.shadowColor, colors['c-primary-dark-300-alpha-800'], theme.id)
    assert.equal(pill.props.style.borderColor, colors['c-primary-alpha-800'], theme.id)
    assert.ok(label.props.color && pill.props.style.backgroundColor && pill.props.style.shadowColor)
  }
})
