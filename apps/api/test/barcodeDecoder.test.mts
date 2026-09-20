import { deepStrictEqual } from 'node:assert/strict'
import { test } from 'node:test'
import { isValidRetailBarcode, reconcileBarcode } from '../src/barcodeDecoder.ts'

test('accepts a unique UPC-A deterministic result', () => {
  deepStrictEqual(reconcileBarcode([{ text: '012345678905', format: 'UPC_A' }], { status: 'found', value: '012345678905' }), { status: 'found', value: '012345678905' })
})

test('deduplicates identical deterministic results', () => {
  deepStrictEqual(reconcileBarcode([{ text: '123', format: 'EAN_13' }, { text: '123', format: 'EAN_13' }], { status: 'not_found' }), { status: 'found', value: '123' })
})

test('does not choose among multiple deterministic results even when VLM agrees', () => {
  deepStrictEqual(reconcileBarcode([{ text: '123', format: 'EAN_13' }, { text: '456', format: 'EAN_13' }], { status: 'found', value: '123' }), { status: 'unreadable' })
})

test('does not promote a VLM-only value', () => {
  deepStrictEqual(reconcileBarcode([], { status: 'found', value: '012345678905' }), { status: 'unreadable' })
})

test('preserves not_found when no deterministic barcode exists', () => {
  deepStrictEqual(reconcileBarcode([], { status: 'not_found' }), { status: 'not_found' })
})

test('reference preserves a clearly read VLM barcode without deterministic decoding', () => {
  deepStrictEqual(reconcileBarcode([], { status: 'found', value: '694229363260' }, 'reference'), { status: 'found', value: '694229363260' })
})

test('package keeps strict unreadable behavior without deterministic decoding', () => {
  deepStrictEqual(reconcileBarcode([], { status: 'found', value: '694229363260' }, 'package'), { status: 'unreadable' })
})

test('reference accepts matching deterministic and VLM barcode values', () => {
  deepStrictEqual(reconcileBarcode([{ text: 'A', format: 'EAN_13' }], { status: 'found', value: 'A' }, 'reference'), { status: 'found', value: 'A' })
})

test('reference rejects conflicting deterministic and VLM barcode values', () => {
  deepStrictEqual(reconcileBarcode([{ text: 'B', format: 'EAN_13' }], { status: 'found', value: 'A' }, 'reference'), { status: 'unreadable' })
})

test('rejects an EAN-13 with an invalid check digit', () => {
  deepStrictEqual(isValidRetailBarcode({ text: '6972333513050', format: 'EAN_13' }), false)
})

test('accepts an EAN-13 with a valid check digit', () => {
  deepStrictEqual(isValidRetailBarcode({ text: '6942293632602', format: 'EAN_13' }), true)
})
