// Paste handling for the note editor: turns pasted Markdown into formatted
// content. Works together with the Markdown extension from @tiptap/markdown,
// which supplies the parser (editor.markdown) and lets insertContent accept
// { contentType: 'markdown' }.
//
// How pasting works in ProseMirror (the engine under TipTap)
// ----------------------------------------------------------
// A paste puts up to two versions of the copied content on the clipboard:
//   text/html   the formatted version, e.g. a real <table> copied from a web
//               page, a chat app or Google Docs
//   text/plain  the same content as plain text. For content copied from a
//               Markdown source this *is* Markdown: "| a | b |", "**bold**"
// By default ProseMirror uses text/html when present and otherwise inserts
// text/plain as-is, so Markdown shows up as literal pipes and asterisks.
//
// A plugin can intercept this with `handlePaste`: return true to say "I
// handled it" (ProseMirror then does nothing more), false to let the normal
// paste run. That's all this extension does:
//
//   Markdown mode ON  (the "M↓" toolbar toggle)
//       Always read text/plain and parse it as Markdown: headings, lists,
//       bold/italic, links, code, tables. Useful when the text/html version
//       is poor, or there is none.
//   Markdown mode OFF (default)
//       Leave the normal paste alone — HTML tables now paste correctly
//       because TableKit adds tables to the editor's schema. The extras:
//       a plain-text paste (no HTML) that contains a Markdown pipe table or
//       a fenced code block (``` … ```) is parsed as Markdown, since pipes
//       and fences shown as text are never what anyone wants.
//
// Copied Markdown can hold HTML character codes ("&#x20;", "&amp;"); after
// parsing they are turned back into characters (pasteText.js says why).
//
// Either way, pasting inside a code block stays literal text.
//
// Formulas: a normal paste turns \[ … \] and \( … \) into real formulas
// (latexPaste.js, through ProseMirror's transformPasted). A paste handled
// here never reaches that step, so it's done here too: the Markdown is
// parsed into document nodes (editor.markdown.parse), the same formula step
// (convertFragment) runs over them, and the result is inserted. Before
// parsing, latexText.js keeps the brackets' backslashes, which Markdown
// would otherwise swallow.

import { Extension } from '@tiptap/core';
import { Plugin, PluginKey } from '@tiptap/pm/state';
import { convertFragment } from './latexPaste';
import { protectLatexForMarkdown } from './latexText';
import { containsCodeFence, decodeEntitiesInDoc } from './pasteText';

/**
 * A Markdown pipe table: a line with at least one "|", followed by the
 * divider line under the header, e.g. "|---|:--:|---|" or "--- | ---".
 * The `m` flag makes ^ and $ match at every line break, so this finds a
 * table anywhere inside a longer paste.
 */
const PIPE_TABLE = /^[^\n]*\|[^\n]*\n[ \t]*\|?[ \t]*:?-{3,}:?[ \t]*(\|[ \t]*:?-{3,}:?[ \t]*)+\|?[ \t]*$/m;

/**
 * True when `text` contains a Markdown pipe table. Exported for tests.
 * @param {string} text
 */
export function containsPipeTable(text) {
    return PIPE_TABLE.test(text || '');
}

export const MarkdownPaste = Extension.create({
    name: 'markdownPaste',

    // Extension storage: per-editor state that the plugin below and the
    // toolbar button can both reach, as editor.storage.markdownPaste.
    addStorage() {
        return { enabled: false };
    },

    addProseMirrorPlugins() {
        const editor = this.editor;

        return [
            new Plugin({
                key: new PluginKey('markdownPaste'),
                props: {
                    handlePaste: (view, event) => {
                        const clipboard = event.clipboardData;
                        const text = clipboard ? clipboard.getData('text/plain') : '';
                        // No text, or the Markdown extension isn't loaded:
                        // nothing to do, use the normal paste.
                        if (!text || !editor.markdown) return false;
                        // Inside a code block, pasted text should stay literal.
                        if (editor.isActive('codeBlock')) return false;

                        const markdownMode = editor.storage.markdownPaste.enabled;
                        const hasHtml = Boolean(clipboard.getData('text/html'));
                        const plainMarkdown = !hasHtml && (containsPipeTable(text) || containsCodeFence(text));
                        if (!markdownMode && !plainMarkdown) return false;

                        const markdown = protectLatexForMarkdown(text);
                        try {
                            // Markdown -> document nodes (character codes
                            // decoded) -> formulas made real.
                            const doc = editor.schema.nodeFromJSON(decodeEntitiesInDoc(editor.markdown.parse(markdown)));
                            const content = convertFragment(doc.content, null, editor.schema);
                            editor.commands.insertContent(content.toJSON());
                        } catch (e) {
                            // Something the steps above couldn't handle: paste
                            // the Markdown the plain way (formulas stay text).
                            editor.commands.insertContent(markdown, { contentType: 'markdown' });
                        }
                        return true;
                    },
                },
            }),
        ];
    },
});
