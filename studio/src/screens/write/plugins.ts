// ProseMirror decorations for the editor: misspelled words (wavy underline) and the block
// holding the caret (kept bright when "Dim" is on).
import { Extension } from '@tiptap/core'
import type { Node as PMNode } from '@tiptap/pm/model'
import { Plugin, PluginKey, type Transaction } from '@tiptap/pm/state'
import { Decoration, DecorationSet } from '@tiptap/pm/view'

export const spellKey = new PluginKey<DecorationSet>('spell')

/** Word ranges as core/src/spell.rs `words` finds them (inner ' ’ - joined to a following letter). */
export function wordSpans(text: string): [number, number][] {
  const out: [number, number][] = []
  let start = -1
  for (let i = 0; i < text.length; i++) {
    const c = text[i]
    const inner = (c === "'" || c === '’' || c === '-') && start >= 0 && /\p{L}/u.test(text[i + 1] ?? '')
    if (/[\p{L}0-9]/u.test(c) || inner) {
      if (start < 0) start = i
    } else if (start >= 0) {
      out.push([start, i])
      start = -1
    }
  }
  if (start >= 0) out.push([start, text.length])
  return out
}

/** Underlines for one textblock at `pos` (its text holds only text, so offsets are document offsets). */
function blockDecorations(node: PMNode, pos: number, words: Set<string>): Decoration[] {
  const text = node.textContent
  const decos: Decoration[] = []
  for (const [s, e] of wordSpans(text)) {
    const w = text.slice(s, e)
    if (words.has(w)) decos.push(Decoration.inline(pos + 1 + s, pos + 1 + e, { class: 'spell-error', 'data-word': w }))
  }
  return decos
}

function spellDecorations(doc: PMNode, words: Set<string>): DecorationSet {
  if (!words.size) return DecorationSet.empty
  const decos: Decoration[] = []
  doc.descendants((node, pos) => {
    if (!node.isTextblock) return true
    decos.push(...blockDecorations(node, pos, words))
    return false
  })
  return DecorationSet.create(doc, decos)
}

/** The spell state after `tr`: a new word list rescans the doc; an edit moves the underlines and
 * rescans only the paragraphs it touched, so typing costs one paragraph, not the whole chapter. */
export function nextSpellState(tr: Transaction, old: DecorationSet, words: Set<string>): DecorationSet {
  if (tr.getMeta(spellKey)) return spellDecorations(tr.doc, words)
  if (!tr.docChanged) return old
  let set = old.map(tr.mapping, tr.doc)
  const size = tr.doc.content.size
  tr.mapping.maps.forEach((m, i) => {
    const rest = tr.mapping.slice(i + 1)
    m.forEach((_a, _b, from, to) => {
      // one position either side, so an edit at a paragraph's edge still finds that paragraph
      tr.doc.nodesBetween(Math.max(0, rest.map(from, -1) - 1), Math.min(size, rest.map(to, 1) + 1), (node, pos) => {
        if (!node.isTextblock) return true
        set = set.remove(set.find(pos, pos + node.nodeSize)).add(tr.doc, blockDecorations(node, pos, words))
        return false
      })
    })
  })
  return set
}

/** `words()` is read at init, on the spellKey meta (full rescan) and on edits (edited paragraphs only). */
export const WriteDecorations = Extension.create<{ words: () => Set<string> }>({
  name: 'writeDecorations',
  addOptions: () => ({ words: () => new Set<string>() }),
  addProseMirrorPlugins() {
    const words = this.options.words
    return [
      new Plugin<DecorationSet>({
        key: spellKey,
        state: {
          init: (_, s) => spellDecorations(s.doc, words()),
          apply: (tr, old) => nextSpellState(tr, old, words()),
        },
        props: { decorations: (s) => spellKey.getState(s) },
      }),
      new Plugin({
        props: {
          decorations(s) {
            const $h = s.selection.$head
            if ($h.depth < 1) return null
            return DecorationSet.create(s.doc, [Decoration.node($h.before(1), $h.after(1), { class: 'is-current' })])
          },
        },
      }),
    ]
  },
})
