import { deepStrictEqual } from 'node:assert/strict'
import { test } from 'node:test'
import { nextImageIndex, shouldHandleImageArrow } from './historyImageNavigation.ts'

test('image navigation clamps previous/next indices', () => { deepStrictEqual([nextImageIndex(0, 3, 'previous'), nextImageIndex(1, 3, 'next'), nextImageIndex(2, 3, 'next')], [0, 2, 2]) })
test('image arrow navigation ignores editable/text controls', () => { deepStrictEqual([shouldHandleImageArrow({ tagName: 'DIV' }), shouldHandleImageArrow({ tagName: 'INPUT' }), shouldHandleImageArrow({ tagName: 'TEXTAREA' }), shouldHandleImageArrow({ tagName: 'SELECT' }), shouldHandleImageArrow({ tagName: 'DIV', isContentEditable: true })], [true, false, false, false, false]) })
