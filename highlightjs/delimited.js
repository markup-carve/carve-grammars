(function (root, factory) {
    var delimited = factory();
    if (typeof module === 'object' && module.exports) module.exports = delimited;
    if (root) {
        root.carveHljsDelimited = delimited;
        if (root.hljs && typeof root.hljs.registerLanguage === 'function') {
            root.hljs.registerLanguage('csv', delimited.csv);
            root.hljs.registerLanguage('tsv', delimited.tsv);
        }
    }
}(typeof globalThis !== 'undefined' ? globalThis : this, function () {
    'use strict';
    // A symbol, since an application's own language may have a property of any name.
    var HEADER_ROWS = Symbol.for('carve-grammars.headerRows');
    function language(name, separator) {
        return function () {
            var escaped = separator === ',' ? ',' : '\\t';
            // A lone CR is text of its field, not a line end (C2-B-010, C2-B-226).
            var text = '(?:[^' + escaped + '\\r\\n]|\\r(?!\\n))+';
            var quoted = {
                scope: 'string',
                begin: new RegExp('(?<=^(?<![^\\n])' + (separator === ',' ? '[ \\t]*' : ' *') + '|' + escaped + ')"'),
                // The text's end closes it too: the next fence starts anew.
                end: /"(?!")|(?![\s\S])/,
                contains: [{ scope: 'char.escape', match: /""/ }],
            };
            var punctuation = { scope: 'operator', match: new RegExp(escaped) };
            var indent = { match: separator === ',' ? /^(?<![^\n])[ \t]+(?=")/ : /^(?<![^\n]) +(?=")/ };
            var field = { scope: 'string', match: new RegExp(text) };
            // The Carve grammar sets the header row count for the next text; without it one row is the header.
            var rows = 1;
            var definition = {
                name: name,
                aliases: [name.toLowerCase()],
                [HEADER_ROWS]: undefined,
                contains: [
                    {
                        // A fence body starts at the opener's line end.
                        begin: /(?<![\s\S])(?:\r?\n)?(?=[\s\S])/,
                        'on:begin': function (match, response) {
                            rows = definition[HEADER_ROWS] === undefined ? 1 : definition[HEADER_ROWS];
                            definition[HEADER_ROWS] = undefined;
                            if (rows === 0) response.ignoreMatch();
                        },
                        end: /\r?\n|(?![\s\S])/,
                        'on:end': function (match, response) {
                            if (match[0] !== '' && --rows > 0) response.ignoreMatch();
                        },
                        contains: [indent, quoted, punctuation, {
                            scope: 'attr',
                            match: new RegExp(text),
                        }],
                    },
                    indent,
                    quoted,
                    punctuation,
                    field,
                ],
            };
            return definition;
        };
    }
    return { csv: language('CSV', ','), tsv: language('TSV', '\t') };
}));
