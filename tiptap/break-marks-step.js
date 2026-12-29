import { Fragment, Mark } from '@tiptap/pm/model';
import { Step, StepResult } from '@tiptap/pm/transform';

/** Sets the marks of many hard breaks at once. No position moves, unlike in one replacement of the text around them. */
export class BreakMarksStep extends Step {
    /** `breaks`: `{ pos, marks }` of each hard break, in document order. */
    constructor(breaks) {
        super();
        this.breaks = breaks;
    }

    apply(doc) {
        const { breaks } = this;
        let next = 0;
        let found = true;
        const fit = (fragment, start) => {
            const nodes = [];
            fragment.forEach((node, offset) => {
                const pos = start + offset;
                if (!found || next === breaks.length || breaks[next].pos >= pos + node.nodeSize) nodes.push(node);
                else if (!node.isLeaf) nodes.push(node.copy(fit(node.content, pos + 1)));
                else {
                    found = breaks[next].pos === pos && node.type.name === 'hardBreak';
                    nodes.push(found ? node.mark(breaks[next++].marks) : node);
                }
            });
            return Fragment.from(nodes);
        };
        const out = doc.copy(fit(doc.content, 0));
        return found && next === breaks.length ? StepResult.ok(out) : StepResult.fail('No hard break at this position');
    }

    invert(doc) {
        // One walk: a lookup by position scans the rows of the table each time.
        const { breaks } = this;
        const before = [];
        doc.descendants((node, pos) => {
            if (breaks[before.length]?.pos === pos) before.push({ pos, marks: node.marks });
            return before.length < breaks.length && breaks[before.length].pos < pos + node.nodeSize;
        });
        return new BreakMarksStep(before);
    }

    map(mapping) {
        const breaks = this.breaks.flatMap(({ pos, marks }) => {
            const mapped = mapping.mapResult(pos, 1);
            return mapped.deletedAfter ? [] : [{ pos: mapped.pos, marks }];
        });
        return breaks.length ? new BreakMarksStep(breaks) : null;
    }

    toJSON() {
        return { stepType: this.jsonID, breaks: this.breaks.map(({ pos, marks }) => ({ pos, marks: marks.map((mark) => mark.toJSON()) })) };
    }

    static fromJSON(schema, { breaks }) {
        return new BreakMarksStep(breaks.map(({ pos, marks }) => ({ pos, marks: marks.map((mark) => Mark.fromJSON(schema, mark)) })));
    }
}

const ID = 'carveBreakMarks';
try {
    Step.jsonID(ID, BreakMarksStep);
} catch {
    // The kit is loaded a second time, as a dev server does on a change.
    BreakMarksStep.prototype.jsonID = ID;
}
