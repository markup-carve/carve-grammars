import { getMarkRange } from '@tiptap/core';
import { TextSelection } from '@tiptap/pm/state';
import { isUrlAllowed } from './url-policy.js';

function insertLink({ tr, state }, attributes) {
    const { $from } = tr.selection;
    const link = state.schema.marks.link.create(attributes);
    const text = state.schema.text(attributes.href, link.addToSet(tr.storedMarks ?? $from.marks()));
    const owner = $from.depth - 1;
    if (owner > 0 && $from.node(owner).type.name === 'carveCaptioned' && $from.index(owner) === 0) {
        const at = $from.parentOffset ? $from.after(owner) : $from.before(owner);
        tr.insert(at, state.schema.nodes.paragraph.create(null, text));
        tr.setSelection(TextSelection.create(tr.doc, at + 1 + text.nodeSize));
    } else {
        tr.replaceSelectionWith(text, false);
    }
    tr.removeStoredMark(state.schema.marks.link);
}

// A changed destination no longer refers to the loaded definition. Keep
// unrelated fields (including the title and the identity of the mark).
export function updatedLink(mark, attributes) {
    const attrs = { ...mark.attrs, ...attributes };
    if (mark.attrs.carve?.key && mark.attrs.href !== attributes.href) {
        attrs.carve = { ...mark.attrs.carve };
        delete attrs.carve.key;
        delete attrs.carve.namespace;
        delete attrs.carve.refForm;
    }
    return mark.type.create(attrs);
}

function retarget(tr, original, type, attributes) {
    for (const { $from, $to } of tr.selection.ranges) {
        original.nodesBetween($from.pos, $to.pos, (node, pos) => {
            const mark = type.isInSet(node.marks);
            if (!mark?.attrs.carve?.key || mark.attrs.href === attributes.href) return;
            tr.addMark(Math.max(pos, $from.pos), Math.min(pos + node.nodeSize, $to.pos),
                updatedLink(mark, attributes));
        });
    }
}

// Stands for a chain that takes any mark, so that the stock command only checks the destination.
const accepting = { setMark: () => accepting, setMeta: () => accepting, run: () => true };

export function withLinkInsertion(link) {
    return link.extend({
        addCommands() {
            const commands = this.parent();
            return {
                ...commands,
                setLink: (attributes) => (props) => {
                    const { href } = attributes;
                    if (!href || !isUrlAllowed(href)) return false;
                    const { selection } = props.tr;
                    if (!selection.empty) {
                        const original = props.tr.doc;
                        if (!commands.setLink(attributes)(props)) return false;
                        if (props.dispatch) retarget(props.tr, original, this.type, attributes);
                        return true;
                    }
                    // Beside a figure the link goes into a paragraph of its own.
                    const beside = selection.$from.parent.type.name === 'carveMedia';
                    if (!beside && !selection.$from.parent.type.allowsMarkType(this.type)) return false;
                    // Let the extension validate the URI, including a host's custom policy.
                    if (!commands.setLink(attributes)(beside ? { ...props, chain: () => accepting } : props)) return false;
                    if (!props.dispatch) return true;
                    const mark = this.type.isInSet(selection.$from.marks());
                    const range = mark && getMarkRange(selection.$from, this.type, mark.attrs);
                    if (range) {
                        props.tr.addMark(range.from, range.to, updatedLink(mark, attributes));
                        props.tr.setStoredMarks(null);
                    } else {
                        insertLink(props, attributes);
                    }
                    return true;
                },
            };
        },
    });
}
