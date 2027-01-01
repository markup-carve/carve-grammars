import { Editor, Extension } from '@tiptap/core';
import * as engine from '@markup-carve/carve';
import { DOMParser as ModelParser, DOMSerializer, Fragment, Slice } from '@tiptap/pm/model';
import { NodeSelection, Plugin, TextSelection } from '@tiptap/pm/state';
import { CellSelection } from '@tiptap/pm/tables';
import { ReplaceAroundStep } from '@tiptap/pm/transform';
import { CarveKit, carveToProseMirror, serializeToCarve } from '../index.js';

function check(source, edit, expected = source, options = {}, editorProps = {}) {
    const editor = new Editor({ editorProps, extensions: [CarveKit.configure(options)], content: carveToProseMirror(source, { engine }) });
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
        // A text selection cannot end behind a block without text.
        if (from === 0 && to === view.state.doc.content.size) commands.selectAll();
        else if (to !== undefined) commands.setTextSelection({ from, to });
        else if (from !== undefined) commands.setNodeSelection(from);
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
        edit({ editor, commands, view, positions, select, key, paste, copy });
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
    // A cell takes both line breaks, the other lines none.
    }, /^\|/.test(source) ? source.replace('X |', 'X\\ |\n+ \\  |') : source);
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
}, '| 1Eins\\ |\n+ [Link](https://example.com) ![X](x.png) Zwei |\n');
check('::: note "News"\nBody\n:::\n', ({ select, paste }) => {
    select('News');
    paste('<table><tr><td>X</td><td>Y</td></tr></table>');
}, '::: note "NewsX Y"\nBody\n:::\n');
check('Here\n', ({ select, paste }) => {
    select('Here');
    paste('<table><tr><td>First<br>Second</td><td><p>Eins</p><p>Zwei</p></td></tr></table>');
}, 'Here\n\n| First\\ | Eins Zwei |\n+ Second | |\n');
check(figure + '\n|= A |\n| 1 |\n', ({ select, key, commands }) => {
    select('Author');
    key('Enter');
    commands.insertContent('After');
    select('1');
    key('Enter');
    commands.insertContent('2');
}, figure + '\nAfter\n\n|= A |\n| 1 |\n| 2 |\n');

// Formatting a whole document skips the media lines, which Carve writes plain.
check('a\n\n![a](a.png)\n%% keep\n^ Author\n\n$$`x`\n^ Formula\n', ({ commands }) => {
    commands.selectAll();
    commands.toggleBold();
}, '*a*\n\n![a](a.png)\n%% keep\n^ *Author*\n\n$$`x`\n^ *Formula*\n');
check(figure, ({ commands }) => {
    commands.selectAll();
    commands.setLink({ href: 'https://example.com' });
}, '![a](a.png)\n^ [Author](https://example.com)\n');
check('a\n\n![a](a.png)\n^ Author\n\n| b |\n\nEnd\n', ({ commands }) => {
    commands.selectAll();
    commands.toggleHeading({ level: 2 });
}, '== a\n\n![a](a.png)\n^ Author\n\n| b |\n\n== End\n');
check('![a](a.png)\n^ Author\n\nNext words\n', ({ positions, commands, paste }) => {
    commands.setTextSelection({ from: positions('text', 'Author')[0] + 2, to: positions('text', 'Next words')[0] + 4 });
    paste('<p>uu</p><p>vv</p>');
}, '![a](a.png)\n^ Auuu vv words\n');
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
check(figure, ({ positions, commands, view }) => {
    commands.setNodeSelection(positions('image')[0]);
    const { from, to } = view.state.selection;
    view.someProp('handleTextInput', handler => handler(view, from, to, 'New'));
}, 'New\n');
// The comment lines of a figure can go one by one; the figure stays.
for (const [type, index, expected] of [['carveInline', 0, '![a](a.png)\n%% two\n^ Cap\n'], ['carveInline', 1, '![a](a.png)\n%% one\n^ Cap\n'],
    ['carveSoftBreak', 1, '![a](a.png)\n%% one\n%% two\n^ Cap\n']]) {
    check('![a](a.png)\n%% one\n%% two\n^ Cap\n', ({ positions, commands }) => {
        commands.setNodeSelection(positions(type)[index]);
        commands.deleteSelection();
    }, expected);
}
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
// The schema itself keeps marks off a figure's image.
if (unguarded.state.doc.firstChild.firstChild.firstChild.marks.length) throw Error('marked image in a figure');
unguarded.destroy();

check('| a | b |\n', ({ positions, commands, paste }) => {
    const [anchorCell, headCell] = positions('tableCell');
    commands.setCellSelection({ anchorCell, headCell });
    paste('<p>One</p><p>Two</p>');
}, '| One Two | One Two |\n');
check('| a |\n', ({ select, paste }) => {
    select('a');
    paste('<table><tr><td>One<br>Two</td><td>Three</td></tr></table>');
}, '| One\\ | Three |\n+ Two | |\n');
// A pasted `<br>` stays a line break in a cell. Each starts a continuation row, outside every mark.
check('| a | b |\n', ({ select, paste }) => {
    select('a');
    paste('<b>One<br>Two</b><br><br>Three<br>');
}, '| a{*One*}\\ | b |\n+ *Two*\\ | |\n+ \\ | |\n+ Three | |\n');
check('| xy |\n', ({ positions, commands, paste }) => {
    commands.setTextSelection(positions('text', 'xy')[0] + 1);
    paste('<p><br>b<br><br></p>');
}, '| x\\ |\n+ b\\ |\n+ y |\n');
check('| a | b |\n', ({ positions, commands, paste }) => {
    const [anchorCell, headCell] = positions('tableCell');
    commands.setCellSelection({ anchorCell, headCell });
    paste('<p>One<br>Two</p>');
}, '| One\\ | One\\ |\n+ Two | Two |\n');
check('| a\\ | c |\n+ *b* | |\n', ({ positions, copy, select, paste }) => {
    const [from] = positions('text', 'a');
    const [to] = positions('text', 'b');
    const copied = copy(from, to + 1);
    select('c');
    paste(...copied);
}, '| a\\ | ca\\ |\n+ *b* | *b* |\n');
// Copied rows keep theirs.
check('| a\\ | c |\n+ b | |\n\nEnd\n', ({ positions, commands, view, paste }) => {
    const [anchorCell, headCell] = positions('tableCell');
    commands.setCellSelection({ anchorCell, headCell });
    const clipboardData = new DataTransfer();
    view.dom.dispatchEvent(new ClipboardEvent('copy', { clipboardData, bubbles: true, cancelable: true }));
    commands.setTextSelection(positions('text', 'End')[0] + 3);
    paste(clipboardData.getData('text/html'));
}, '| a\\ | c |\n+ b | |\n\nEnd\n\n| a\\ | c |\n+ b | |\n');
// Two halves of a note would be two notes, and of a span with an id two of that id.
for (const [source, saved] of [['^[x\\\ny]', '^[x y]'], ['[x\\\ny]{#i}', '[x y]{#i}']]) check(`${source}\n\n| c |\n`, ({ positions, copy, select, paste }) => {
    const [from] = positions('text', 'x');
    const copied = copy(from, from + 3);
    select('c');
    paste(...copied);
}, `${source}\n\n| c${saved} |\n`);
// The break before the rest of a span with an id is a space in it.
check('[x\\\ny]{#i} b\n\n| c |\n', ({ positions, copy, select, paste }) => {
    const [from] = positions('text', 'x');
    const [first, second] = [copy(from, from + 1), copy(from + 1, from + 3)];
    select('c');
    paste(...first);
    paste(...second);
}, '[x\\\ny]{#i} b\n\n| c[x y]{#i} |\n');
check('![a](a.png)\n^ X\n', ({ select, paste }) => {
    select('X');
    paste('One<br>Two');
}, '![a](a.png)\n^ XOne Two\n');
// The last breaks of a cell show nothing in HTML.
for (const [cell, saved] of [['\n<br>\n', '|'], ['a<br> ', 'a |'], ['<span>a<br></span>', 'a |'], ['a<br><b>b</b><br><br>', 'a\\ |\n+ *b* |']]) check('X\n', ({ select, paste }) => {
    select('X');
    paste(`<table><tr><td>${cell}</td></tr></table>`);
}, `X\n\n| ${saved}\n`);
check('| [mm nn]{#j} |\n', ({ positions, commands, copy, paste }) => {
    const [from] = positions('text', 'mm nn');
    const [html] = copy(from, from + 1);
    commands.setTextSelection({ from: from + 1, to: from + 2 });
    paste(html.replace('>m<', '>m<br><'));
});
check('| a\\ |\n+ [mm nn]{#j} |\n', ({ positions, commands, copy, paste }) => {
    const [from] = positions('text', 'mm nn');
    const copied = copy(from - 1, from + 2);
    commands.setTextSelection(from + 4);
    paste(...copied);
}, '| a\\ |\n+ [mm n mmn]{#j} |\n');
// Breaks that a row of the table has no room for become spaces, so the document can be saved.
{
    const row = (first, columns) => `| ${first} |${' d |'.repeat(columns - 1)}\n`;
    const line = (count) => `b${'<br>c'.repeat(count)}`;
    for (const [count, times, broken] of [[100, 1, true], [101, 1, false], [50, 2, true], [51, 2, false]]) {
        const editor = new Editor({ extensions: [CarveKit], content: carveToProseMirror(row('a', 101), { engine }) });
        editor.commands.setTextSelection(4);
        for (let time = 0; time < times; time++) {
            const clipboardData = new DataTransfer();
            clipboardData.setData('text/html', line(count));
            editor.view.dom.dispatchEvent(new ClipboardEvent('paste', { clipboardData, bubbles: true, cancelable: true }));
        }
        const rows = serializeToCarve(editor.getJSON(), { engine }).split('\n').length - 1;
        if (rows !== 1 + (broken ? count * times : count * (times - 1))) throw Error(`${count} breaks ${times} times gave ${rows} rows`);
        editor.destroy();
    }
    // Pasted at the last of 101 columns, the table of 101 columns makes one of 201.
    for (const [count, source, saved] of [[100, 'X\n', 101], [101, 'X\n', 1], [49, row('a', 101), 50], [60, row('a', 101), 1]]) {
        const editor = new Editor({ extensions: [CarveKit], content: carveToProseMirror(source, { engine }) });
        editor.commands.setTextSelection(editor.state.doc.firstChild.nodeSize - 3);
        const clipboardData = new DataTransfer();
        clipboardData.setData('text/html', `<table><tr><td>${line(count)}</td>${'<td>d</td>'.repeat(100)}</tr></table>`);
        editor.view.dom.dispatchEvent(new ClipboardEvent('paste', { clipboardData, bubbles: true, cancelable: true }));
        const rows = serializeToCarve(editor.getJSON(), { engine }).split('\n').filter((text) => /^[|+]/.test(text)).length;
        if (rows !== saved) throw Error(`a pasted table with ${count} breaks gave ${rows} rows`);
        editor.destroy();
    }
    // Rows without a table count the cells that span down into them.
    const editor = new Editor({ extensions: [CarveKit], content: carveToProseMirror(row('a', 100), { engine }) });
    editor.commands.setTextSelection(editor.state.doc.firstChild.nodeSize - 3);
    const clipboardData = new DataTransfer();
    clipboardData.setData('text/html', `<tr data-pm-slice="1 1 []"><td rowspan="3" colspan="60">x</td></tr><tr><td rowspan="2" colspan="60">y</td></tr><tr><td>${line(60)}</td>${'<td>d</td>'.repeat(59)}</tr>`);
    editor.view.dom.dispatchEvent(new ClipboardEvent('paste', { clipboardData, bubbles: true, cancelable: true }));
    if (!serializeToCarve(editor.getJSON(), { engine }).includes('b c c')) throw Error('pasted rows kept their breaks');
    editor.destroy();
}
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

// A paste over a selection from a figure's media line into its caption or past
// the figure keeps every pasted line and the unselected rest.
const pictured = '![img](a.png)\n^ Caption\n\nNext\n';
const fromImage = ({ positions, commands }, to) => {
    commands.setTextSelection({ from: positions('image')[0], to });
};
check(pictured, (helpers) => {
    fromImage(helpers, helpers.positions('text', 'Caption')[0] + 1);
    helpers.paste('', 'abc\ndef');
}, 'abc\n\ndef\n\naption\n\nNext\n');
check(pictured, (helpers) => {
    fromImage(helpers, helpers.positions('text', 'Next')[0] + 2);
    helpers.paste('', 'foo\nbar');
}, 'foo\n\nbarxt\n');
check(pictured, (helpers) => {
    fromImage(helpers, helpers.positions('text', 'Caption')[0] + 1);
    helpers.paste('one <strong>two</strong>');
}, 'one *two*\n\naption\n\nNext\n');
check(pictured, (helpers) => {
    helpers.commands.setTextSelection({ from: helpers.positions('image')[0] + 1, to: helpers.positions('text', 'Caption')[0] + 1 });
    helpers.paste('', 'abc');
}, '![img](a.png)\n\nabc\n\naption\n\nNext\n');
check(pictured, (helpers) => {
    fromImage(helpers, helpers.positions('text', 'Next')[0] + 2);
    helpers.paste('', 'foo\nbar');
    helpers.commands.insertContent('!');
}, 'foo\n\nbar!xt\n');

// Copied figures and ids paste as the document can take them.
check('![img](a.png)\n^ Caption\n\nNext\n\nZiel\n', ({ positions, commands, copy, paste }) => {
    const [html, text] = copy(positions('text', 'Caption')[0] + 2, positions('text', 'Next')[0] + 2);
    commands.setTextSelection(positions('text', 'Ziel')[0] + 4);
    paste(html, text);
}, '![img](a.png)\n^ Caption\n\nNext\n\nZielption\n\nNe\n');
check('![img](a.png)\n^ Caption\n\nZiel\n', ({ positions, commands, copy, paste }) => {
    const [html, text] = copy(positions('image')[0], positions('text', 'Caption')[0] + 7);
    commands.setTextSelection(positions('text', 'Ziel')[0] + 4);
    paste(html, text);
}, '![img](a.png)\n^ Caption\n\nZiel\n\n![img](a.png)\n^ Caption\n');
check('Vorher\n\n{#test}\n## Test\n\nNext\n', ({ positions, commands, copy, paste }) => {
    const [html, text] = copy(positions('text', 'Vorher')[0] + 6, positions('text', 'Next')[0] + 2);
    commands.setTextSelection(positions('text', 'Next')[0] + 4);
    paste(html, text);
}, 'Vorher\n\n{#test}\n## Test\n\nNext\n\n== Test\n\nNe\n');

// Review cases: intentional id edits and undo, pastes that replace their
// original, block structure and caption numbers in figure pastes, conversions
// over a selection, line breaks into code, and a second figure at the boundary.
check('{#old}\n## Title\n', ({ commands, select }) => {
    select('Title');
    commands.updateAttributes('heading', { carve: { attrs: { id: 'new' } } });
}, '{#new}\n== Title\n');
check('## Title\n', ({ commands, select }) => {
    select('Title');
    commands.updateAttributes('heading', { carve: { attrs: { id: 'x' } } });
    commands.undo();
});
check('{#old}\n## Title\n', ({ commands, copy, paste, view }) => {
    const [html, text] = copy(0, view.state.doc.content.size);
    commands.selectAll();
    paste(html, text);
});
check(pictured, (helpers) => {
    fromImage(helpers, helpers.positions('text', 'Caption')[0] + 1);
    helpers.paste('<hr>');
}, '***\n\naption\n\nNext\n');
check(pictured, (helpers) => {
    fromImage(helpers, helpers.positions('text', 'Caption')[0] + 1);
    helpers.paste('<table><tr><td>X</td><td>Y</td></tr></table>');
}, '| X | Y |\n\naption\n\nNext\n');
check('![a](a.png)\n^ Fig #: hi\n\n![b](b.png)\n^ Other\n', ({ positions, commands, copy, paste }) => {
    const [html, text] = copy(positions('image')[0], positions('text', ': hi')[0] + 4);
    commands.setTextSelection({ from: positions('image')[1], to: positions('text', 'Other')[0] + 1 });
    paste(html, text);
}, '![a](a.png)\n^ Fig #: hi\n\n![a](a.png)\n^ Fig #: hi\n\nther\n');
check('Text ![a](a.png) Ende.\n', ({ commands, positions }) => {
    commands.setTextSelection({ from: positions('text', 'Text ')[0], to: positions('text', ' Ende.')[0] + 6 });
    commands.toggleCodeBlock();
});
check('One\\\nTwo\n', ({ select, commands }) => {
    select('One');
    commands.toggleCodeBlock();
}, '```\nOne\nTwo\n```\n');
check('![a](a.png)\n^ A\n\n![b](b.png)\n^ B\n', ({ positions, commands, paste }) => {
    commands.setTextSelection({ from: positions('image')[0], to: positions('image')[1] });
    paste('', 'Hey');
}, 'Hey\n\n![b](b.png)\n^ B\n');
check('## Title\n', ({ commands, select }) => {
    select('Title');
    commands.insertContent('X');
    commands.updateAttributes('heading', { carve: { attrs: { id: 'x' } } });
    commands.undo();
});

// Review round 2 cases.
check('{#h}\n## Title\n', ({ positions, commands, copy, paste }) => {
    const from = positions('text', 'Title')[0];
    const [html, text] = copy(from, from + 5);
    commands.setTextSelection({ from, to: from + 5 });
    paste(html, text);
}, '{#h}\n## Title\n');
check('![a](a.png)\n^ Fig #: Caption\n\nNext\n', ({ positions, commands, copy, paste }) => {
    const [html, text] = copy(positions('text', 'Fig ')[0], positions('text', 'Next')[0] + 2);
    commands.setTextSelection(positions('text', 'Next')[0]);
    paste(html, text);
}, '![a](a.png)\n^ Fig #: Caption\n\nFig 1: Caption\n\nNeNext\n');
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
check('![img](a.png)\n^ Caption\n\n{#n}\n## Next\n', ({ positions, commands, paste }) => {
    commands.setTextSelection({ from: positions('image')[0] + 1, to: positions('text', 'Next')[0] + 2 });
    paste('', 'hi\nthere');
}, '![img](a.png)\n\nhi\n\nthere\n\n{#n}\n== xt\n');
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
check('![a](a.png)\n^ Fig #: Eins\n\n![b](b.png)\n^ Fig #: Zwei\n', ({ positions, commands, key, paste }) => {
    commands.setNodeSelection(positions('carveCaptioned')[0]);
    commands.deleteSelection();
    const image = positions('image')[0];
    commands.setTextSelection({ from: image, to: positions('text', 'Fig ')[0] + 4 });
    paste('', 'X');
}, 'X\n\n1: Zwei\n');
check(pictured, (helpers) => {
    helpers.commands.setTextSelection({ from: helpers.positions('image')[0], to: helpers.positions('text', 'Caption')[0] + 1 });
    helpers.paste('<hr>');
    helpers.commands.insertContent('typed');
}, '***\n\ntypedaption\n\nNext\n');

// Review round 3 cases.
check('![img](a.png)\n^ Caption\n\nZiel\n', ({ positions, commands, copy, paste }) => {
    const at = positions('text', 'Caption')[0];
    const [html, text] = copy(at + 1, at + 4);
    commands.setTextSelection(positions('text', 'Ziel')[0] + 4);
    paste(html, text);
}, '![img](a.png)\n^ Caption\n\nZielapt\n');
check('| Zelle |\n\n{#h}\n## Titel\n', ({ positions, commands }) => {
    commands.setTextSelection({ from: positions('text', 'Zelle')[0] + 2, to: positions('text', 'Titel')[0] + 2 });
    commands.deleteSelection();
});
check('> ![a](a.png)\n> ^ Innen\n\nNach\n\n![b](b.png)\n^ Ziel\n', ({ positions, commands, copy, paste }) => {
    const [html, text] = copy(positions('text', 'Innen')[0] + 1, positions('text', 'Nach')[0] + 2);
    commands.setTextSelection({ from: positions('image')[1], to: positions('text', 'Ziel')[0] + 1 });
    paste(html, text);
}, '> ![a](a.png)\n> ^ Innen\n\nNach\n\n> nnen\n\nNa\n\niel\n');
check('```\ncode\n```\n\n![a](a.png)\n^ Fig #: Caption\n', ({ positions, commands, paste }) => {
    commands.setTextSelection({ from: positions('image')[0], to: positions('text', 'Fig ')[0] + 1 });
    paste('', 'abc');
}, '```\ncode\n```\n\nabc\n\nig 1: Caption\n');
check('![a](a.png)\n^ Fig #: Eins\n\n![b](b.png)\n^ Fig #: Zwei\n\nZiel\n', ({ positions, commands, copy, paste }) => {
    commands.setNodeSelection(positions('carveCaptioned')[0]);
    commands.deleteSelection();
    const [html, text] = copy(positions('text', 'Fig ')[0], positions('text', 'Ziel')[0] + 2);
    commands.setTextSelection(positions('text', 'Ziel')[0] + 4);
    paste(html, text);
}, '![b](b.png)\n^ Fig #: Zwei\n\nZielFig 1: Zwei\n\nZi\n');
check('%% note\n\nText %% tail\n', ({ positions, commands, key }) => {
    commands.setTextSelection(positions('text', 'Text')[0]);
    key('Backspace');
});

// Review round 4 cases.
check('%% note\n\n{#h}\n## Titel\n', ({ positions, commands, key }) => {
    commands.setTextSelection(positions('text', 'Titel')[0]);
    key('Backspace');
});
check('| ![i](i.png) |\n\n```\ncode\n```\n', ({ positions, commands }) => {
    commands.setTextSelection(positions('image')[0]);
    commands.deleteTable();
}, '```\ncode\n```\n');
check('{.photo}\n![p](p.png)\n\nNach\n\n![img](a.png)\n^ Caption\n', ({ positions, commands, view, paste }) => {
    commands.setTextSelection({ from: 1, to: positions('text', 'Nach')[0] + 2 });
    const data = new DataTransfer();
    view.dom.dispatchEvent(new ClipboardEvent('copy', { clipboardData: data, bubbles: true, cancelable: true }));
    commands.setTextSelection({ from: positions('image')[1], to: positions('text', 'Caption')[0] + 1 });
    paste(data.getData('text/html'), data.getData('text/plain'));
}, '{.photo}\n![p](p.png)\n\nNach\n\n{.photo}\n![p](p.png)\n\nNa\n\naption\n');
check('![img](a.png)\n%% hey\n^ Caption\n', ({ positions, commands, paste }) => {
    commands.setTextSelection({ from: positions('image')[0] + 1, to: positions('text', 'Caption')[0] + 1 });
    paste('<hr>');
}, '![img](a.png)\n\n***\n\naption\n');

// Review round 5 cases.
check('{#h}\n## Title\n\n{#q}\n- one\n', ({ select, commands }) => {
    select('Title');
    commands.toggleBulletList();
}, '{#q}\n- {#h}\n  Title\n- one\n');
check('> ![a](a.png)\n> ^ Inner\n^ Outer\n\nNext\n', ({ positions, commands, copy, paste }) => {
    const [html, text] = copy(positions('text', 'Inner')[0] + 2, positions('text', 'Next')[0] + 1);
    commands.setTextSelection(positions('text', 'Next')[0] + 4);
    paste(html, text);
}, '> ![a](a.png)\n> ^ Inner\n^ Outer\n\nNext\n\n> ner\n^ Outer\n\nN\n');
check('- First\n  - Second\n\n![img](a.png)\n^ Caption\n', ({ positions, commands, copy, paste }) => {
    const at = positions('text', 'Second')[0];
    const [html, text] = copy(at + 1, at + 4);
    commands.setTextSelection({ from: positions('image')[0], to: positions('text', 'Caption')[0] + 1 });
    paste(html, text);
}, '- First\n  - Second\n\n\n\n- eco\n\naption\n');
check('%% hidden\n\n![img](a.png)\n^ Caption\n\nVisible\n', ({ positions, commands, copy, paste }) => {
    const [html, text] = copy(positions('carveComment')[0]);
    commands.setTextSelection({ from: positions('image')[0], to: positions('text', 'Visible')[0] + 1 });
    paste(html, text);
}, '%% hidden\n\n%% hidden\n\nisible\n');
check('Before\n\n{#h}\n> Title\n\nAfter\n', ({ positions, commands, copy, paste }) => {
    const [html, text] = copy(positions('text', 'Before')[0] + 2, positions('text', 'After')[0] + 2);
    commands.setTextSelection({ from: positions('text', 'Before')[0] + 2, to: positions('text', 'Title')[0] + 2 });
    paste(html, text);
}, 'Before\n\n{#h}\n> Title\n\nAftle\n\nAfter\n');
check('{#h}\n## Heading\n\nNext\n', ({ positions, commands, copy, paste }) => {
    const [html, text] = copy(positions('text', 'Heading')[0], positions('text', 'Next')[0] + 4);
    const at = positions('text', 'Heading')[0];
    commands.setTextSelection({ from: at, to: at + 7 });
    paste(html, text);
}, '{#h}\n## Heading\n\nNext\n\nNext\n');
check('```\ncode\n```\n\n![img](a.png)\n', ({ positions, commands, key }) => {
    commands.setTextSelection(positions('image')[0]);
    key('Backspace');
});
check('![a](a.png)\n^ Eq $`x` #: one\n\n![b](b.png)\n^ Eq $`y` #: two\n\nZiel\n', ({ positions, commands, copy, paste }) => {
    const [html, text] = copy(positions('text', ': two')[0] - 1, positions('text', 'Ziel')[0] + 1);
    commands.setTextSelection(positions('text', 'Ziel')[0] + 4);
    paste(html, text);
}, '![a](a.png)\n^ Eq $`x` #: one\n\n![b](b.png)\n^ Eq $`y` #: two\n\nZiel1: two\n\nZ\n');
// A list toggle over blocks with ids resets them before wrapping (clearNodes): the ids
// stay, also through a later heading over some of the items.
check('{#a}\n## Eins\n\n{#b .x}\nZwei\n\n{#c}\n> Quote\n', ({ commands, view }) => {
    commands.selectAll();
    commands.toggleBulletList();
    const end = view.state.doc.content.size;
    commands.setTextSelection({ from: 9, to: Math.min(end - 3, 20) });
    commands.toggleHeading({ level: 2 });
}, '- {#a}\n  Eins\n\n{#b .x}\nZwei\n\n{#c}\n== Quote\n');

// Review round 6 cases.
check('![img](a.png)\n^ Caption\n\n| Target | Other |\n', ({ positions, commands, paste }) => {
    commands.setTextSelection({ from: positions('image')[0], to: positions('text', 'Target')[0] + 2 });
    paste('<hr>');
}, '***\n\n| rget | Other |\n');
check('> - Eins\n>   - Zwei\n^ Caption\n\nZiel\n', ({ positions, commands, copy, paste }) => {
    const [html, text] = copy(positions('text', 'Zwei')[0] + 1, positions('text', 'Caption')[0] + 3);
    commands.setTextSelection(positions('text', 'Ziel')[0] + 4);
    paste(html, text);
}, '> - Eins\n>   - Zwei\n^ Caption\n\nZielwei\n\nCap\n');
check('Before\n\n{#h}\n## Title\n\nAfter\n', ({ positions, commands, copy, paste }) => {
    const [html, text] = copy(positions('text', 'Before')[0] + 6, positions('text', 'After')[0] + 2);
    commands.setTextSelection(positions('text', 'Title')[0]);
    paste(html, text);
}, 'Before\n\n{#h}\n## Title\n\nAfTitle\n\nAfter\n');
check('- Eins\n  - Zwei\n\n  ***\n\n  Drei\n\n![img](a.png)\n^ Caption\n', ({ positions, commands, copy, paste }) => {
    const [html, text] = copy(positions('text', 'Zwei')[0] + 1, positions('text', 'Drei')[0] + 2);
    commands.setTextSelection({ from: positions('image')[0], to: positions('text', 'Caption')[0] + 1 });
    paste(html, text);
}, '- Eins\n  - Zwei\n\n  ***\n\n  Drei\n\n\n\n- wei\n\n***\n\nDr\n\naption\n');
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
    check(hiddenSource, ({ positions, commands, key, view }) => {
        commands.setTextSelection(positions('text', 'Visible')[0]);
        key('Backspace');
        if (!(view.state.selection instanceof NodeSelection)) throw Error('Backspace did not select the block');
        commands.joinBackward();
    });
    check(hiddenSource, ({ positions, commands, key }) => {
        commands.setTextSelection(positions('text', 'Visible')[0]);
        key('Backspace');
        key('Backspace');
    }, 'Visible\n');
}
check('Visible\n\n%% note\n', ({ select, key, view }) => {
    select('Visible');
    key('Delete');
    if (!(view.state.selection instanceof NodeSelection)) throw Error('Delete did not select the block');
});
check('%% note\n\nVisible\n', ({ commands, view }) => {
    commands.setNodeSelection(0);
    view.someProp('handleTextInput', handler => handler(view, 0, 1, 'x'));
}, '%% note\n\nx\n\nVisible\n');
check('%% note\n\nVisible\n', ({ commands }) => {
    commands.setNodeSelection(0);
    commands.insertContent('x');
}, '%% note\n\nx\n\nVisible\n');
// A definition list has no place for a paragraph, so it goes behind the list.
for (const act of [({ view }) => view.someProp('handleTextInput', handler => handler(view, 0, 1, 'x')), ({ commands }) => commands.insertContent('x'), ({ paste }) => paste('', 'x')]) {
    check(':: term\n\n%% note\n: desc\n', (tools) => {
        tools.commands.setNodeSelection(tools.positions('carveComment')[0]);
        act(tools);
    }, ':: term\n\n%% note\n: desc\n\nx\n');
}
check('%% note\n\nVisible\n', ({ positions, commands }) => {
    commands.setTextSelection(positions('text', 'Visible')[0]);
    if (!commands.joinBackward()) throw Error('the rules apply although they are off');
}, 'Visible\n', { editingRules: false });
// A command right after loading, before the editor reports that it was created.
for (const source of ['---\ntitle: T\n---\n\nBody\n', '---\ntitle: T\n---\n']) {
    const fresh = new Editor({ extensions: [CarveKit], content: carveToProseMirror(source, { engine }) });
    fresh.commands.insertContent('Hello');
    const saved = serializeToCarve(fresh.getJSON(), { engine });
    if (saved !== source.replace(/---\n(\nBody\n)?$/, '---\n\nHello\n$1')) throw Error(`the first insertion: ${saved}`);
    fresh.destroy();
}
// Plain text goes in as it is, and what the host wants reported is reported.
for (const text of ['List<T>', '&amp;']) {
    const given = new Editor({ extensions: [CarveKit], content: carveToProseMirror(figure, { engine }) });
    given.commands.setNodeSelection(2);
    given.commands.insertContent(text);
    if (given.state.doc.firstChild.textContent !== text) throw Error(`inserted ${given.state.doc}`);
    given.destroy();
}
check('%% note\n\nVisible\n', ({ commands, paste }) => {
    commands.setNodeSelection(0);
    paste('', 'Hello');
}, '%% note\n\nHello\n\nVisible\n');
// Inline content a command inserts into a figure's line stands beside the figure, or over it when the image is selected.
const symbol = { type: 'carveInline', attrs: { carve: { type: 'symbol', name: 'smile' } } };
for (const [offset, content, expected] of [[1, 'New', figure + '\nNew\n'], [0, 'New', 'New\n\n' + figure], [1, symbol, figure + '\n:smile:\n']]) {
    check(figure, ({ positions, commands }) => {
        commands.setTextSelection(positions('image')[0] + offset);
        commands.insertContent(content);
    }, expected);
}
check(figure, ({ positions, commands }) => {
    commands.setNodeSelection(positions('image')[0]);
    commands.insertContent('New');
}, 'New\n');
// A range over the image, as Shift and an arrow key make it, is replaced like the selected image.
check(figure, ({ positions, commands, view }) => {
    const at = positions('image')[0];
    commands.setTextSelection({ from: at, to: at + 1 });
    view.someProp('handleTextInput', handler => handler(view, at, at + 1, 'New'));
}, 'New\n');
// The comment lines of a replaced image stay.
for (const write of [({ view }, at) => view.someProp('handleTextInput', handler => handler(view, at, at + 1, 'New')), ({ commands }) => commands.insertContent('New')]) {
    check('{#fig .wide}\n![a](a.png)\n%% why\n^ Cap\n', (tools) => {
        const at = tools.positions('image')[0];
        tools.commands.setNodeSelection(at);
        write(tools, at);
        tools.commands.insertContent('!');
    }, '{#fig .wide}\nNew!\n%% why\n');
}
// A range that starts in a figure's line keeps all text behind it, and none of it moves into the caption.
for (const [offset, text, act, expected] of [
    [0, 'Cap', ({ key }) => key('Backspace'), 'ap\n\n- Body\n'], [1, 'Cap', ({ key }) => key('Backspace'), '![a](a.png)\n^ ap\n\n- Body\n'],
    [1, 'Cap', ({ commands }) => commands.insertContent('x'), '![a](a.png)\n^ xap\n\n- Body\n'], [1, 'Body', ({ key }) => key('Backspace'), '![a](a.png)\n\n- ody\n'],
    [1, 'Body', ({ commands }) => commands.insertContent('x')],
]) {
    check('![a](a.png)\n^ Cap\n\n- Body\n', (tools) => {
        tools.commands.setTextSelection({ from: tools.positions('image')[0] + offset, to: tools.positions('text', text)[0] + 1 });
        act(tools);
    }, expected);
}
check('%% note\n\nVisible\n', ({ commands, view }) => {
    for (const init of [{ shiftKey: true }, { ctrlKey: true }]) {
        commands.setNodeSelection(0);
        view.someProp('handleKeyDown', handler => handler(view, new KeyboardEvent('keydown', { key: 'Enter', ...init })));
    }
});
// Text typed over a selection from behind the image into the next block joins that block, not the caption.
check(figure + '\nBody\n', ({ positions, commands, view }) => {
    const from = positions('image')[0] + 1, to = positions('text', 'Body')[0] + 1;
    commands.setTextSelection({ from, to });
    view.someProp('handleTextInput', handler => handler(view, from, to, 'x'));
}, '![a](a.png)\n\nxody\n');
// A wrapper's id stays with a raw block changed in the same chain, and no id goes to an empty paragraph nobody saves.
check('{#r}\n> ```=html\n> <b>x</b>\n> ```\n', ({ editor, positions }) => {
    editor.chain().setNodeSelection(positions('carveRawBlock')[0]).updateAttributes('carveRawBlock', { value: 'changed\n' }).toggleBlockquote().run();
}, '{#r}\n```=html\nchanged\n```\n');
check('{#q}\n> %% note\n>\n> Text\n', ({ editor, positions }) => {
    const at = positions('text', 'Text')[0];
    editor.commands.deleteRange({ from: at, to: at + 4 });
    editor.chain().selectAll().clearNodes().run();
}, '{#q}\n> %% note\n');
// Each field has undo steps of its own, and none in a read-only editor.
check('%% one\n\n```=html\ntwo\n```\n', ({ view, editor }) => {
    const fields = [...view.dom.querySelectorAll('textarea.carve-source')];
    const write = (field, value) => {
        field.focus();
        field.value = value;
        field.dispatchEvent(new window.Event('input', { bubbles: true }));
    };
    const undo = () => fields[1].dispatchEvent(new KeyboardEvent('keydown', { key: 'z', ctrlKey: true, bubbles: true, cancelable: true }));
    write(fields[0], 'one!');
    write(fields[1], 'two!\n');
    editor.setEditable(false);
    undo();
    if (fields[1].value !== 'two!\n') throw Error('undo changed a read-only document');
    editor.setEditable(true);
    undo();
}, '%% one!\n\n```=html\ntwo\n```\n');
// Content the host wants checked is refused beside a figure as elsewhere.
check(figure, ({ positions, commands }) => {
    commands.setNodeSelection(positions('image')[0]);
    let refused = false;
    try {
        commands.insertContent('<unknown>keep</unknown>', { errorOnInvalidContent: true });
    } catch {
        refused = true;
    }
    if (!refused) throw Error('invalid content was inserted');
});
// A symbol a transaction puts into the line itself is refused.
check(figure, ({ positions, view }) => {
    view.dispatch(view.state.tr.insert(positions('image')[0] + 1, view.state.schema.nodeFromJSON(symbol)));
});
check(figure + '\nEnd\n', ({ positions, commands, paste }) => {
    commands.setTextSelection(positions('image')[0] + 1);
    paste('abc<p>paragraph</p>');
}, figure + '\nabc\n\nparagraph\n\nEnd\n');
// The field follows the editor's editable state while it has the focus.
check('%% note\n\nVisible\n', ({ view, editor }) => {
    const field = view.dom.querySelector('textarea.carve-source');
    field.focus();
    editor.setEditable(false);
    if (!field.readOnly) throw Error('the field is still editable');
    field.value = 'lost';
    field.dispatchEvent(new window.Event('input', { bubbles: true }));
    if (field.value !== 'note') throw Error('the field shows text the document does not have');
    editor.setEditable(true);
    if (field.readOnly) throw Error('the field stays read-only');
    editor.setEditable(false);
    editor.setEditable(true, false);
    field.dispatchEvent(new KeyboardEvent('keydown', { key: 'a', bubbles: true }));
    if (field.readOnly) throw Error('the field stays read-only after a silent change');
});
// The caret stays where a comment line was deleted.
check('![a](a.png)\n%% one\n%% two\n%% three\n^ Cap\n', ({ positions, commands, view }) => {
    const at = positions('carveInline')[0];
    commands.setTextSelection(at + 1);
    view.dispatch(view.state.tr.delete(at, at + 1));
    if (view.state.selection.from > at) throw Error(`the caret moved to ${view.state.selection.from}`);
}, '![a](a.png)\n%% two\n%% three\n^ Cap\n');
// One undo of the browser is one step, and an edit after leaving the field is a step of its own.
check('%% note\n\nVisible\n', ({ view, commands }) => {
    const field = view.dom.querySelector('textarea.carve-source');
    const write = (value) => {
        field.value = value;
        field.dispatchEvent(new window.Event('input', { bubbles: true }));
    };
    field.focus();
    write('one');
    field.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }));
    view.dispatch(view.state.tr.delete(0, 1));
    commands.undo();
    if (view.state.doc.firstChild.textContent !== 'one') throw Error('undo took the field edit along');
    const again = view.dom.querySelector('textarea.carve-source');
    again.focus();
    again.value = 'two';
    again.dispatchEvent(new window.Event('input', { bubbles: true }));
    again.dispatchEvent(new window.InputEvent('beforeinput', { inputType: 'historyUndo', bubbles: true }));
    again.value = 'browser';
    again.dispatchEvent(new window.InputEvent('input', { inputType: 'historyUndo', bubbles: true }));
}, '%% one\n\nVisible\n');
// A comment and a raw block in the editor carry their type, as their HTML does, for a host's styles.
check('%% note\n\n```=html\n<b>x</b>\n```\n', ({ view }) => {
    const types = [...view.dom.querySelectorAll('pre')].map((element) => element.getAttribute('data-carve-type'));
    if (types.join() !== 'comment,raw_block') throw Error(types.join());
});
// Input of an input method can be canceled, so it leaves a selected image alone.
check(figure, ({ positions, commands, view }) => {
    commands.setNodeSelection(positions('image')[0]);
    view.dom.dispatchEvent(new window.CompositionEvent('compositionstart', { bubbles: true }));
    view.dom.dispatchEvent(new window.CompositionEvent('compositionend', { bubbles: true }));
});
// Text over a figure's image with `updateSelection: false`: what is typed next follows it, and a selected comment stays so.
for (const [node, text] of [['image'], ['text', 'Cap'], ['carveInline']]) {
    check('![a](a.png)\n%% why\n^ Cap\n\nBody\n', ({ editor, commands, positions }) => {
        const [image] = positions('image');
        const [at] = positions(node, text);
        if (text) commands.setTextSelection(at + 1);
        else commands.setNodeSelection(at);
        commands.insertContentAt({ from: image, to: image + 1 }, 'abc', { updateSelection: false });
        if (node === 'carveInline') {
            if (editor.state.selection.node?.type.name !== node) throw Error(`${editor.state.selection.toJSON().type} instead of the comment`);
        } else commands.insertContent('!');
    }, `abc${node === 'carveInline' ? '' : '!'}\n%% why\n\nBody\n`);
}
// A range a command names can end in code, whatever is selected.
for (const selected of [true, false]) {
    check('![a](a.png)\n^ Cap\n\n```\ncode\n```\n', ({ editor, commands, positions }) => {
        const range = { from: positions('image')[0], to: positions('text', 'code')[0] + 1 };
        if (selected) commands.setTextSelection(range);
        else commands.setTextSelection(positions('text', 'code')[0] + 3);
        commands.insertContentAt(range, 'X');
        if (editor.state.doc.textContent !== 'Xode') throw Error('not replaced');
    }, 'X\n\n```\node\n```\n');
}
// A selection of the whole document stays one.
check('%% one\n\n![a](a.png)\n^ Cap\n\nBody\n', ({ commands, positions }) => {
    const [image] = positions('image');
    commands.selectAll();
    commands.insertContentAt({ from: image, to: image + 1 }, 'abc', { updateSelection: false });
    commands.deleteSelection();
}, '\n');
// A range a command names is replaced, also one position before a selected block.
check('%% one\n\n%% two\n\nText\n', ({ commands }) => {
    commands.setNodeSelection(1);
    commands.insertContentAt({ from: 0, to: 2 }, { type: 'horizontalRule' });
}, '***\n\nText\n');
// A range a command names can reach from a figure's image into its caption, wherever the caret is.
check('![a](a.png)\n^ Cap\n\nBody\n', ({ positions, commands }) => {
    const [image] = positions('image');
    commands.setTextSelection(image + 1);
    commands.insertContentAt({ from: image, to: positions('text', 'Cap')[0] + 1 }, 'Z');
}, 'Zap\n\nBody\n');
// Blocks a figure cannot hold go beside it, from its image and from its caption.
for (const [side, expected] of [[0, '***\n\n![a](a.png)\n^ Cap\n\nBody\n'], [1, '![a](a.png)\n^ Cap\n\n***\n\nBody\n'], [4, '![a](a.png)\n^ Cap\n\n***\n\nBody\n']]) {
    check('![a](a.png)\n^ Cap\n\nBody\n', ({ positions, commands }) => {
        commands.setTextSelection(side > 1 ? positions('text', 'Cap')[0] + 1 : positions('image')[0] + side);
        commands.insertContent([{ type: 'horizontalRule' }]);
    }, expected);
}
// A symbol over a figure's image and the start of its caption.
for (const [side, expected] of [[0, ':smile:\n\nthor\n\nBody\n'], [1, '![a](a.png)\n\n:smile:\n\nthor\n\nBody\n']]) {
    check('![a](a.png)\n^ Author\n\nBody\n', ({ positions, commands }) => {
        const [symbol] = carveToProseMirror(':smile:\n', { engine }).content[0].content;
        commands.insertContentAt({ from: positions('image')[0] + side, to: positions('text', 'Author')[0] + 2 }, symbol);
    }, expected);
}
// Text over a figure's image and the start of the next block keeps the id and classes, typed or inserted.
for (const typed of [true, false]) {
    check('{#fig .wide}\n![a](a.png)\n^ Cap\n\nBody\n\nSee </#fig>.\n', ({ view, positions, commands }) => {
        const [from, to] = [positions('image')[0], positions('text', 'Body')[0] + 1];
        commands.setTextSelection({ from, to });
        if (typed) view.someProp('handleTextInput', (handler) => handler(view, from, to, 'Z'));
        else commands.insertContent('Z');
    }, '{#fig .wide}\nZody\n\nSee </#fig>.\n');
}
// A paragraph inserted at a figure's image goes beside the figure, as text does.
for (const value of ['<p>New</p>', { type: 'paragraph', content: [{ type: 'text', text: 'New' }] }]) {
    for (const [side, saved] of [[0, 'New\n\n![a](a.png)\n^ Cap\n\nBody\n'], [1, '![a](a.png)\n^ Cap\n\nNew\n\nBody\n']]) {
        check('![a](a.png)\n^ Cap\n\nBody\n', ({ positions, commands }) => {
            commands.setTextSelection(positions('image')[0] + side);
            commands.insertContent(value);
        }, saved);
    }
}
// Text over a figure's image or the end of its line and the start of the caption leaves the caret behind the text.
for (const [start, saved] of [[0, 'XYZ|ap\n\nBody\n'], [1, '![a](a.png)\n^ XYZ|ap\n\nBody\n']]) {
    check('![a](a.png)\n^ Cap\n\nBody\n', ({ positions, commands }) => {
        const range = { from: positions('image')[0] + start, to: positions('text', 'Cap')[0] + 1 };
        commands.setTextSelection(range);
        commands.insertContentAt(range, 'XYZ', { updateSelection: false });
        commands.insertContent('|');
    }, saved);
}
// A formula over several lines cannot have a caption.
for (const length of [1, 5]) {
    for (const [value, saved] of [['x\ny', undefined], ['xy', length === 1 ? '$$`xy`\n^ Cap\n\nBody\n' : '$$`xy`\n^ ap\n\nBody\n']]) {
        check('![a](a.png)\n^ Cap\n\nBody\n', ({ positions, commands }) => {
            const from = positions('image')[0];
            commands.setTextSelection({ from, to: from + length });
            commands.insertContent({ type: 'carveMath', attrs: { display: true, value } });
        }, saved);
    }
}
// A comment in braces goes beside the figure, not behind its image, which has no place for it.
for (const [side, saved] of [[0, '{% hi %}\n\n![a](a.png)\n^ Cap\n'], [1, '![a](a.png)\n^ Cap\n\n{% hi %}\n']]) {
    check('![a](a.png)\n^ Cap\n', ({ positions, commands }) => {
        commands.setTextSelection(positions('image')[0] + side);
        commands.insertContent(carveToProseMirror('A {% hi %} B\n', { engine }).content[0].content[1]);
    }, saved);
}
// A selected figure that the range only reaches up to stays selected.
check('![a](a.png)\n^ Cap\n\n![b](b.png)\n^ Two\n', ({ view, positions, commands }) => {
    const [from, to] = positions('image');
    commands.setNodeSelection(positions('carveCaptioned')[1]);
    commands.insertContentAt({ from, to }, 'Z', { updateSelection: false });
    if (view.state.selection.node?.type.name !== 'carveCaptioned') throw Error('the second figure is no longer selected');
}, 'Z\n\n![b](b.png)\n^ Two\n');
// Typing over a figure and the start of the next block runs no paste rules over the rest.
for (const side of [0, 1]) {
    check('![a](a.png)\n^ Cap\n\nBody \\*x* tail\n', ({ view, positions, commands }) => {
        const [from, to] = [positions('image')[0] + side, positions('text', 'Body *x* tail')[0] + 1];
        commands.setTextSelection({ from, to });
        view.someProp('handleTextInput', (handler) => handler(view, from, to, 'z'));
    }, `${side ? '![a](a.png)\n\n' : ''}zody \\*x* tail\n`);
}
// An image's line made a paragraph first takes no text either.
for (const command of [(chain) => chain.setParagraph(), (chain) => chain.setHeading({ level: 2 })]) {
    check('![a](a.png)\n^ Cap\n\nBody\n', ({ editor, positions, commands }) => {
        commands.setTextSelection(positions('image')[0] + 1);
        command(editor.chain()).insertContent('abc').run();
    });
}
// The line break before a figure's comment stays, and the press is no undo step.
check('![a](a.png)\n%% why\n^ Cap\n\nBody\n', ({ editor, positions, commands, key }) => {
    commands.setTextSelection(positions('text', 'Cap')[0] + 3);
    commands.insertContent('Z');
    commands.setTextSelection(positions('carveSoftBreak')[0] + 1);
    const { doc } = editor.state;
    editor.view.dispatch(editor.state.tr.delete(positions('carveSoftBreak')[0], positions('carveSoftBreak')[0] + 1));
    key('Backspace');
    if (editor.state.doc !== doc) throw Error('the line break is an edit');
    commands.undo();
});
// What readers do not see is not shown where a copy is pasted into another program, and comes back in the editor.
for (const source of [
    'See {% secret %} this\n', '![X](a.png){% secret %}\n', 'One\n\n%% secret\n\nTwo\n', '%%%\nsecret\n\nsecret 2\n%%%\n\nTwo\n',
    '---\ntitle: secret\n---\n\nText\n', 'One\n\n```=html\n<b>secret</b>\n```\n\nTwo\n', '![a](a.png)\n%% secret\n^ Cap\n\nTwo\n',
    '- One\n\n  %% secret\n\n  Two\n', '| a{% secret %} | b |\n| c | d |\n',
]) {
    check(source, ({ commands, copy, paste }) => {
        commands.selectAll();
        const [html, text] = copy();
        const shown = document.createElement('div');
        shown.innerHTML = html;
        if (/secret/.test(shown.textContent + text)) throw Error(`${source} shows ${shown.textContent} and ${text}`);
        commands.selectAll();
        commands.deleteSelection();
        paste(html, text);
    });
}
// A span that has the class of a comment is none.
check('One [word]{.carve-inline-comment} two\n\n%% secret\n', ({ commands, copy }) => {
    commands.selectAll();
    if (!copy()[0].includes('word')) throw Error('the word is gone');
});
// Nor is a link that holds a comment.
check('[outer [inner{% hi %}](b)](a)\n\n%% secret\n', ({ commands, copy }) => {
    commands.selectAll();
    const [html] = copy();
    if (!/>b</.test(html)) throw Error(html);
});
// A block the selection only touches is not copied with the comment.
check('One\n\n%% secret\n\n# Two\n', ({ positions, commands, copy }) => {
    const copied = copy(positions('text', 'One')[0] + 3, positions('text', 'Two')[0]);
    if (!copied.every((part) => />secret<|^secret$/.test(part.trim()))) throw Error(`copied ${copied}`);
});
// A serializer of the host still writes the copy, here without classes.
check('One {% inline %}\n\n%% secret\n', ({ editor, commands, copy }) => {
    const plain = DOMSerializer.fromSchema(editor.schema);
    const clipboardSerializer = { serializeFragment(...args) {
        const dom = plain.serializeFragment(...args);
        dom.querySelector('p').id = 'host';
        for (const element of dom.querySelectorAll('[class]')) element.removeAttribute('class');
        return dom;
    } };
    editor.registerPlugin(new Plugin({ props: { clipboardSerializer } }));
    commands.selectAll();
    const [html] = copy();
    if (!html.includes('id="host"') || />(secret|inline)</.test(html)) throw Error(html);
});
// Its line breaks can be tags. Text in an element that a paste does not read back stays.
check('---\ntitle: T\nname: N\n---\n\nOne {% inline %}\n', ({ editor, commands, copy }) => {
    const plain = DOMSerializer.fromSchema(editor.schema);
    const clipboardSerializer = { serializeFragment(...args) {
        const dom = plain.serializeFragment(...args);
        for (const element of dom.querySelectorAll('[data-carve-type]')) {
            const other = document.createElement(element.matches('pre') ? 'pre' : 'i');
            for (const { name, value } of element.attributes) other.setAttribute(name, value);
            element.textContent.split('\n').forEach((line, index) => other.append(...(index ? [document.createElement('br')] : []), line));
            element.replaceWith(other);
        }
        return dom;
    } };
    editor.registerPlugin(new Plugin({ props: { clipboardSerializer } }));
    commands.selectAll();
    const [html] = copy();
    if (!/data-carve-value="title: T\nname: N\n?"/.test(html) || />title/.test(html) || !/inline</.test(html)) throw Error(html);
});
// Data that a host's serializer left unreadable does not stop the copy.
check('One {% inline %}\n\n%% secret\n', ({ editor, commands, copy }) => {
    const plain = DOMSerializer.fromSchema(editor.schema);
    const clipboardSerializer = { serializeFragment(...args) {
        const dom = plain.serializeFragment(...args);
        for (const element of dom.querySelectorAll('[data-carve]')) element.setAttribute('data-carve', '');
        return dom;
    } };
    editor.registerPlugin(new Plugin({ props: { clipboardSerializer } }));
    commands.selectAll();
    if (!copy()[0].includes('One')) throw Error('nothing copied');
});
// A host's plugin can serialize a part of the copy on the way.
check('%% secret\n\nText\n', ({ editor, commands, copy }) => {
    let nested = '';
    const transformCopied = (slice, view) => {
        if (slice.content.childCount > 1) nested = view.serializeForClipboard(view.state.doc.slice(0, view.state.doc.firstChild.nodeSize)).dom.innerHTML;
        return slice;
    };
    editor.registerPlugin(new Plugin({ props: { transformCopied } }));
    commands.selectAll();
    const [html] = copy();
    if (!nested || />secret</.test(html) || !html.includes('Text')) throw Error(`${nested}\n${html}`);
});
// It can also look at the copy with the serializer itself, and change it.
for (const change of [false, true]) {
    check('%% secret\n\nText\n', ({ editor, view, commands, copy }) => {
        const transformCopied = (slice) => {
            view.someProp('clipboardSerializer').serializeFragment(slice.content, { document });
            return change ? new Slice(Fragment.from([...slice.content.content]), slice.openStart, slice.openEnd) : slice;
        };
        editor.registerPlugin(new Plugin({ props: { transformCopied } }));
        commands.selectAll();
        const [html] = copy();
        if (/>secret</.test(html) || !html.includes('Text')) throw Error(html);
    });
}
// A copied comment shows also when a plugin rebuilds or changes the copy, which touches the blocks around it.
for (const change of [(node) => node, (node) => (node.type.name === 'heading' ? node.type.create({ ...node.attrs, level: 3 }, node.content) : node)]) {
    check('One\n\n%% secret\n\n= Two\n', ({ editor, commands, positions, copy }) => {
        const transformCopied = (slice) => new Slice(Fragment.from(slice.content.content.map(change)), slice.openStart, slice.openEnd);
        editor.registerPlugin(new Plugin({ props: { transformCopied } }));
        const copied = copy(positions('text', 'One')[0] + 3, positions('text', 'Two')[0]);
        if (!copied.every((part) => /secret/.test(part.replace(/data-carve-value="[^"]*"/g, '')))) throw Error(`copied ${copied}`);
    });
}
// Its serializer can be the one of another editor with the kit, which hid the text already.
check('%% secret\n\nText\n', ({ editor, commands, copy }) => {
    const other = new Editor({ extensions: [CarveKit], content: editor.getJSON() });
    editor.registerPlugin(new Plugin({ props: { clipboardSerializer: other.view.someProp('clipboardSerializer') } }));
    commands.selectAll();
    const [html] = copy();
    other.destroy();
    if (/>secret</.test(html) || !html.includes('data-carve-value="secret"')) throw Error(html);
});
// A copied empty code block is content when a plugin rebuilds the copy.
check('```\n```\n\n%% secret\n\nText\n', ({ editor, view, copy }) => {
    editor.registerPlugin(new Plugin({ props: { transformCopied: (slice) => new Slice(Fragment.from([...slice.content.content]), slice.openStart, slice.openEnd) } }));
    let end = 0;
    view.state.doc.forEach((node, offset) => { if (node.type.name !== 'paragraph') end = offset + node.nodeSize; });
    const [html] = copy(0, end);
    if (/>secret</.test(html)) throw Error(html);
});
// A copy that the host's serializer makes inside its own is filtered too.
check('%% secret\n\nText\n', ({ editor, view, commands, copy }) => {
    let inner = '';
    const found = view.someProp('clipboardSerializer');
    editor.registerPlugin(new Plugin({ props: { clipboardSerializer: { serializeFragment(...args) {
        inner = view.serializeForClipboard(view.state.doc.slice(0, view.state.doc.content.size)).dom.innerHTML;
        return found.serializeFragment(...args);
    } } } }));
    commands.selectAll();
    copy();
    if (/>secret</.test(inner)) throw Error(inner);
});
// A host's serializer before the kit's, which calls it, runs once.
check('%% secret\n\nText\n', ({ editor, view, commands, copy }) => {
    const found = view.someProp('clipboardSerializer');
    let runs = 0;
    editor.setOptions({ editorProps: { ...editor.options.editorProps, clipboardSerializer: { serializeFragment(...args) {
        runs++;
        return found.serializeFragment(...args);
    } } } });
    commands.selectAll();
    const [html] = copy();
    if (runs !== 1 || />secret</.test(html)) throw Error(`${runs} ${html}`);
});
// A host that fills an empty block after the kit hid it keeps the hidden value.
check('%% secret\n\nText\n', ({ editor, view, commands, copy }) => {
    const found = view.someProp('clipboardSerializer');
    editor.registerPlugin(new Plugin({ props: { clipboardSerializer: { serializeFragment(...args) {
        const dom = found.serializeFragment(...args);
        for (const pre of dom.querySelectorAll('pre')) if (!pre.textContent) pre.appendChild(document.createElement('br'));
        return found.serializeFragment(...args) && dom;
    } } } }));
    commands.selectAll();
    const [html] = copy();
    if (!html.includes('data-carve-value="secret"')) throw Error(html);
});
// The host's serializer can write with the one it found.
check('%% secret\n\nText\n', ({ editor, view, commands, copy }) => {
    const found = view.someProp('clipboardSerializer');
    editor.registerPlugin(new Plugin({ props: { clipboardSerializer: { serializeFragment: (...args) => found.serializeFragment(...args) } } }));
    for (let time = 0; time < 2; time++) {
        commands.selectAll();
        const [html] = copy();
        if (/>secret</.test(html) || !html.includes('data-carve-value="secret"') || !html.includes('Text')) throw Error(html);
    }
});
// A serializer can add to an element that holds an earlier copy.
check('%% secret\n\nText\n', ({ view }) => {
    const target = document.createElement('div');
    const serializer = view.someProp('clipboardSerializer');
    for (let time = 0; time < 2; time++) serializer.serializeFragment(view.state.doc.content, { document }, target);
    const values = [...target.querySelectorAll('[data-carve-value]')].map((element) => element.getAttribute('data-carve-value'));
    if (values.length !== 2 || values.some((value) => value !== 'secret')) throw Error(JSON.stringify(values));
});
// On its own it is what was meant to be copied.
check('%% secret\n\nText\n', ({ commands, copy }) => {
    commands.setNodeSelection(0);
    const copied = copy();
    if (!copied.every((part) => /secret/.test(part))) throw Error(`copied ${copied}`);
});
// Safari names the field of a selected block as the target of a copy or cut, also without the focus in it.
for (const [source, type] of [['%% one\n\nText\n', 'carveComment'], ['---\ntitle: T\n---\n\nText\n', 'carveFrontmatter']]) {
    for (const name of ['copy', 'cut']) {
        check(source, ({ view, commands, positions }) => {
            commands.setNodeSelection(positions(type)[0]);
            const field = view.dom.querySelector('textarea.carve-source');
            const send = () => {
                const data = {};
                const event = new window.Event(name, { bubbles: true, cancelable: true });
                event.clipboardData = { clearData() {}, setData(kind, value) { data[kind] = value; } };
                field.dispatchEvent(event);
                return data['text/html'];
            };
            field.focus();
            if (send()) throw Error(`${name} in the field of ${type} took the block`);
            field.blur();
            if (!send()?.includes('data-carve')) throw Error(`${name} of a selected ${type} copied nothing`);
        }, name === 'cut' ? 'Text\n' : source);
    }
}
// With another block right behind it, the browser needs a line to write an input method's text in.
for (const [source, block, lines] of [['%% one\n%% two\n\nText\n', 0, 1], ['%% one\n%% two\n\nText\n', 1, 0], ['%% one\n\nText\n', 0, 0]]) {
    check(source, ({ view, commands, positions }) => {
        const count = () => view.dom.querySelectorAll('.carve-insertion-point').length;
        commands.setNodeSelection(positions('carveComment')[block]);
        if (count() !== lines) throw Error(`${count()} lines behind block ${block} of ${source}`);
        commands.setTextSelection(positions('text', 'Text')[0]);
        if (count()) throw Error('the line stayed');
    });
}
// A host's own parser still reads what is pasted.
check('Text\n', ({ view, select, paste }) => {
    const parser = ModelParser.fromSchema(view.state.schema);
    let calls = 0;
    view.setProps({ domParser: { parseSlice: (...given) => { calls++; return parser.parseSlice(...given); } } });
    select('Text');
    paste('<b>!</b>');
    if (calls !== 1) throw Error('the host parser did not run');
}, 'Text{*!*}\n');
// A paste without content leaves a selected block alone.
check('---\ntitle: T\n---\n\nBody\n', ({ commands, paste }) => {
    commands.setNodeSelection(0);
    paste('<p><br></p>');
});
// No command but those that delete or replace on purpose loses a selected hidden block.
{
    const args = {
        insertContent: ['x'], insertContentAt: [1, 'x'], setHeading: [{ level: 2 }], toggleHeading: [{ level: 2 }], setImage: [{ src: '/a.svg' }],
        setLink: [{ href: '/x' }], toggleLink: [{ href: '/x' }], setNode: ['paragraph'], toggleNode: ['heading', 'paragraph', { level: 2 }],
        wrapIn: ['blockquote'], toggleWrap: ['blockquote'], lift: ['blockquote'], toggleList: ['bulletList', 'listItem'], wrapInList: ['bulletList'],
        liftListItem: ['listItem'], sinkListItem: ['listItem'], splitListItem: ['listItem'], setMark: ['bold'], toggleMark: ['bold'], unsetMark: ['bold'],
        deleteNode: ['paragraph'], keyboardShortcut: ['Enter'], updateAttributes: ['paragraph', {}], resetAttributes: ['paragraph', []],
    };
    const onPurpose = new Set(['setContent', 'setCarveContent', 'clearContent', 'deleteSelection', 'deleteCurrentNode', 'deleteRange', 'cut', 'undo', 'redo', 'command', 'first', 'forEach']);
    const hidden = new Set(['carveComment', 'carveRawBlock', 'carveFrontmatter']);
    const find = (doc) => {
        let at = null;
        doc.descendants((node, pos) => { if (hidden.has(node.type.name)) at = pos; });
        return at;
    };
    for (const source of ['---\ntitle: T\n---\n\nBody\n', 'Pre\n\n%% note\n\nBody\n', 'Pre\n\n```=html\n<b>r</b>\n```\n\nBody\n', ':: term\n\n%% note\n: desc\n', '> a\n>\n> %% note\n>\n> b\n']) {
        const swept = new Editor({ extensions: [CarveKit], content: carveToProseMirror(source, { engine }) });
        const start = swept.getJSON();
        for (const name of Object.keys(swept.commands).filter(name => !onPurpose.has(name))) {
            swept.commands.setContent(start);
            swept.commands.setNodeSelection(find(swept.state.doc));
            const value = swept.state.selection.node.attrs.value;
            try {
                swept.commands[name](...(args[name] ?? []));
            } catch {
                // A command without arguments that fit it; only the document counts.
            }
            const at = find(swept.state.doc);
            if (at === null || swept.state.doc.nodeAt(at).attrs.value !== value) throw Error(`${name} loses the block of ${source}: ${swept.state.doc}`);
        }
        swept.destroy();
    }
}
check('---\ntitle: T\n---\n\nBody\n', ({ commands }) => {
    commands.setNodeSelection(0);
    commands.insertTable({ rows: 1, cols: 1, withHeaderRow: false });
    commands.insertContent('a');
}, '---\ntitle: T\n---\n\n| a |\n\nBody\n');
// Text over a selected image may start with a break.
for (const [content, text] of [['<br>abc', 'abc'], ['abc<br>def', 'abc']]) {
    const given = new Editor({ extensions: [CarveKit], content: carveToProseMirror(figure, { engine }) });
    given.commands.setNodeSelection(2);
    given.commands.insertContent(content);
    if (!given.state.doc.textContent.includes(text)) throw Error(`inserted ${given.state.doc}`);
    given.destroy();
}
// Another document replaces one that is a single selected block.
{
    const whole = new Editor({ extensions: [CarveKit.configure({ starterKit: { trailingNode: false } })], content: carveToProseMirror('---\ntitle: T\n---\n', { engine }) });
    for (const options of [undefined, { parseOptions: { preserveWhitespace: 'full' } }]) {
        whole.commands.setCarveContent(carveToProseMirror('---\ntitle: T\n---\n', { engine }));
        whole.commands.setNodeSelection(0);
        whole.commands.setContent('<p>new</p>', options);
        if (String(whole.state.doc) !== 'doc(paragraph("new"))') throw Error(`kept ${whole.state.doc}`);
    }
    whole.destroy();
}
// Content over a selection from one image to the next leaves the next figure whole, as a paste does.
for (const put of [({ commands }) => commands.insertContent('Y'), ({ paste }) => paste('', 'Y'),
    ({ editor, positions }) => editor.chain().insertContentAt(editor.state.doc.content.size, { type: 'paragraph' }).setTextSelection({ from: positions('image')[0], to: positions('image')[1] }).insertContent('Y').run()]) {
    check('![a](a.png)\n^ One\n\n![b](b.png)\n^ Two\n', (tools) => {
        const [first, second] = tools.positions('image');
        tools.commands.setTextSelection({ from: first, to: second });
        put(tools);
    }, 'Y\n\n![b](b.png)\n^ Two\n');
}
for (const text of ['List<T>', '&amp;']) {
    const given = new Editor({ extensions: [CarveKit], content: carveToProseMirror('![a](a.png)\n^ One\n\nText\n', { engine }) });
    let end;
    given.state.doc.descendants((node, pos) => { if (node.text === 'Text') end = pos + 1; });
    given.commands.setTextSelection({ from: 3, to: end });
    given.commands.insertContent(text);
    if (!given.state.doc.textContent.includes(`${text}ext`)) throw Error(`inserted ${given.state.doc}`);
    given.destroy();
}
// A range given to the command counts, not the selection, and the options of the command hold.
check('![a](a.png)\n^ Cap\n\nBody\n', ({ editor, commands, positions }) => {
    const to = positions('text', 'Body')[0] + 1;
    commands.setTextSelection(to + 1);
    commands.insertContentAt({ from: positions('image')[0] + 1, to }, 'X', { updateSelection: false });
    const { $from } = editor.state.selection;
    if ($from.parent.textContent.slice($from.parentOffset) !== 'dy') throw Error(`the caret moved to ${$from.pos}`);
}, '![a](a.png)\n\nXody\n');
check('![a](a.png)\n^ Cap\n\nBody\n', ({ commands, positions }) => {
    const broken = [{ type: 'image', attrs: { src: 'b.png' }, content: [{ type: 'text', text: 'x' }] }];
    let refused = false;
    try {
        refused = !commands.insertContentAt({ from: positions('image')[0], to: positions('text', 'Body')[0] + 1 }, broken, { errorOnInvalidContent: true });
    } catch {
        refused = true;
    }
    if (!refused) throw Error('invalid content was inserted');
});
// The empty paragraph a list item needs stays, and so does the comment beside it.
check('- %% note\n\n  b\n', ({ editor, commands }) => {
    commands.setTextSelection(3);
    if (editor.state.selection.$from.parent.content.size) throw Error('not the empty paragraph');
    commands.joinForward();
});
// Loading leaves the selection to the host.
check('First\n\n%% note\n\nLast\n', ({ editor, positions }) => {
    const at = positions('carveComment')[0];
    editor.chain().setContent(editor.getJSON()).setNodeSelection(at).run();
    if (editor.state.selection.from !== at) throw Error('the selection moved');
});
// A frontmatter field and the comment behind it are two undo steps, also for the browser's own undo.
check('---\ntitle: T\n---\n\n%% note\n', ({ view }) => {
    const field = view.dom.querySelector('.carve-comment textarea');
    field.focus();
    field.value = 'note!';
    field.dispatchEvent(new window.Event('input', { bubbles: true }));
    const title = view.dom.querySelector('.carve-frontmatter-fields input');
    title.value = 'New';
    title.dispatchEvent(new window.Event('change', { bubbles: true }));
    const undo = new window.InputEvent('beforeinput', { inputType: 'historyUndo', bubbles: true, cancelable: true });
    field.dispatchEvent(undo);
    if (!undo.defaultPrevented) throw Error('the browser undoes on its own');
}, '---\ntitle: T\n---\n\n%% note!\n');
// The text is written in a field of its own, where Escape selects the block and the arrow keys leave it.
check('%% note\n\nVisible\n', ({ commands, key, view }) => {
    const field = view.dom.querySelector('textarea.carve-source');
    const press = (name, init = {}) => field.dispatchEvent(new KeyboardEvent('keydown', { key: name, bubbles: true, cancelable: true, ...init }));
    commands.setNodeSelection(0);
    key('Enter');
    if (document.activeElement !== field) throw Error('Enter did not open the field');
    for (const value of ['note m', 'note more']) {
        field.value = value;
        field.dispatchEvent(new window.Event('input', { bubbles: true }));
    }
    if (view.state.doc.firstChild.textContent !== 'note more') throw Error('the field did not write');
    press('z', { ctrlKey: true });
    if (field.value !== 'note') throw Error(`undo left ${field.value}`);
    press('z', { ctrlKey: true, shiftKey: true });
    press('Escape');
    // happy-dom reports its selection late, so the block itself is checked in a browser.
    if (document.activeElement === field) throw Error('Escape did not leave the field');
    commands.setTextSelection(3);
    field.setSelectionRange(9, 9);
    press('ArrowDown');
    if (view.state.selection.$from.parent.textContent !== 'Visible') throw Error('the arrow key did not leave the field');
}, '%% note more\n\nVisible\n');
check('```\ncode\n```\n\nVisible\n', ({ positions, commands, key }) => {
    commands.setTextSelection(positions('text', 'Visible')[0]);
    key('Backspace');
}, '```\ncodeVisible\n```\n');
check('%% note\n\nVisible\n', ({ positions, commands }) => {
    commands.setTextSelection(positions('text', 'Visible')[0]);
    commands.joinBackward();
});
check('---\ntitle: T\n---\n\nBody\n', ({ positions, commands, view }) => {
    commands.setTextSelection(positions('text', 'Body')[0]);
    view.dispatch(view.state.tr.setNodeAttribute(0, 'value', 'title: Longer\nauthor: A'));
}, '---\ntitle: Longer\nauthor: A\n---\n\nBody\n');
check('%% hi\n\nBody\n\n%% longer\n\nTail\n', ({ positions, commands, copy, paste, view }) => {
    const [html, text] = copy(positions('carveComment')[1], positions('text', 'Tail')[0] + 4);
    commands.selectAll();
    paste(html, text);
}, '%% longer\n\nTail\n');
check('%% note\n\nVisible\\\n', ({ positions, commands, key }) => {
    commands.setTextSelection(positions('text', 'Visible')[0]);
    key('Backspace');
});
// Open findings of the clipboard review: a partial figure around a repaired one, an empty media
// line, a number pasted into a caption, duplicate ids the document already had, and the id of a
// block a paste cuts into.
const at = (positions, type, index = 0) => positions(type)[index];
check('> ![a](a.png)\n> ^ Fig #: in\n^ Out\n\n![b](b.png)\n^ Other\n\nEnd\n', ({ positions, commands, copy, paste }) => {
    const [html, text] = copy(at(positions, 'image') + 1, positions('text', ': in')[0] + 2);
    commands.setTextSelection({ from: at(positions, 'image', 1) + 1, to: positions('text', 'Other')[0] + 2 });
    paste(html, text);
}, '> ![a](a.png)\n> ^ Fig #: in\n^ Out\n\n![b](b.png)\n\n> Fig 1:\n\nher\n\nEnd\n');
check('![a](a.png)\n^ Caption\n\nEnd\n\n![b](b.png)\n^ B\n', ({ positions, select, copy, paste }) => {
    const [html, text] = copy(at(positions, 'image') + 1, positions('text', 'Caption')[0] + 3);
    select('End');
    paste(html, text);
}, '![a](a.png)\n^ Caption\n\nEnd\n\nCap\n\n![b](b.png)\n^ B\n');
check('![a](a.png)\n^ Fig #: hello\n\n![b](b.png)\n^ Other\n', ({ positions, commands, copy, paste }) => {
    const [html, text] = copy(positions('text', 'Fig ')[0], positions('text', ': hello')[0] + 7);
    const other = positions('text', 'Other')[0];
    commands.setTextSelection({ from: other, to: other + 5 });
    paste(html, text);
}, '![a](a.png)\n^ Fig #: hello\n\n![b](b.png)\n^ Fig #: hello\n');
check('{#dup}\n== A\n\n{#dup}\n== B\n\nC\n', ({ select, paste }) => {
    select('C');
    paste('', 'x');
}, '{#dup}\n== A\n\n{#dup}\n== B\n\nCx\n');
check('![a](a.png)\n^ Cap\n\n{#t}\n== Target\n', ({ positions, commands, copy, paste }) => {
    const target = positions('text', 'Target')[0];
    const [html, text] = copy(target, target + 3);
    commands.setTextSelection({ from: at(positions, 'image'), to: target + 1 });
    paste(html, text);
}, '== Tar\n\n{#t}\n== arget\n');
// Findings on wrappers, anchors and numbers that a review turned up.
check('{#hr}\n***\n\nNext\n', ({ positions, commands, paste }) => {
    commands.setTextSelection(positions('text', 'Next')[0] + 4);
    paste('<p>one</p>');
}, '{#hr}\n***\n\nNextone\n');
check('{#q}\n> :: A\n> :  Description\n', ({ commands }) => {
    commands.setNodeSelection(1);
    commands.lift('blockquote');
}, '{#q}\n:: A\n: Description\n');
check('{#q}\n> ::: note "News"\n> Body\n> :::\n', ({ commands }) => {
    commands.setNodeSelection(1);
    commands.lift('blockquote');
}, '{#q}\n::: note "News"\nBody\n:::\n');
check('> ![a](a.png)\n> ^ Author\n', ({ commands }) => {
    commands.selectAll();
    commands.toggleHeading({ level: 2 });
}, '> ![a](a.png)\n> ^ Author\n');
check('{#h}\n## Foo\n', ({ commands, paste }) => {
    commands.selectAll();
    paste('<p>BA</p><p>NonFoo</p>');
}, 'BA\n\nNonFoo\n');
check('![a](a.png)\n^ Fig #: one\n\nText\n\n![b](b.png)\n^ Fig #: two\n', ({ positions, commands }) => {
    commands.setNodeSelection(positions('carveCaptioned')[0]);
    commands.deleteSelection();
    commands.setTextSelection({ from: positions('text', 'Text')[0] + 4, to: positions('text', 'Fig ')[0] + 4 });
    commands.deleteSelection();
}, 'Text1: two\n');
check('::: note "News"\nBody\n:::\n\n![a](a.png)\n^ Caption\n', ({ positions, commands, copy, paste }) => {
    const [html, text] = copy(positions('text', 'News')[0], positions('text', 'News')[0] + 2);
    commands.setTextSelection({ from: positions('image')[0], to: positions('text', 'Caption')[0] + 1 });
    paste(html, text);
    commands.insertContent('x');
}, '::: note "News"\nBody\n:::\n\nNex\n\naption\n');
check('{#q}\n> {#u}\n> :: Term\n> : Example\n', ({ commands }) => {
    commands.setNodeSelection(1);
    commands.lift('blockquote');
}, '{#u}\n:: Term\n: {#q}\n  Example\n');
check('{#old}\n== Title\n', ({ commands }) => commands.setContent('<h2>New</h2><p>Title</p>'), '== New\n\nTitle\n');
check('![a](a.png)\n^ Fig #*hello*\n\nText\n', ({ positions, commands }) => {
    commands.insertContentAt(positions('text', 'Text')[0] + 4, 'x');
}, '![a](a.png)\n^ Fig #*hello*\n\nTextx\n');
check('![a](a.png)\n^ Author\n\n$$`a\nb`\n', ({ positions, commands, copy, paste }) => {
    const formula = positions('carveMath')[0];
    const [html, text] = copy(formula, formula + 1);
    commands.setNodeSelection(positions('image')[0]);
    paste(html, text);
}, '$$`a\nb`\n\n$$`a\nb`\n');
check('> [![x](x.png)](https://example.com)\n^ Author\n', ({ commands, positions }) => {
    commands.setTextSelection(positions('image')[0]);
    commands.toggleBlockquote();
}, '[![x](x.png)](https://example.com)\n\nAuthor\n');
check('Text\n\n{#c}\n```\n```\n', ({ positions, commands, copy, paste }) => {
    const [html, text] = copy(positions('codeBlock')[0]);
    commands.setTextSelection(1);
    paste(html, text);
}, '```\n```\n\nText\n\n{#c}\n```\n```\n');
check('{#q}\n> Quoted text\n\n{#s}\n> Cut\n>\n> Second\n', ({ positions, commands, key }) => {
    commands.setTextSelection({ from: positions('text', 'Quoted text')[0] + 6, to: positions('text', 'Cut')[0] + 3 });
    key('Enter');
}, '{#q}\n> Quoted\n>\n> {#s}\n> Second\n');
check('![a](a.png)\n^ Fig #: One\n\n![b](b.png)\n^ Fig #: Two\n', ({ positions, commands, key }) => {
    const [first, second] = positions('carveInline');
    commands.setTextSelection({ from: first + 1, to: second });
    key('Enter');
}, '![a](a.png)\n^ Fig # 2: Two\n');
for (const act of [({ key }) => key('Enter'), ({ paste }) => paste('<p>uu</p><p>vv</p>')]) {
    check('![a](a.png)\n^ Caption\n\n%% Secret note\n\nEnd\n', (tools) => {
        const { positions, commands, view } = tools;
        commands.setTextSelection({ from: positions('text', 'Caption')[0] + 3, to: positions('text', 'End')[0] + 1 });
        act(tools);
        if (view.state.doc.child(0).textContent.includes('Secret')) throw Error('the comment is visible');
        commands.undo();
    });
}
check('> ![a](a.png)\n> ^ Caption\n\n***\n\nText\n', ({ positions, commands, paste }) => {
    commands.setTextSelection({ from: positions('image')[0], to: positions('text', 'Text')[0] });
    paste('<p>Hey</p>');
}, '> Hey\n\nText\n');
check('![a](a.png)\n^ Caption\n\n::: note "News"\nBody\n:::\n', ({ commands }) => {
    commands.selectAll();
    commands.toggleHeading({ level: 2 });
}, '![a](a.png)\n^ Caption\n\n::: note "News"\n== Body\n:::\n');
check('> ![a](a.png)\n> ^ Caption\n\n> ***\n\n***\n\nText\n', ({ positions, commands, paste }) => {
    commands.setTextSelection({ from: positions('image')[0], to: positions('text', 'Text')[0] });
    paste('<p>Hey</p>');
}, '> Hey\n\nText\n');
check('$$`x`\n^ Formula\n\nAfter\n', ({ positions, commands, copy, paste }) => {
    const [html, text] = copy(positions('carveMath')[0]);
    const caption = positions('text', 'Formula')[0];
    commands.setTextSelection({ from: caption, to: caption + 7 });
    paste(html, text);
}, '$$`x`\n^ $$`x`\n\nAfter\n');
check('- Nested\n\n{#l}\n* ***\n\nMid\n', ({ positions, commands, view }) => {
    view.dispatch(view.state.tr.insert(positions('horizontalRule')[0] + 1, view.state.schema.nodes.paragraph.create()));
    commands.setTextSelection({ from: positions('text', 'Nested')[0] + 2, to: positions('horizontalRule')[0] + 2 });
    commands.toggleOrderedList();
}, '{#l}\n. Nested\n. ***\n\nMid\n');
check('![a](a.png)\n%% note\n^ Caption\n', ({ positions, commands }) => {
    const [image] = positions('image');
    commands.setTextSelection({ from: image + 1, to: image + 3 });
    commands.toggleBold();
});
for (const [first, saved] of [['First', '{#a .red}\nFirstTitle\n'], ['{#f}\nFirst', null]]) {
    const source = `${first}\n\n{#a .red}\n= Title\n`;
    check(source, ({ commands, select, view, positions }) => {
        commands.setTextSelection(positions('text', 'Title')[0]);
        view.dom.editor.chain().clearNodes().joinBackward().run();
    }, saved ?? source);
}
check('One\n\n{#r}\n***\n\nTwo\n', ({ view, positions }) => {
    const rule = positions('horizontalRule')[0];
    const { tr } = view.state;
    view.dispatch(tr.insert(0, tr.doc.nodeAt(rule)).setMeta('uiEvent', 'drop'));
}, '***\n\nOne\n\n{#r}\n***\n\nTwo\n');
const panels = '::: figure\n![a](a.png)\n^ Panel #\n\n![b](b.png)\n^ B\n:::\n^ Fig #\n\nEnd\n';
check(panels, ({ positions, commands, copy, paste, select }) => {
    const number = positions('carveInline')[0];
    const [html, text] = copy(number, number + 1);
    select('End');
    paste(html, text);
}, panels.replace('End', 'End#'));
check('::: figure\n![a](a.png)\n\n![b](b.png)\n:::\n^ Two\n\nEnd\n', ({ positions, commands, copy, paste, view }) => {
    const [html, text] = copy(positions('carveCaptioned')[0]);
    commands.setTextSelection(positions('image')[0] + 1);
    paste(html, text);
}, '::: figure\n![a](a.png)\n\n![a](a.png)\n\n![b](b.png)\n\nTwo\n\n![b](b.png)\n:::\n^ Two\n\nEnd\n');
check('m\n\n%% note\n\n- L\n', ({ view, positions }) => {
    const { bulletList, listItem } = view.state.schema.nodes;
    const [list] = positions('bulletList');
    const { doc, tr } = view.state;
    view.dispatch(tr.replaceWith(0, doc.content.size, bulletList.create(null, [listItem.create(null, [doc.child(0), doc.child(1)]), doc.nodeAt(list).firstChild])).setMeta('carveSetContent', true));
}, '- m\n\n  %% note\n\n- L\n');
check('> ```=html\n> <b>x</b>\n> ```\n\nText ![in](b.png) more\n', ({ positions, commands, key, view }) => {
    commands.setTextSelection(positions('text', 'Text ')[0]);
    key('Backspace');
    // Tiptap 2 moves the paragraph into the quote instead, which is fine.
    if (view.state.doc.nodeAt(positions('carveRawBlock')[0]).textContent !== '<b>x</b>\n') throw Error('text went into the raw block');
    commands.undo();
});
for (const [open, close] of [['::: note\n', ':::\n'], [':::\n', ':::\n']]) {
    check(`{#q}\n${open}Hello\n\nBye\n${close}`, ({ positions, view }) => {
        view.dispatch(view.state.tr.delete(positions('text', 'Hello')[0], positions('text', 'Bye')[0] + 3));
        view.dispatch(view.state.tr.insertText('New'));
    }, `{#q}\n${open}New\n${close}`);
}
check('![a](a.png)\n^ Author\n\n::: note "News"\nBody\n:::\n', ({ positions, commands }) => {
    commands.setTextSelection({ from: positions('text', 'Author')[0] + 2, to: positions('text', 'News')[0] + 2 });
    commands.toggleHeading({ level: 2 });
});
for (const first of ['![a](a.png)\n^ A', '{#p}\n![a](a.png)\n^ A', '%% note', '> Quote', '- item']) {
    check(`Start\n\n{#g .wide}\n::: figure\n${first}\n\n![b](b.png)\n:::\n`, ({ view, positions }) => {
        const [group] = positions('carveFigureGroup');
        const { tr } = view.state;
        const node = tr.doc.nodeAt(group);
        const outer = node.type.create(null, [tr.doc.child(0), node]);
        view.dispatch(tr.replaceWith(0, tr.doc.content.size, outer).setMeta('uiEvent', 'drop'));
    }, `:::: figure\nStart\n\n{#g}\n::: wide\n${first}\n\n![b](b.png)\n:::\n::::\n`);
}
check('%% Hello\n\nHello\n', ({ positions, commands, copy, paste }) => {
    const [html, text] = copy(positions('carveComment')[0]);
    const from = positions('text', 'Hello')[0];
    commands.setTextSelection({ from, to: from + 5 });
    paste(html, text);
}, '%% Hello\n\n%% Hello\n');
check('![a](a.png)\n^ Caption\n\n%% secret\n\nAfter\n', ({ positions, commands, copy, paste, view }) => {
    const from = positions('text', 'Caption')[0] + 3;
    const to = positions('text', 'After')[0] + 2;
    const [html, text] = copy(from, to);
    commands.setTextSelection({ from, to });
    paste(html, text);
    if (view.state.doc.child(0).textContent.includes('secret')) throw Error('the comment is visible');
    positions('carveComment');
    commands.undo();
});
check('![a](a.png)\n^ X\n\n%% secret\n\nAfter\n', ({ positions, select, copy, paste }) => {
    const [html, text] = copy(positions('carveComment')[0] - 1, positions('text', 'After')[0] + 5);
    select('X', true);
    paste(html, text);
}, '![a](a.png)\n^ After\n\n%% secret\n\nAfter\n');
check('Start\n\n{#g .wide}\n::: figure\n{#x}\n![a](a.png)\n:::\n', ({ view, positions }) => {
    const { tr } = view.state;
    const node = tr.doc.nodeAt(positions('carveFigureGroup')[0]);
    view.dispatch(tr.replaceWith(0, tr.doc.content.size, node.type.create(null, [tr.doc.child(0), node])).setMeta('uiEvent', 'drop'));
}, ':::: figure\nStart\n\n{#g}\n::: wide\n{#x}\n![a](a.png)\n:::\n::::\n');
check('- One\n\n::: figure\n![a](a.png)\n^ A\n\n![b](b.png)\n^ B\n:::\n^ Both\n', ({ commands }) => {
    commands.selectAll();
    commands.toggleHeading({ level: 2 });
}, '== One\n\n::: figure\n![a](a.png)\n^ A\n\n![b](b.png)\n^ B\n:::\n^ Both\n');
for (const [offset, one] of [[0, 'One'], [2, 'O']]) check('- [ ] One\n-{#t} [x] Two\n', ({ positions, commands, key }) => {
    commands.setTextSelection({ from: positions('text', 'One')[0] + 3 - offset, to: positions('text', 'Two')[0] });
    key('Enter');
}, `- [ ] ${one}\n-{#t} [x] Two\n`);
check('![a](a.png)\n^ Fig #: A\n\n![b](b.png)\n^ Fig #: B\n', ({ positions, commands, copy, paste }) => {
    const [first, second] = positions('carveInline');
    const [html, text] = copy(first, first + 1);
    commands.setTextSelection(second - 4);
    paste(html, text);
}, '![a](a.png)\n^ Fig #: A\n\n![b](b.png)\n^ 1Fig #: B\n');
check('::: note "First"\nNext\n:::\n', ({ positions, commands, paste }) => {
    commands.setTextSelection({ from: positions('text', 'First')[0] + 1, to: positions('text', 'Next')[0] + 1 });
    paste('<p>X</p><p>Y</p>');
}, '::: note "FX"\nYext\n:::\n');
check('- == One\n- Two\n\nLast\n\n![a](a.png)\n^ Caption\n', ({ positions, commands, copy, paste, view }) => {
    const [html, text] = copy(positions('text', 'One')[0] + 1, positions('text', 'Last')[0] + 3);
    const caption = positions('text', 'Caption')[0];
    commands.setTextSelection({ from: positions('image')[0], to: caption + 3 });
    paste(html, text);
    const { $from } = view.state.selection;
    if ($from.parent.textContent.slice(0, $from.parentOffset) !== 'Las') throw Error(`caret after ${$from.parent.textContent.slice(0, $from.parentOffset)}`);
    commands.undo();
});
check('![a](a.png)\n^ Caption\n\nAfter\n\n> %% hidden\n>\n> ***\n', ({ positions, commands, copy, paste, view }) => {
    const [html, text] = copy(positions('blockquote')[0]);
    commands.setTextSelection({ from: positions('text', 'Caption')[0] + 3, to: positions('text', 'After')[0] + 2 });
    paste(html, text);
    if (view.state.doc.child(0).textContent.includes('hidden')) throw Error('the comment is visible');
    commands.undo();
});
check('- [ ] One\n- [ ] Middle\n\n  - Nested\n-{#t} [x] Two\n', ({ positions, commands, key }) => {
    commands.setTextSelection({ from: positions('text', 'One')[0] + 1, to: positions('text', 'Two')[0] });
    key('Enter');
}, '- [ ] O\n-{#t} [x] Two\n');
check('![a](a.png)\n^ A\n\nRest ![x](x.png){#x} end\n', ({ positions, commands, copy, paste }) => {
    const [figure, image] = positions('image');
    const [html, text] = copy(image);
    commands.setTextSelection({ from: figure, to: positions('text', 'Rest ')[0] + 1 });
    paste(html, text);
}, '![x](x.png)est ![x](x.png){#x} end\n');
check('::: figure\n![a](a.png)\n^ A\n\n![b](b.png)\n:::\n^ Fig #: Both\n', ({ positions, commands, copy, paste, view }) => {
    const [html, text] = copy(positions('carveCaptioned')[0]);
    commands.setTextSelection(positions('image')[1] + 1);
    paste(html, text);
    positions('text', 'Fig 1: Both');
    commands.undo();
});
for (const [block, lifted] of [['::: |\n> Hello\n> :::', '{#q}\n::: |\nHello\n:::\n'], ['```=html\n> x\n> ```', '{#q}\n```=html\nx\n```\n'], ['%% note', null]]) {
    const source = `{#q}\n> ${block}\n`;
    check(source, ({ view, positions }) => {
        const quote = view.state.doc.firstChild;
        view.dispatch(view.state.tr.step(new ReplaceAroundStep(0, quote.nodeSize, 1, quote.nodeSize - 1, Slice.empty, 0, true)));
    }, lifted ?? source);
}
check('![a](a.png)\n^ C\n\nx ![b] y\n\n[b]: data:image/png;base64,AA\n', ({ positions, commands, copy, paste }) => {
    const [figure, image] = positions('image');
    const [html, text] = copy(image);
    commands.setNodeSelection(figure);
    paste(html, text);
}, '![b][]\n^ C\n\nx ![b] y\n\n[b]: data:image/png;base64,AA\n');
check('{#old}\n::: note\nBody\n:::\n', ({ view }) => {
    const { tr, schema } = view.state;
    tr.setNodeAttribute(0, 'carve', { ...tr.doc.firstChild.attrs.carve, attrs: { id: 'new' } });
    view.dispatch(tr.insert(0, schema.nodes.paragraph.create(null, schema.text('Before'))));
}, 'Before\n\n{#new}\n::: note\nBody\n:::\n');
check('{#h}\n= Title\n', ({ commands, positions }) => {
    commands.setTextSelection(positions('text', 'Title')[0]);
    commands.clearNodes();
}, 'Title\n', { editingRules: false });
for (const [second, kept, saved] of [['Caption', 1, 'aption\n'], ['Fig #: Two', 4, '2: Two\n']]) {
    const first = second.replace('Two', 'One');
    check(`![a](a.png)\n^ ${first}\n\n![b](b.png)\n^ ${second}\n`, ({ positions, commands, key, view }) => {
        const captions = positions('carveCaption');
        commands.setTextSelection({ from: positions('image')[0], to: captions[1] + 2 + kept });
        key('Enter');
        if (view.state.doc.textContent.trim() !== saved.trim()) throw Error(String(view.state.doc));
        commands.undo();
    });
}
for (const [marker, end] of [['- ', '- End\n'], ['. ', '. End\n'], ['- [x] ', '- [x] End\n']]) {
    check(`Begin\n\n${marker}One\n\n${marker}End\n`, ({ positions, commands, key }) => {
        commands.setTextSelection({ from: positions('text', 'Begin')[0] + 1, to: positions('text', 'End')[0] });
        key('Enter');
    }, `B\n\n${end}`);
}
for (const [from, start, saved] of [
    ['![a](a.png)\n^ Caption', positions => positions('text', 'Caption')[0] + 1, '![a](a.png)\n^ C'],
    ['![a](a.png)\n^ Caption', positions => positions('image')[0], null],
    ['![a](a.png)\n^ Caption', positions => positions('image')[0] + 1, '![a](a.png)'],
    ['::: note "Title"\nBody\n:::', positions => positions('text', 'Title')[0] + 1, '::: note "T"\n\n:::'],
]) {
    check(`${from}\n\n-{#t} [x] Two\n`, ({ positions, commands, key }) => {
        commands.setTextSelection({ from: start(positions), to: positions('text', 'Two')[0] });
        key('Enter');
    }, `${saved ? `${saved}\n\n` : ''}-{#t} [x] Two\n`);
}
check('![a](a.png)\n^ Caption\n\nAfter\n\n> %% Secret note\n', ({ positions, commands, copy, paste, view }) => {
    const [html, text] = copy(positions('blockquote')[0]);
    commands.setTextSelection({ from: positions('text', 'Caption')[0] + 3, to: positions('text', 'After')[0] + 2 });
    paste(html, text);
    if (view.state.doc.child(0).textContent.includes('Secret')) throw Error('the comment is visible');
    commands.undo();
});
// The selected cells keep their type, alignment and attributes, and one undo takes the paste back.
for (const [html, text, output] of [['', 'X\nY', 'X Y'], ['<p>X <b>y</b></p>', 'X y', 'X *y*'], ['<ul><li>X</li></ul>', 'X', 'X']]) {
    check('|= A |={>} B |\n| 1 |{#x .y} 2 |\n', ({ positions, commands, paste }) => {
        commands.setCellSelection({ anchorCell: positions('tableHeader')[0], headCell: positions('tableCell')[1] });
        paste(html, text);
    }, `|= ${output} |={>} ${output} |\n| ${output} |{#x .y} ${output} |\n`);
}
check('|= A |={>} B |\n| Alpha | 2 |\n', ({ positions, commands, copy, paste, view }) => {
    const at = positions('text', 'Alpha')[0];
    const clipboard = copy(at, at + 3);
    const [anchorCell, headCell] = positions('tableHeader');
    commands.setCellSelection({ anchorCell, headCell });
    paste(...clipboard);
    const { selection } = view.state;
    if (!(selection instanceof CellSelection) || selection.ranges.length !== 2) throw Error('the cells are no longer selected');
}, '|= Alp |={>} Alp |\n| Alpha | 2 |\n');
check('| A | B |\n| 1 | 2 |\n', ({ positions, commands, copy, paste }) => {
    commands.setCellSelection({ anchorCell: positions('tableCell')[2], headCell: positions('tableCell')[3] });
    const clipboard = copy();
    commands.setCellSelection({ anchorCell: positions('tableCell')[0], headCell: positions('tableCell')[1] });
    paste(...clipboard);
}, '| 1 | 2 |\n| 1 | 2 |\n');
check('|= A |= B |\n| 1 | 2 |\n', ({ positions, commands, paste }) => {
    commands.setCellSelection({ anchorCell: positions('tableHeader')[0], headCell: positions('tableHeader')[1] });
    paste('', 'X');
    commands.undo();
});
// With `updateSelection: false` a selection that was replaced becomes a caret, and one elsewhere stays.
check(figure + '\nText\n', ({ view, commands, positions }) => {
    const range = { from: positions('image')[0], to: positions('text', 'Text')[0] + 1 };
    commands.setTextSelection(range);
    commands.insertContentAt(range, 'Z', { updateSelection: false });
    if (!view.state.selection.empty) throw Error(`${view.state.selection.from} to ${view.state.selection.to}`);
    commands.insertContent('!');
}, 'Z!ext\n');
check('![a](a.png)\n^ Cap\n\nBody\n', ({ commands, positions }) => {
    const range = { from: positions('image')[0], to: positions('text', 'Body')[0] };
    commands.setTextSelection(range);
    commands.insertContentAt(range, 'X', { updateSelection: false });
    commands.insertContent('!');
}, 'X!\n\nBody\n');
check('![a](a.png)\n^ Cap\n\nBody\n\n%% hid\n', ({ commands, positions }) => {
    commands.setNodeSelection(positions('image')[0]);
    commands.insertContentAt({ from: positions('image')[0], to: positions('text', 'Body')[0] + 1 }, 'XYZ', { updateSelection: false });
    commands.insertContent('!');
}, 'XYZ!ody\n\n%% hid\n');
// A step before it in the same command moves the range.
check('![a](a.png)\n^ Cap\n\nBody\n', ({ editor, positions }) => {
    const range = { from: positions('image')[0], to: positions('text', 'Body')[0] + 1 };
    editor.commands.command(({ tr, commands }) => {
        tr.insert(0, editor.schema.nodes.paragraph.create(null, editor.schema.text('First')));
        return commands.insertContentAt({ from: range.from + 7, to: range.to + 7 }, 'X');
    });
}, 'First\n\nXody\n');
// The part of a caption that was not selected stays, also when the new text is the letter that went.
for (const [content, expected] of [['C', 'Cap'], ['X', 'Xap'], [{ type: 'carveMath', attrs: { display: false, value: 'x' } }, '$`x`\n\nap']]) {
    check('![a](a.png)\n^ Cap\n\nBody\n', ({ commands, positions }) => {
        commands.setTextSelection({ from: positions('image')[0], to: positions('text', 'Cap')[0] + 1 });
        commands.insertContent(content);
    }, `${expected}\n\nBody\n`);
}
check('![a](a.png)\n^ Cap\n\nBody\n', ({ commands, positions }) => {
    commands.setTextSelection({ from: positions('image')[0], to: positions('text', 'Cap')[0] });
    commands.insertContent({ type: 'carveMath', attrs: { display: false, value: 'x' } });
}, '$`x`\n\nCap\n\nBody\n');
// Text of a list does not become the caption of the figure before it, whatever range a command names.
for (const edit of [
    (editor, range) => editor.chain().setTextSelection(range).insertContent('X').run(),
    (editor, range) => editor.commands.insertContentAt(range, 'X'),
]) {
    check('![a](a.png)\n^ Cap\n\n- Body\n', ({ editor, positions }) => {
        edit(editor, { from: positions('image')[0] + 1, to: positions('text', 'Body')[0] + 1 });
    });
}
check('%% note\n\n' + figure + '\nText\n', ({ view, commands, positions }) => {
    commands.setNodeSelection(positions('carveComment')[0]);
    commands.insertContentAt({ from: positions('image')[0], to: positions('text', 'Text')[0] + 1 }, 'Z', { updateSelection: false });
    if (view.state.selection.node?.type.name !== 'carveComment') throw Error('the comment is no longer selected');
}, '%% note\n\nZext\n');
check(figure + '\nText\n', ({ view, commands, positions }) => {
    const image = positions('image')[0];
    commands.setNodeSelection(image);
    commands.insertContentAt({ from: image + 1, to: positions('text', 'Text')[0] + 1 }, 'Z', { updateSelection: false });
    if (view.state.selection.node?.type.name !== 'image') throw Error('the image is no longer selected');
}, '![a](a.png)\n\nZext\n');
{
    const errors = [];
    const reporting = new Editor({ extensions: [CarveKit], content: carveToProseMirror(figure + '\nText\n', { engine }), emitContentError: true, onContentError: ({ error }) => errors.push(error) });
    let to;
    reporting.state.doc.descendants((node, pos) => { if (node.text === 'Text') to = pos + 1; });
    reporting.commands.insertContentAt({ from: 2, to }, '<unknown>keep</unknown>');
    if (errors.length !== 1) throw Error(`${errors.length} reports of invalid content`);
    // As in the stock command, text in unknown tags goes in with them.
    if (!reporting.state.doc.textContent.includes('</unknown>ext')) throw Error(`inserted ${reporting.state.doc}`);
    reporting.destroy();
}
// A host's own clipboard parser stays in charge.
{
    const host = Extension.create({ name: 'hostParser', addProseMirrorPlugins: () => [new Plugin({ props: { clipboardParser: {
        parseSlice: () => new Slice(Fragment.from(hosted.schema.text('Host')), 0, 0),
    } } })] });
    const hosted = new Editor({ extensions: [CarveKit, host], content: '<p>a</p>' });
    hosted.commands.setTextSelection(2);
    hosted.view.pasteHTML('<p>b</p>');
    if (hosted.state.doc.textContent !== 'aHost') throw Error(`pasted ${hosted.state.doc}`);
    hosted.destroy();
}
check('---\na: b\n---\n\n%% note\n\nText\n', ({ commands, positions }) => {
    const at = positions('carveComment')[0];
    commands.setNodeSelection(at);
    commands.insertContentAt({ from: at - 1, to: at + 1 }, '<p>New</p>');
}, 'New\n\nText\n');
// Copied text leaves out what readers do not see, unless that is all there is.
check('---\ntitle: T\n---\n\nOne\n\n%% secret\n\n- a\n\n  %% inner\n\n  b\n\n```=html\n<b>r</b>\n```\n\nTwo\n', ({ view, copy, positions }) => {
    const [html, text] = copy(0, view.state.doc.content.size);
    if (text.trim().split(/\n+/).join() !== 'One,a,b,Two') throw Error(JSON.stringify(text));
    if (!html.includes('secret')) throw Error('the comment is gone from the copy');
    if (copy(positions('carveComment')[0])[1] !== 'secret') throw Error('a comment copied alone has no text');
});
for (const source of ['| | |\n\n%% secret\n', '| {% secret %} |\n\n%% secret\n', '```\n```\n\n%% secret\n']) {
    check(source, ({ view, copy }) => {
        if (copy(0, view.state.doc.content.size)[1].includes('secret')) throw Error('the comment is in the text');
    });
}
check('Text %% secret\n', ({ view, copy, positions }) => {
    const all = copy(0, view.state.doc.content.size)[1];
    if (all.trim() !== 'Text') throw Error(JSON.stringify(all));
    if (!copy(positions('carveInline')[0])[1].includes('secret')) throw Error('a comment copied alone has no text');
});
check('\uE000{% secret %}\uE000\n\n%% secret\n', ({ view, copy }) => {
    const text = copy(0, view.state.doc.content.size)[1];
    if (text.trim() !== '\uE000\uE000') throw Error(JSON.stringify(text));
});
check('| a | \\*x* |\n| b | \\*x* |\n| c | d |\n', ({ positions, commands, paste }) => {
    const cells = positions('tableCell');
    commands.setCellSelection({ anchorCell: cells[0], headCell: cells[4] });
    paste('', 'X');
}, '| X | \\*x* |\n| X | \\*x* |\n| X | d |\n');
check('a\uE000b\uE000\uE000c\n\n%% secret\n', ({ view, copy }) => {
    const text = copy(0, view.state.doc.content.size)[1];
    if (text.trim() !== 'a\uE000b\uE000\uE000c') throw Error(JSON.stringify(text));
});
check('- One\n\n  %% secret\n\n  Two\n', ({ copy, positions }) => {
    const text = copy(positions('text', 'One')[0] + 1, positions('text', 'Two')[0] + 2)[1];
    if (text !== 'ne\n\nTw') throw Error(JSON.stringify(text));
});
// Other code can ask for the text of a slice that is not selected.
check('One\n\n%% secret\n\nTwo\n', ({ view }) => {
    const { text } = view.serializeForClipboard(view.state.doc.slice(0, view.state.doc.content.size));
    if (text.trim() !== 'One\n\nTwo') throw Error(JSON.stringify(text));
});
check('| a {% secret %} b |\n', ({ copy, positions }) => {
    const at = positions('carveInline')[0];
    if (copy(at, at + 1)[1] !== 'secret') throw Error('a comment copied alone from a cell has no text');
});
check('| a {% secret %} | b |\n| c | d |\n', ({ commands, copy, positions }) => {
    const cells = positions('tableCell');
    for (const [anchorCell, headCell, expected] of [[cells[0], cells[3], 'a \n\nb\n\nc\n\nd'], [cells[0], cells[2], 'a \n\nc']]) {
        commands.setCellSelection({ anchorCell, headCell });
        const text = copy()[1];
        if (text !== expected) throw Error(JSON.stringify(text));
    }
});
for (const wrapped of ['> %% secret', '- %% secret']) {
    check(`One\n\n${wrapped}\n\nTwo\n`, ({ copy, positions }) => {
        const text = copy(positions('text', 'One')[0], positions('text', 'Two')[0] + 3)[1];
        if (text !== 'One\n\nTwo') throw Error(JSON.stringify(text));
    });
}
{
    const load = (source) => new Editor({ extensions: [CarveKit], content: carveToProseMirror(source, { engine }) });
    const cellsOf = (editor) => {
        const found = [];
        editor.state.doc.descendants((node, pos) => { if (node.type.name === 'tableCell') found.push(pos); });
        return found;
    };
    const move = (from, to) => {
        const clipboardData = new DataTransfer();
        from.view.dom.dispatchEvent(new ClipboardEvent('copy', { clipboardData, bubbles: true, cancelable: true }));
        to.view.dom.dispatchEvent(new ClipboardEvent('paste', { clipboardData, bubbles: true, cancelable: true }));
        return serializeToCarve(to.getJSON(), { engine });
    };
    const target = load('| 1 | 2 |\n| 3 | 4 |\n');
    target.commands.setCellSelection({ anchorCell: cellsOf(target)[0], headCell: cellsOf(target)[3] });
    const whole = load('| A | B |\n| C | D |\n');
    whole.commands.insertContentAt(whole.state.doc.content.size, { type: 'paragraph' });
    whole.commands.selectAll();
    const pasted = move(whole, target);
    if (pasted !== '| A | B |\n| C | D |\n') throw Error(pasted);
    const named = load('| A |{#x} B |\n');
    named.commands.setCellSelection({ anchorCell: cellsOf(named)[0], headCell: cellsOf(named)[1] });
    const image = load('![i](i.png){#x} t\n');
    image.commands.setNodeSelection(1);
    const kept = move(image, named);
    if (!/\|\{#x\} !\[i\]\(i\.png\) \|/.test(kept) || kept.match(/#x/g).length !== 1) throw Error(kept);
    const numbered = load('| A |{#y} B |\n');
    numbered.commands.setCellSelection({ anchorCell: cellsOf(numbered)[0], headCell: cellsOf(numbered)[1] });
    const caption = load('![a](a.png)\n^ Fig #: ![i](i.png){#y}\n');
    caption.state.doc.descendants((node, pos) => {
        if (node.type.name === 'carveCaption') caption.commands.setTextSelection({ from: pos + 2, to: pos + node.content.size });
    });
    const still = move(caption, numbered);
    if (!/\|\{#y\} Fig 1: !\[i\]\(i\.png\) \|/.test(still) || still.match(/#y/g).length !== 1) throw Error(still);
    for (const editor of [target, whole, named, image, numbered, caption]) editor.destroy();
}
check('> | Alpha | Beta |\n\n|= A |={>} B |\n', ({ copy, commands, paste, positions }) => {
    const clipboard = copy(positions('text', 'Alpha')[0] + 1, positions('text', 'Beta')[0] + 2);
    const [, cell] = positions('tableHeader');
    commands.setCellSelection({ anchorCell: cell, headCell: cell });
    paste(...clipboard);
}, '> | Alpha | Beta |\n\n|= A |={>} lpha Be |\n');
check('| 1 | 2 |\n| 3 | 4 |\n| a | b |\n| c | d |\n', ({ positions, commands, copy, paste }) => {
    const cells = positions('tableCell');
    commands.setCellSelection({ anchorCell: cells[0], headCell: cells[3] });
    const clipboard = copy();
    commands.setCellSelection({ anchorCell: cells[4], headCell: cells[7] });
    paste(...clipboard);
}, '| 1 | 2 |\n| 3 | 4 |\n| 1 | 2 |\n| 3 | 4 |\n');
check('> | a |\n>\n> Text\n\n|= A |= B |\n', ({ copy, commands, paste, positions }) => {
    const clipboard = copy(positions('text', 'a')[0], positions('text', 'Text')[0] + 4);
    const [anchorCell, headCell] = positions('tableHeader');
    commands.setCellSelection({ anchorCell, headCell });
    paste(...clipboard);
}, '> | a |\n>\n> Text\n\n|= a Text |= a Text |\n');
check('![a](a.png)\n\n%% secret\n', ({ view, copy }) => {
    if (copy(0, view.state.doc.content.size)[1].includes('secret')) throw Error('the comment is in the text');
});
check('| abc | def |\n\n%% hidden\n', ({ positions, view, copy, paste }) => {
    const clipboard = copy(positions('carveComment')[0]);
    view.dispatch(view.state.tr.setSelection(CellSelection.create(view.state.doc, ...positions('tableCell'))));
    paste(...clipboard);
});
check('![a](a.png)\n^ First\n\n![b](b.png)\n^ Second\n', ({ positions, commands, key, view }) => {
    commands.setTextSelection({ from: positions('image')[0], to: positions('text', 'Second')[0] + 1 });
    key('Enter');
    view.dispatch(view.state.tr.insertText('X'));
}, 'Xecond\n');
const figures = Array.from({ length: 10 }, (_, index) => `![a](${index}.png)\n^ Fig #: Text\n`).join('\n');
check(figures, ({ positions, commands, view }) => {
    const { tr } = view.state;
    const number = positions('carveInline')[9] + 1;
    tr.delete(positions('image')[8], positions('carveCaption')[9] + 2);
    view.dispatch(tr.setSelection(TextSelection.create(tr.doc, tr.mapping.map(number))));
    view.dispatch(view.state.tr.insertText('X'));
    if (!view.state.doc.textContent.endsWith('Fig 10X: Text')) throw Error(String(view.state.doc.lastChild));
    commands.undo();
    commands.undo();
});

// An address pasted over selected text links it, in a cell, caption, title or term as in a paragraph.
for (const [source, expected] of [
    ['| a word b | c |\n', '| a [word](https://example.com/) b | c |\n'],
    ['![a](a.png)\n^ a word b\n', '![a](a.png)\n^ a [word](https://example.com/) b\n'],
    ['::: note "a word"\nB\n:::\n', '::: note "a [word](https://example.com/)"\nB\n:::\n'],
]) {
    for (const html of ['', '<a href="https://example.com/">https://example.com/</a>']) {
        check(source, ({ positions, commands, paste }) => {
            const from = positions('text', source.includes('note') ? 'a word' : 'a word b')[0] + 2;
            commands.setTextSelection({ from, to: from + 4 });
            paste(html, 'https://example.com/');
        }, expected);
    }
}
// A CSV or TSV table stays one when a column is aligned, with the spaces and line feeds of its cells.
check('{table}\n```csv\nA,B\na1,"b\nc"\n```\n', ({ select, commands }) => {
    select('B');
    commands.alignColumn('right');
}, '{table aligns=left,right}\n```csv\nA,B\na1,"b\nc"\n```\n');
// A cell a short row lacks takes the alignment of its column with its first text.
check('| A | B |\n| a |\n', ({ positions, commands }) => {
    commands.setTextSelection(positions('tableCell')[3] + 2);
    commands.alignColumn('right');
    commands.insertContent('z');
}, '| A |{>} B |\n| a |{>} z |\n');
check('| A | B |\n| a |\n', ({ select, commands }) => {
    select('B');
    commands.alignColumn('right');
}, '| A |{>} B |\n| a |\n');
check('{table aligns=bad .x}\n```csv\nA,B\n```\n', ({ select, commands }) => {
    select('A');
    commands.alignColumn('right');
}, '{.x table aligns=right}\n```csv\nA,B\n```\n');
check('{table aligns=bad}\n```csv\nA,B\n```\n', ({ select, commands }) => {
    select('A');
    commands.alignColumn('left');
});
// Nor is one the host does not let a link have, or a comment copied as a whole.
check('| word | c |\n', ({ select, paste }) => {
    select('word', true);
    paste('', 'https://example.com/');
}, '| https://example.com/ | c |\n', { link: { isAllowedUri: (url) => url.startsWith('https://docs.example.org/') } });
check('| word | c |\n', ({ select, paste }) => {
    select('word', true);
    paste('', 'example.com:8080/a');
}, '| [word](https://example.com:8080/a) | c |\n', { link: { defaultProtocol: 'https', isAllowedUri: (url) => new URL(url).protocol === 'https:' } });
check('| word | c |\n', ({ select, paste }) => {
    select('word', true);
    paste('', 'https://two words');
}, '| [https://two](https://two) words | c |\n', { link: { isAllowedUri: (url) => Boolean(new URL(url)) } });
// Tiptap links the new text itself then, with a protocol that depends on its version.
check('| word | c |\n', ({ select, commands, paste }) => {
    select('word', true);
    paste('', 'example.com');
    select('example.com', true);
    commands.unsetLink();
}, '| example.com | c |\n', { link: { defaultProtocol: 'gopher', isAllowedUri: (url, { defaultValidate }) => defaultValidate(url) } });
// A host can dispatch on its own in Tiptap 3, each change once.
let dispatched = 0;
check('| word | c |\n', ({ select, paste }) => {
    select('word', true);
    dispatched = 0;
    paste('', 'https://example.com/');
    if (dispatched > 1) throw Error(`${dispatched} transactions`);
}, '| [word](https://example.com/) | c |\n', {}, {
    dispatchTransaction(tr) {
        dispatched++;
        this.updateState(this.state.apply(tr));
    },
});
check('| foo *bar baz* | c |\n', ({ positions, commands, paste }) => {
    const from = positions('text', 'foo ')[0];
    commands.setTextSelection({ from, to: from + 7 });
    paste('', 'https://example.com/');
}, '| [foo *bar*](https://example.com/){* baz*} | c |\n');
// Over anything but plain, bold or italic text the address replaces what is selected: a link does not fit a footnote, and would split the others.
for (const [cell, text, length, saved] of [
    ['^[one]^[two]', 'one', 6, '^[[https://example.com/](https://example.com/)]'],
    ['[word](/old){#a}', 'word', 2, '[https://example.com/](https://example.com/)[rd](/old){#a}'],
    ['[a *word*{#a}](/old)', 'word', 2, '[a ](/old)[https://example.com/](https://example.com/)[*rd*{#a}](/old)'],
    ['*word*{#a}', 'word', 2, '*[https://example.com/](https://example.com/)rd*{#a}'],
]) {
    check(`| ${cell} | c |\n`, ({ positions, commands, paste }) => {
        const from = positions('text', text)[0];
        commands.setTextSelection({ from, to: from + length });
        paste('', 'https://example.com/');
    }, `| ${saved} | c |\n`);
}
check('| word | c |\n\n%% https://example.com/\n', ({ positions, select, copy, paste }) => {
    const [html, text] = copy(positions('carveComment')[0]);
    select('word', true);
    paste(html, text);
});
check('{table Aligns=bad .x}\n```csv\nA,B\n```\n', ({ select, commands }) => {
    select('A');
    commands.alignColumn('right');
}, '{.x table aligns=right}\n```csv\nA,B\n```\n');
// A short row copied from an aligned table leaves a CSV table one.
check('| header | marker |\n| x |\n\n{table}\n```csv\nA,B\na1,b1\na2,"b\nc"\n```\n', ({ view, positions, commands, paste }) => {
    commands.setTextSelection(positions('text', 'marker')[0]);
    commands.alignColumn('right');
    const selectRow = (first) => {
        const cells = positions('tableCell');
        commands.setCellSelection({ anchorCell: cells[first], headCell: cells[first + 1] });
    };
    selectRow(2);
    const clipboardData = new DataTransfer();
    view.dom.dispatchEvent(new ClipboardEvent('copy', { clipboardData, bubbles: true, cancelable: true }));
    selectRow(4);
    paste(clipboardData.getData('text/html'), clipboardData.getData('text/plain'));
    commands.setTextSelection(positions('tableCell')[5] + 2);
    commands.insertContent('z');
}, '| header |{>} marker |\n| x |\n\n{table}\n```csv\nA,B\nx,z\na2,"b\nc"\n```\n');
check('| *a word b* | c |\n', ({ positions, commands, paste }) => {
    const from = positions('text', 'a word b')[0] + 2;
    commands.setTextSelection({ from, to: from + 4 });
    paste('', 'https://example.com/');
}, '| *a [word](https://example.com/) b* | c |\n');
// A link to another place than its text says goes in as it is, and so does a footnote.
for (const [source, length, saved] of [
    ['[https://example.com/](https://other.example.org/)', 20, '[https://example.com/](https://other.example.org/)'],
    ['[https://example.com/doc](https://example.com/doc/)', 23, '[https://example.com/doc](https://example.com/doc/)'],
    ['*https://example.com/*{.ref}', 20, '*https://example.com/*{.ref}'],
    ['[https://example.com/](https://example.com/){.ref}', 20, '[https://example.com/](https://example.com/){.ref}'],
    ['^[https://example.com/]', 20, '^[https://example.com/]'],
    ['[https://example.com](https://example.com/)', 19, null],
]) {
    check(`| word | c |\n\n${source}\n`, ({ positions, select, copy, paste }) => {
        const from = positions('text', source.match(/https:[^\]*]*/)[0])[0];
        const [html, text] = copy(from, from + length);
        select('word', true);
        paste(html, text);
    }, `| ${saved ?? '[word](https://example.com)'} | c |\n\n${source}\n`);
}
// Two lines are no address.
check('| word | c |\n', ({ select, paste }) => {
    select('word', true);
    paste('', 'https://example.com/\nmore');
}, '| [https://example.com/](https://example.com/) more | c |\n');
