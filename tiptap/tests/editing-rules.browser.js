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
    function paste(html, text = '') {
        const clipboardData = new DataTransfer();
        if (html) clipboardData.setData('text/html', html);
        clipboardData.setData('text/plain', text);
        view.dom.dispatchEvent(new ClipboardEvent('paste', { clipboardData, bubbles: true, cancelable: true }));
    }
    try {
        edit({ commands, view, positions, select, key, paste });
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
