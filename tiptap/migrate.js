import { asMedia } from './tree.js';

const SOURCES = new Set(['carveComment', 'carveRawBlock', 'carveFrontmatter']);

/**
 * Editor JSON stored by carve-grammars 0.2.7 or earlier in the current shape: the text of comments, raw blocks and
 * frontmatter is their `value`, and the image or formula of a figure stands in a `carveMedia`. Current JSON comes back
 * as it is, and the argument is not changed. The kit calls this
 * for an editor's `content` and for the commands that set or insert content.
 */
export function migrateProseMirrorJson(json) {
    if (Array.isArray(json)) return json.map(migrateProseMirrorJson);
    // A ProseMirror node or fragment is no JSON.
    if (json === null || typeof json !== 'object' || typeof json.toJSON === 'function') return json;
    if (SOURCES.has(json.type)) {
        if (!json.content?.length && json.attrs?.value !== undefined) return json;
        const { content, ...node } = json;
        return { ...node, attrs: { ...node.attrs, value: (content ?? []).map((child) => child.text ?? '').join('') } };
    }
    if (!Array.isArray(json.content)) return json;
    const content = json.content.map(migrateProseMirrorJson);
    if (json.type === 'carveCaptioned' && content.length > 0) content[0] = asMedia(content[0]);
    return { ...json, content };
}
