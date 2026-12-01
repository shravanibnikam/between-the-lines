import assert from 'node:assert/strict'
import { test } from 'node:test'
import { Schema } from '@tiptap/pm/model'
import { EditorState } from '@tiptap/pm/state'
import { DecorationSet } from '@tiptap/pm/view'
import { nextSpellState, spellKey, wordSpans } from './plugins.ts'

const words = (s: string) => wordSpans(s).map(([a, b]) => s.slice(a, b))

test('wordSpans splits on spaces and punctuation, with offsets', () => {
  assert.deepEqual(wordSpans('Hi, you'), [[0, 2], [4, 7]])
  assert.deepEqual(words('  one   two '), ['one', 'two'])
  assert.deepEqual(wordSpans(''), [])
  assert.deepEqual(words('...'), [])
})

test('wordSpans keeps inner apostrophes and hyphens only when a letter follows', () => {
  assert.deepEqual(words("don't well-known it’s"), ["don't", 'well-known', 'it’s'])
  assert.deepEqual(words("dogs' -start end-"), ['dogs', 'start', 'end'])
  assert.deepEqual(words("rock'n'roll"), ["rock'n'roll"])
  assert.deepEqual(words('a--b'), ['a', 'b'])
})

test('wordSpans treats digits and non-Latin letters as word characters', () => {
  assert.deepEqual(words('café 42 naïve 李雷'), ['café', '42', 'naïve', '李雷'])
})

test('edits re-check only the touched paragraph, so a new or fixed copy of a flagged word updates', () => {
  const schema = new Schema({ nodes: { doc: { content: 'paragraph+' }, paragraph: { content: 'text*' }, text: {} } })
  const para = (t: string) => schema.node('paragraph', null, t ? [schema.text(t)] : [])
  const bad = new Set(['teh'])
  const flagged = (s: EditorState, set: ReturnType<typeof nextSpellState>) =>
    set.find().map((d) => s.doc.textBetween(d.from, d.to)).sort()
  let s = EditorState.create({ schema, doc: schema.node('doc', null, [para('teh cat'), para('a dog')]) })
  let set = nextSpellState(s.tr.setMeta(spellKey, true), DecorationSet.empty, bad)
  assert.deepEqual(flagged(s, set), ['teh'])
  // type a second copy of the flagged word into the other paragraph: the word list doesn't change
  let tr = s.tr.insertText(' teh', s.doc.content.size - 1)
  set = nextSpellState(tr, set, bad); s = s.apply(tr)
  assert.deepEqual(flagged(s, set), ['teh', 'teh'])
  // fix the first copy: its underline goes, the other stays
  tr = s.tr.insertText('the', 1, 4)
  set = nextSpellState(tr, set, bad); s = s.apply(tr)
  assert.deepEqual(flagged(s, set), ['teh'])
  assert.equal(s.doc.child(0).textContent, 'the cat')
})
