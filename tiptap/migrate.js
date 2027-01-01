import { limitRows } from './table-columns.js';
import { asMedia } from './tree.js';

const SOURCES = new Set(['carveComment', 'carveRawBlock', 'carveFrontmatter']);
const CELLS = new Set(['tableCell', 'tableHeader']);

/**
 * Editor JSON stored by carve-grammars 0.2.7 or earlier in the current shape: the text of comments, raw blocks and
 * frontmatter is their `value`, and the image or formula of a figure stands in a `carveMedia`. A `colspan` above the
 * limit gets the columns that a live editor can hold. Current JSON comes back as it is, and the argument is not changed.
 * The kit calls this for an editor's `content` and for the commands that set or insert content.
 */
export function migrateProseMirrorJson(json) {
    if (Array.isArray(json)) return json.map(migrateProseMirrorJson);
    // Without their table, which `convert` reads whole.
    if (json?.type === 'tableRow') return limitRows([convert(json)])[0];
    if (CELLS.has(json?.type)) return limitRows([{ content: [convert(json)] }])[0].content[0];
    return convert(json);
}

function convert(json) {
    // A ProseMirror node or fragment is no JSON.
    if (json === null || typeof json !== 'object' || typeof json.toJSON === 'function') return json;
    if (SOURCES.has(json.type)) {
        if (!json.content?.length && json.attrs?.value !== undefined) return json;
        const { content: children = [], ...node } = json;
        if (!Array.isArray(children)) return json;
        const text = (child) => (child?.type === 'text' && typeof child.text === 'string' ? child.text : '');
        const value = json.attrs?.value ?? children.map(text).join('');
        // What such a block never held stays, for Tiptap's content check to report.
        const content = children.filter((child) => !text(child) || child.marks?.length);
        return { ...node, attrs: { ...node.attrs, value }, ...(content.length ? { content } : {}) };
    }
    if (!Array.isArray(json.content)) return json;
    let content = json.content;
    for (let at = 0; at < json.content.length; at++) {
        const child = convert(json.content[at]);
        const next = at === 0 && json.type === 'carveCaptioned' ? asMedia(child) : child;
        if (next === json.content[at]) continue;
        if (content === json.content) content = [...content];
        content[at] = next;
    }
    if (json.type === 'table') content = limitRows(content);
    return content === json.content ? json : { ...json, content };
}
