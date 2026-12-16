import { Editor } from '@tiptap/core';
import * as engine from '@markup-carve/carve';
import { CarveKit, carveToProseMirror, serializeToCarve } from '../index.js';

function check(source, edit, expected = source) {
    const editor = new Editor({ extensions: [CarveKit], content: carveToProseMirror(source, { engine }) });
    document.body.append(editor.view.dom);
    const { view } = editor;
    const commands = new Proxy({}, { get: (_, command) => editor.commands[command] });
    function positions(type, text) {
        const found = [];
        editor.state.doc.descendants((node, pos) => {
            if (node.type.name === type && (!text || node.text === text)) found.push(pos);
        });
        if (!found.length) throw Error(`Missing ${type} ${text} in ${editor.state.doc}`);
        return found;
    }
    function select(text, whole = false) {
        const from = positions('text', text)[0];
        commands.setTextSelection(whole ? { from, to: from + text.length } : from + text.length);
    }
    function key(key, shiftKey = false) {
        view.someProp('handleKeyDown', handler => handler(view, new KeyboardEvent('keydown', { key, shiftKey })));
    }
    function copy(from, to) {
        commands.setTextSelection({ from, to });
        const clipboardData = new DataTransfer();
        view.dom.dispatchEvent(new ClipboardEvent('copy', { clipboardData, bubbles: true, cancelable: true }));
        return [clipboardData.getData('text/html'), clipboardData.getData('text/plain')];
    }
    function paste(html, text = '') {
        const clipboardData = new DataTransfer();
        if (html) clipboardData.setData('text/html', html);
        clipboardData.setData('text/plain', text);
        view.dom.dispatchEvent(new ClipboardEvent('paste', { clipboardData, bubbles: true, cancelable: true }));
    }
    try {
        edit({ commands, view, positions, select, key, paste, copy });
        const saved = serializeToCarve(editor.getJSON(), { engine, source });
        const again = serializeToCarve(carveToProseMirror(saved, { engine }), { engine, source: saved });
        if (saved !== expected || again !== saved) throw Error(JSON.stringify({ source, expected, saved, again }));
    } catch (error) {
        throw Error(`${source} -> ${editor.state.doc}: ${error.message}`, { cause: error });
    } finally {
        editor.destroy();
    }
}

const figure = '![a](a.png)\n^ Author\n';
const math = '$$`x^2`\n^ Formula\n';
const nested = '> ![a](a.png)\n> ^ Inner\n^ Outer\n';
for (const source of ['| X |\n', '|= X |\n', '::: note "X"\nBody\n:::\n', ':: X\n: Body\n', '![a](a.png)\n^ X\n']) {
    check(source, ({ select, commands, key }) => {
        select('X');
        key('Enter', true);
        commands.setHardBreak();
        commands.toggleBlockquote();
        commands.toggleHeading({ level: 2 });
        commands.toggleBulletList();
        commands.toggleCodeBlock();
    });
    check(source, ({ select, paste, commands }) => {
        select('X', true);
        paste('<p>Hello</p><p>World</p>');
        commands.insertContent('!');
    }, source.replace('X', 'Hello World!'));
}
check('|= A |= B |\n| a | b |\n', ({ select, paste }) => {
    select('A', true);
    paste('<h2>NEW</h2>');
    select('B', true);
    paste('one <strong>two</strong>');
    select('a');
    paste('<ul><li>Eins</li><li>Zwei</li></ul>');
    select('b');
    paste('', 'B\n\nC');
}, '|= NEW |= one *two* |\n| aEins Zwei | bB C |\n');
check('| 1 |\n', ({ select, paste }) => {
    select('1');
    paste('<p>Eins<br><a href="https://example.com">Link</a> <img src="x.png" alt="X"></p><p>Zwei</p>');
}, '| 1Eins [Link](https://example.com) ![X](x.png) Zwei |\n');
check('::: note "News"\nBody\n:::\n', ({ select, paste }) => {
    select('News');
    paste('<table><tr><td>X</td><td>Y</td></tr></table>');
}, '::: note "NewsX Y"\nBody\n:::\n');
check('Here\n', ({ select, paste }) => {
    select('Here');
    paste('<table><tr><td>First<br>Second</td><td><p>Eins</p><p>Zwei</p></td></tr></table>');
}, 'Here\n\n| First Second | Eins Zwei |\n');
check(figure + '\n|= A |\n| 1 |\n', ({ select, key, commands }) => {
    select('Author');
    key('Enter');
    commands.insertContent('After');
    select('1');
    key('Enter');
    commands.insertContent('2');
}, figure + '\nAfter\n\n|= A |\n| 1 |\n| 2 |\n');

for (const source of [figure, math, nested, '![a](a.png)\n%% keep\n^ Author\n']) {
    check(source, ({ commands }) => {
        commands.selectAll();
        commands.toggleBold();
        commands.setLink({ href: 'https://example.com' });
    });
}
check('> Hello ![a](a.png)\n^ Author\n', ({ select, commands }) => {
    select('Hello ');
    commands.toggleBlockquote();
}, 'Hello ![a](a.png)\n\nAuthor\n');
check('> == Heading\n^ Example #: Text\n', ({ select, commands }) => {
    select('Heading');
    commands.toggleBlockquote();
}, '== Heading\n\nExample 1: Text\n');
check('{#code .probe}\n```\ncode\n```\n^ Listing\n', ({ select, commands }) => {
    select('code');
    commands.toggleCodeBlock();
}, '{#code .probe}\ncode\n\nListing\n');
for (const [source, expected] of [[figure, '\n'], [nested, '>\n^ Outer\n'], [math + '\n' + figure, math]]) {
    check(source, ({ positions, commands }) => {
        commands.setNodeSelection(positions('image')[0]);
        commands.deleteSelection();
    }, expected);
}
check(figure, ({ positions, commands }) => {
    commands.setNodeSelection(positions('image')[0]);
    commands.insertContent('New');
}, 'New\n');
check('|= A |= B |\n| 1 | 2 |\n^ Table\n\nEnd\n', ({ positions, commands, key }) => {
    commands.setCellSelection({ anchorCell: positions('tableHeader')[0], headCell: positions('tableCell')[1] });
    key('Delete');
}, 'End\n');
check(figure, ({ positions, commands, view }) => {
    const at = positions('image')[0] + 1;
    commands.setTextSelection(at);
    view.someProp('handleTextInput', handler => handler(view, at, at, 'New'));
}, figure + '\nNew\n');
for (const selected of [true, false]) {
    check(figure, ({ positions, commands, paste }) => {
        const at = positions('image')[0];
        if (selected) commands.setNodeSelection(at);
        else commands.setTextSelection(at + 1);
        paste('<p>One</p><p>Two</p>');
    }, (selected ? '' : figure + '\n') + 'One\n\nTwo\n');
}

// Pasting an image over the selected one swaps the media and keeps the figure.
for (const [source, type, expected] of [
    [figure, 'image', '![b](b.png)\n^ Author\n'],
    ['{#fig .wide}\n![a](a.png)\n^ /Rich/ caption\n', 'image', '{#fig .wide}\n![b](b.png)\n^ /Rich/ caption\n'],
    ['![a](a.png)\n%% keep\n^ Author\n', 'image', '![b](b.png)\n%% keep\n^ Author\n'],
    [nested, 'image', '> ![b](b.png)\n> ^ Inner\n^ Outer\n'],
    ['- ![a](a.png)\n  ^ Author\n', 'image', '- ![b](b.png)\n  ^ Author\n'],
    [math, 'carveMath', '![b](b.png)\n^ Formula\n'],
]) {
    for (const html of ['<img src="b.png" alt="b">', '<p><img src="b.png" alt="b"></p>',
        '<a href="https://example.com"><img src="b.png" alt="b"></a>']) {
        check(source, ({ positions, commands, paste }) => {
            commands.setNodeSelection(positions(type)[0]);
            paste(html);
        }, expected);
    }
}

const unguarded = new Editor({
    extensions: [CarveKit.configure({ editingRules: false })],
    content: carveToProseMirror(figure, { engine }),
});
unguarded.commands.selectAll();
unguarded.commands.toggleBold();
if (!unguarded.state.doc.firstChild.firstChild.firstChild.marks.length) throw Error('editingRules opt-out');
unguarded.destroy();

check('| a | b |\n', ({ positions, commands, paste }) => {
    const [anchorCell, headCell] = positions('tableCell');
    commands.setCellSelection({ anchorCell, headCell });
    paste('<p>One</p><p>Two</p>');
}, '| One Two | One Two |\n');
check('| a |\n', ({ select, paste }) => {
    select('a');
    paste('<table><tr><td>One<br>Two</td><td>Three</td></tr></table>');
}, '| One Two | Three |\n');
check(':: First\n   second\n: Body\n', ({ select, commands }) => {
    select('second');
    commands.insertContent('!');
}, ':: First\n   second!\n: Body\n');
check('::: note "News"\nBody\n:::\n', ({ select, commands }) => {
    select('News');
    commands.setContent('<p>New</p>');
}, 'New\n');
check(figure, ({ positions, commands }) => {
    commands.setTextSelection(positions('image')[0] + 1);
    commands.setHardBreak();
});
check('![a](a.png)\n%% keep\n^ Author\n', ({ positions, commands, paste }) => {
    commands.setNodeSelection(positions('carveInline')[0]);
    paste('<p>New</p>');
});
check('> Hello\n^ Example #\n  second\n', ({ select, commands }) => {
    select('Hello');
    commands.toggleBlockquote();
    commands.undo();
});
check('::: note "News"\nBody\n:::\n', ({ select, commands }) => {
    select('News');
    commands.setCarveContent(carveToProseMirror(':: First\n   second\n: Body\n', { engine }));
}, ':: First\n   second\n: Body\n');
check('> Hello [![x](x.png)](https://example.com)\n^ Author\n', ({ select, commands }) => {
    select('Hello ');
    commands.toggleBlockquote();
}, 'Hello [![x](x.png)](https://example.com)\n\nAuthor\n');
const group = '::: figure\n![x](x.png)\n^ Example #: panel\n:::\n^ Group #\n\n';
check(group + '> == Hello\n^ Example #: text\n', ({ select, commands }) => {
    select('Hello');
    commands.toggleBlockquote();
}, group + '== Hello\n\nExample 1: text\n');

// An explicit id outlives an edit that keeps its block's text; two ids on one block are refused.
const headings = '{#a}\n## Eins\n\n{#b}\n## Zwei\n';
check(headings, ({ select, key }) => {
    select('Eins');
    key('Delete');
});
check(headings, ({ positions, commands, key }) => {
    commands.setTextSelection(positions('text', 'Zwei')[0]);
    key('Backspace');
});
check(headings, ({ positions, commands }) => {
    commands.setTextSelection({ from: positions('text', 'Eins')[0] + 2, to: positions('text', 'Zwei')[0] + 2 });
    commands.deleteSelection();
});
check('## Drei\n\n{#d}\n## Vier\n', ({ positions, commands, key }) => {
    commands.setTextSelection(positions('text', 'Vier')[0]);
    key('Backspace');
}, '{#d}\n== DreiVier\n');
check('## Gamma\n\n{#h4}\n## Delta\n', ({ positions, commands }) => {
    commands.setTextSelection({ from: positions('text', 'Gamma')[0] + 3, to: positions('text', 'Delta')[0] + 2 });
    commands.insertContent('x');
}, '{#h4}\n== Gamxlta\n');

// A code block never takes a block's images, math or inline notes along silently.
check('Text ![a](a.png) und^[Notiz] Ende.\n', ({ select, commands }) => {
    select('Text ');
    commands.toggleCodeBlock();
});
check('```\ncode\n```\n\nRead ![img](a.png) afterwards\n', ({ select, key }) => {
    select('code');
    key('Delete');
});
check('```\ncode\n```\n\nRead ![img](a.png) afterwards\n', ({ positions, commands, key }) => {
    commands.setTextSelection(positions('text', 'Read ')[0]);
    key('Backspace');
});
check('Plain text\n', ({ select, commands }) => {
    select('Plain text');
    commands.toggleCodeBlock();
}, '```\nPlain text\n```\n');

// Intentional id edits and undo, conversions over a selection, line breaks into code.
check('{#old}\n## Title\n', ({ commands, select }) => {
    select('Title');
    commands.updateAttributes('heading', { carve: { attrs: { id: 'new' } } });
}, '{#new}\n== Title\n');
check('## Title\n', ({ commands, select }) => {
    select('Title');
    commands.updateAttributes('heading', { carve: { attrs: { id: 'x' } } });
    commands.undo();
});
check('Text ![a](a.png) Ende.\n', ({ commands, positions }) => {
    commands.setTextSelection({ from: positions('text', 'Text ')[0], to: positions('text', ' Ende.')[0] + 6 });
    commands.toggleCodeBlock();
});
check('One\\\nTwo\n', ({ select, commands }) => {
    select('One');
    commands.toggleCodeBlock();
}, '```\nOne\nTwo\n```\n');
check('## Title\n', ({ commands, select }) => {
    select('Title');
    commands.insertContent('X');
    commands.updateAttributes('heading', { carve: { attrs: { id: 'x' } } });
    commands.undo();
});

check('X ![a](a.png) Text\n', ({ positions, commands }) => {
    commands.setTextSelection({ from: positions('image')[0], to: positions('text', ' Text')[0] + 5 });
    commands.toggleCodeBlock();
});
check('X ![a](a.png) Text\n', ({ positions, commands }) => {
    commands.setNodeSelection(positions('image')[0]);
    commands.toggleCodeBlock();
});
check('```\ncode\n```\n\n![img](a.png)\n', ({ select, key }) => {
    select('code');
    key('Delete');
});
check('{#old}\n## Title\n', ({ commands, select, view }) => {
    select('Title');
    view.dispatch(view.state.tr);
    commands.command(({ tr }) => {
        const pos = 0;
        const node = tr.doc.nodeAt(pos);
        tr.setNodeMarkup(pos, undefined, { ...node.attrs, carve: { ...node.attrs.carve, attrs: { id: 'new' } } });
        tr.insertText('!', 1 + node.content.size);
        return true;
    });
}, '{#new}\n== Title!\n');
check('## Eins\n\n{#b}\n## Zwei\n\n{#c}\n## Drei\n', ({ positions, commands }) => {
    const second = positions('text', 'Zwei')[0] - 1;
    const third = positions('text', 'Drei')[0] - 1;
    commands.command(({ tr }) => {
        tr.join(third);
        tr.join(second);
        return true;
    });
});

check('| Zelle |\n\n{#h}\n## Titel\n', ({ positions, commands }) => {
    commands.setTextSelection({ from: positions('text', 'Zelle')[0] + 2, to: positions('text', 'Titel')[0] + 2 });
    commands.deleteSelection();
});
check('%% note\n\nText %% tail\n', ({ positions, commands, key }) => {
    commands.setTextSelection(positions('text', 'Text')[0]);
    key('Backspace');
});

// An anchor never moves into a comment; deleting a table beside code is no join.
check('%% note\n\n{#h}\n## Titel\n', ({ positions, commands, key }) => {
    commands.setTextSelection(positions('text', 'Titel')[0]);
    key('Backspace');
});
check('| ![i](i.png) |\n\n```\ncode\n```\n', ({ positions, commands }) => {
    commands.setTextSelection(positions('image')[0]);
    commands.deleteTable();
}, '```\ncode\n```\n');

// A list toggle keeps both anchors; Backspace before an image after code is refused.
check('{#h}\n## Title\n\n{#q}\n- one\n', ({ select, commands }) => {
    select('Title');
    commands.toggleBulletList();
}, '{#q}\n- {#h}\n  Title\n- one\n');
check('```\ncode\n```\n\n![img](a.png)\n', ({ positions, commands, key }) => {
    commands.setTextSelection(positions('image')[0]);
    key('Backspace');
});
// A list toggle over blocks with ids resets them before wrapping (clearNodes): the ids
// stay, also through a later heading over some of the items.
check('{#a}\n## Eins\n\n{#b .x}\nZwei\n\n{#c}\n> Quote\n', ({ commands, view }) => {
    commands.selectAll();
    commands.toggleBulletList();
    const end = view.state.doc.content.size;
    commands.setTextSelection({ from: 9, to: Math.min(end - 3, 20) });
    commands.toggleHeading({ level: 2 });
}, '- {#a}\n  Eins\n\n{#b .x}\nZwei\n\n{#c}\n== Quote\n');

check('{#old}\n## Title\n', ({ select, commands }) => {
    select('Title');
    commands.command(({ tr, commands: chained }) => {
        const node = tr.doc.nodeAt(0);
        tr.setNodeMarkup(0, undefined, { ...node.attrs, carve: { ...node.attrs.carve, attrs: { id: 'new' } } });
        return chained.toggleBlockquote();
    });
}, '> {#new}\n> == Title\n');
check('> ```\n> code\n> ```\n>\n> Text ![i](i.png)\n\nAfter\n', ({ select, commands }) => {
    select('code');
    commands.deleteNode('blockquote');
}, 'After\n');
// A paragraph ending in a hard break joined into code keeps its anchor.
check('```\ncode\n```\n\n{#p}\nText\\\n', ({ positions, commands, key }) => {
    commands.setTextSelection(positions('text', 'Text')[0]);
    key('Backspace');
}, '{#p}\n```\ncodeText\n```\n');
// Deleting a selection from code through an image inside a quote deletes the image.
check('```\ncode\n```\n\n> Pic ![i](i.png) rest\n', ({ positions, commands }) => {
    commands.setTextSelection({ from: positions('text', 'code')[0] + 2, to: positions('text', ' rest')[0] });
    commands.deleteSelection();
}, '```\nco rest\n```\n');
// A source line break does not become part of the word in code: refused.
check('One\nTwo\n', ({ select, commands }) => {
    select('One');
    commands.toggleCodeBlock();
});
// Visible text never moves into a comment, raw block or frontmatter (#1140);
// text typed inside one stays.
for (const hiddenSource of ['%% note\n\nVisible\n', '```=html\n<b>x</b>\n```\n\nVisible\n', '---\ntitle: T\n---\n\nVisible\n']) {
    check(hiddenSource, ({ positions, commands, key }) => {
        commands.setTextSelection(positions('text', 'Visible')[0]);
        key('Backspace');
    });
}
check('%% note\n\nVisible\n', ({ select, commands }) => {
    select('note');
    commands.insertContent(' more');
}, '%% note more\n\nVisible\n');
check('```\ncode\n```\n\nVisible\n', ({ positions, commands, key }) => {
    commands.setTextSelection(positions('text', 'Visible')[0]);
    key('Backspace');
}, '```\ncodeVisible\n```\n');
// The join is judged by its boundary, not the caret: joinBackward is refused;
// a frontmatter edit with the caret in the body and a whole replacement are not.
check('%% note\n\nVisible\n', ({ positions, commands }) => {
    commands.setTextSelection(positions('text', 'Visible')[0]);
    commands.joinBackward();
});
check('---\ntitle: T\n---\n\nBody\n', ({ positions, commands, view }) => {
    commands.setTextSelection(positions('text', 'Body')[0]);
    const pos = 0;
    const node = view.state.doc.nodeAt(pos);
    view.dispatch(view.state.tr.replaceWith(pos + 1, pos + node.nodeSize - 1, view.state.schema.text('title: Longer\nauthor: A')));
}, '---\ntitle: Longer\nauthor: A\n---\n\nBody\n');
check('%% hi\n\nBody\n\n%% longer\n\nTail\n', ({ positions, commands, copy, paste, view }) => {
    const [html, text] = copy(positions('text', 'longer')[0], positions('text', 'Tail')[0] + 4);
    commands.selectAll();
    paste(html, text);
}, '%% longer\n\nTail\n');
check('%% Long comment\n\nVisible\n', ({ positions, commands, key }) => {
    commands.setTextSelection({ from: positions('text', 'Long comment')[0] + 5, to: positions('text', 'Visible')[0] + 2 });
    key('Backspace');
});
check('%% note\n\nBody\n\nVisible\n', ({ positions, commands, key }) => {
    commands.setTextSelection({ from: positions('text', 'note')[0] + 2, to: positions('text', 'Visible')[0] + 2 });
    key('Backspace');
});
check('%% note\n\nVisible\\\n', ({ positions, commands, key }) => {
    commands.setTextSelection(positions('text', 'Visible')[0]);
    key('Backspace');
});
check('%% note\n\nVisible\n', ({ positions, commands }) => {
    const at = positions('text', 'Visible')[0];
    commands.command(({ tr }) => {
        tr.delete(at + 6, at + 7);
        tr.delete(at - 3, at + 1);
        return true;
    });
});
// An attribute update and a join in one transaction: the transaction is refused.
check('```=html\n<b>x</b>\n```\n\nVisible\n', ({ positions, commands, view }) => {
    commands.setTextSelection(positions('text', 'Visible')[0]);
    let joinRan = false;
    commands.command(({ tr, commands: chained }) => {
        const node = tr.doc.nodeAt(0);
        tr.setNodeMarkup(0, undefined, { ...node.attrs, carve: { ...node.attrs.carve, format: 'latex' } });
        joinRan = chained.joinBackward();
        return true;
    });
    if (!joinRan) throw Error('the join did not run');
});
// A pasted comment does not absorb the unselected rest of the line it lands in.
check('One\n\n%% note\n\nVisible\n', ({ positions, commands, copy, paste }) => {
    const [html, text] = copy(positions('text', 'One')[0] + 1, positions('text', 'note')[0] + 2);
    commands.setTextSelection(positions('text', 'Visible')[0] + 2);
    paste(html, text);
}, 'One\n\n%% note\n\nVisible\n');
// A comment whose own text stays unchanged still may not take in the rest of a later paragraph.
check('%% A note\n', ({ positions, commands, view }) => {
    commands.setTextSelection(view.state.doc.firstChild.nodeSize - 1);
    commands.exitCode();
    commands.insertContent('Take note');
    commands.splitBlock();
    commands.insertContent('Other');
    commands.setTextSelection({ from: positions('text', 'A note')[0] + 2, to: positions('text', 'Take note')[0] + 5 });
    commands.deleteSelection();
}, '%% A note\n\nTake note\n\nOther\n');
// A one-character rest after the pasted comment stays visible too.
check('One\n\n%% note\n\nVis\n', ({ positions, commands, copy, paste }) => {
    const [html, text] = copy(positions('text', 'One')[0] + 1, positions('text', 'note')[0] + 2);
    commands.setTextSelection(positions('text', 'Vis')[0] + 2);
    paste(html, text);
});
