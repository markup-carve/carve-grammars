import { controlEvent, sourceField, sourceText } from './source-view.js';

/*
 * Quick fields above the frontmatter text: one input per configured key, read from and written to the
 * frontmatter source, and a field with the source itself below them.
 */

export const DEFAULT_FRONTMATTER_FIELDS = [
    { key: 'title' },
    { key: 'lang' },
    { key: 'author' },
    { key: 'description', multiline: true },
];

// The view owns name, type, value, disabled and readonly; a descriptor may add native validation and input
// hints only. Anything else, an event handler above all, is refused rather than dropped.
const ALLOWED_INPUT_ATTRIBUTES = new Set(['required', 'autocomplete', 'inputmode', 'minlength', 'maxlength', 'pattern', 'aria-describedby']);

export function normalizeFrontmatterFields(fields) {
    if (!Array.isArray(fields)) throw new TypeError('carveFrontmatter.fields must be an array of field descriptors.');
    const seen = new Set();
    return fields.map((field) => {
        if (!field || typeof field.key !== 'string' || !field.key) {
            throw new TypeError('carveFrontmatter.fields: every descriptor needs a non-empty string key.');
        }
        // The controls are held by key: a second one would render blank and write nowhere.
        if (seen.has(field.key)) throw new TypeError(`carveFrontmatter.fields: ${field.key} is configured twice.`);
        seen.add(field.key);
        for (const name of Object.keys(field.inputAttributes ?? {})) {
            if (!ALLOWED_INPUT_ATTRIBUTES.has(name)) throw new TypeError(`carveFrontmatter.fields: ${field.key} may not set the "${name}" attribute.`);
        }
        return field;
    });
}

const escapeKey = (key) => key.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

function parseJson(source) {
    try {
        const fields = JSON.parse(source);
        return fields !== null && typeof fields === 'object' && !Array.isArray(fields) ? fields : null;
    } catch {
        return null;
    }
}

/** The members of a JSON object, by their place in the source: a number can be longer than JavaScript can hold. */
function jsonMembers(source) {
    const members = [];
    let depth = 0;
    let key = null;
    let from = -1;
    let end = 0;
    for (const { 0: token, index } of source.matchAll(/"(?:[^"\\]|\\.)*"|[{}[\],:]|[^\s{}[\],:"]+/g)) {
        if (depth === 1 && (token === ',' || token === '}')) {
            if (key !== null) members.push({ ...key, from, end });
            key = null;
            from = -1;
        } else if (depth === 1 && key === null) key = { name: JSON.parse(token), start: index };
        else if (depth === 1 && token === ':' && from < 0) from = 0;
        else if (from === 0) from = index;
        if (token === '{' || token === '[') depth++;
        if (token === '}' || token === ']') depth--;
        end = index + token.length;
    }
    return members;
}

function setJsonField(source, key, value) {
    const members = jsonMembers(source);
    // The last of two equal keys is the one that counts.
    const at = members.findLastIndex(({ name }) => name === key);
    if (at < 0) {
        if (!value) return source;
        const member = `${JSON.stringify(key)}: ${JSON.stringify(value)}`;
        const last = members.at(-1);
        if (last === undefined) return source.replace(/\{\s*\}/, () => `{\n  ${member}\n}`);
        const space = /\s*$/.exec(source.slice(0, last.start))[0];
        return `${source.slice(0, last.end)},${space || ' '}${member}${source.slice(last.end)}`;
    }
    const { from, end } = members[at];
    if (value) return `${source.slice(0, from)}${JSON.stringify(value)}${source.slice(end)}`;
    const kept = members.filter(({ name }) => name !== key);
    let out = source;
    for (let index = members.length - 1; index >= 0; index--) {
        if (members[index].name !== key) continue;
        // With the comma after it, or as the last one with the comma before it.
        const next = members[index + 1];
        const start = next || !index ? members[index].start : members[index - 1].end;
        const stop = next ? next.start : members[index].end;
        out = `${out.slice(0, start)}${out.slice(stop)}`;
        if (!next) members.pop();
        else members.splice(index, 1);
    }
    return kept.length ? out : out.replace(/\{\s*\}/, '{}');
}

/** The top-level statements of a TOML source before its first table: a string or array can run over several lines. */
function tomlStatements(source) {
    const statements = [];
    let start = 0;
    let depth = 0;
    const token = /"""(?:[^\\]|\\[\s\S])*?(?:"{3,5}|$)|'''[\s\S]*?(?:'{3,5}|$)|"(?:[^"\\\n]|\\.)*"|'[^'\n]*'|#[^\n]*|[[\]{}\n]/g;
    const add = (end) => {
        if (source.slice(start, end).trim() !== '') statements.push({ start, end });
        start = end + 1;
    };
    for (const { 0: found, index } of source.matchAll(token)) {
        if (depth === 0 && found === '[' && source.slice(start, index).trim() === '') return { statements, table: start };
        if (found === '[' || found === '{') depth++;
        else if (found === ']' || found === '}') depth = Math.max(0, depth - 1);
        else if (found === '\n' && depth === 0) add(index);
    }
    add(source.length);
    return { statements, table: -1 };
}

/** Whether the fields can write to the source. A YAML flow mapping, an indented mapping or a list has no place for a `key: value` line. */
function takesFields(source, format) {
    if (format === 'json') return parseJson(source) !== null;
    if (format === 'toml') return true;
    const first = source.split('\n').find((line) => line.trim() !== '' && !/^[ \t]*#/.test(line)) ?? '';
    return !/^[ \t{[]|^-(?:[ \t]|$)/.test(first);
}

// A plain text goes on over line ends, and a quote in it is text.
const FLOW_TOKEN = /[ \t\n]+(?:#[^\n]*)?|"(?:[^"\\]|\\[\s\S])*("|$)|'(?:[^']|'')*('|$)|[[\]{},]|:(?=[\s"'[{])|\?(?=\s)|[&!*][^\s,[\]{}]*|(?:(?!:\s|[ \t]#)[^,[\]{}\n]|\n\s*(?![\s#,[\]{}]))+|[\s\S]/g;

/** The end of the quoted text or flow collection a YAML value opens with at `from`, or -1. Its next lines need no indent. */
function flowEnd(source, from) {
    const open = /(?:[&!]\S*[ \t]+)*(?=["'[{])/y;
    open.lastIndex = from;
    if (!open.test(source)) return -1;
    FLOW_TOKEN.lastIndex = open.lastIndex;
    let depth = 0;
    for (let match = FLOW_TOKEN.exec(source); match !== null; match = FLOW_TOKEN.exec(source)) {
        if (/^[[{]$/.test(match[0])) depth++;
        else if (/^[\]}]$/.test(match[0])) depth--;
        if (depth > 0) continue;
        // An open quote, or more text behind the end: not a value that YAML reads.
        if (match[1] === '' || match[2] === '') return -1;
        return /^[ \t]*(?:$|\n|[ \t]#)/.test(source.slice(FLOW_TOKEN.lastIndex)) ? FLOW_TOKEN.lastIndex : -1;
    }
    return -1;
}

/** The field's `key: value` line and the lines that continue it: indented ones (a block scalar, a folded value) and the items of a list. */
function fieldRange(source, key, format) {
    const name = `(${[key, JSON.stringify(key), `'${key}'`].map(escapeKey).join('|')})`;
    if (format === 'toml') {
        const pattern = new RegExp(`^[ \\t]*${name}[ \\t]*=[ \\t]*`);
        for (const { start, end } of tomlStatements(source).statements) {
            const match = pattern.exec(source.slice(start, end));
            if (match === null) continue;
            const [head, ...lines] = source.slice(start + match[0].length, end).trimEnd().split('\n');
            const { value, comment } = lines.length === 0 ? splitComment(head) : { value: head, comment: '' };
            return { name: match[1], start, end, head: value, comment, lines };
        }
        return null;
    }
    const match = new RegExp(`^${name}[ \\t]*:[ \\t]*(.*?)([ \\t]*)$`, 'm').exec(source);
    if (!match) return null;
    const lines = [];
    let end = match.index + match[0].length;
    const close = flowEnd(source, end - match[3].length - match[2].length);
    const scalar = /^[|>]/.test(match[2]);
    const comment = (line) => !scalar && /^[ \t]*#/.test(line);
    // The items of a list can stand below a key without an indent (behind an anchor, a tag or a comment too).
    const item = /^(?:[&!]\S*(?:[ \t]+|$))*(?:#.*)?$/.test(match[2]) ? /^-(?:[ \t]|$)/ : null;
    let enclosed = 0;
    for (const { 1: line, index } of source.slice(end).matchAll(/\n([^\n]*)/g)) {
        if (end + index < close) enclosed = lines.length + 1;
        else if (line !== '' && !/^[ \t]/.test(line) && !comment(line) && !item?.test(line)) break;
        lines.push(line);
    }
    // A comment line continues only a block scalar, or stands between the lines of a value.
    while (lines.length > enclosed && (lines.at(-1).trim() === '' || comment(lines.at(-1)))) lines.pop();
    for (const line of lines) end += line.length + 1;
    const head = lines.length === 0 || item ? splitComment(match[2]) : { value: match[2], comment: '' };
    // The comments of a list are not its value. In a quoted text such a line can be content.
    return { name: match[1], start: match.index, end, head: head.value, comment: lines.length === 0 ? head.comment : '', lines: item ? lines.filter((line) => !comment(line)) : lines };
}

/** A one-line value and the ` # comment` after it, which YAML and TOML both read as a comment. */
function splitComment(head) {
    if (head.startsWith('#')) return { value: '', comment: ` ${head}` };
    let from = 0;
    if (head.startsWith('"')) {
        const close = /^"(?:[^"\\]|\\.)*"/.exec(head);
        from = close === null ? head.length : close[0].length;
    } else if (head.startsWith("'")) {
        const close = /^'(?:[^']|'')*'/.exec(head);
        from = close === null ? head.length : close[0].length;
    }
    const at = head.slice(from).search(/[ \t]#/);
    if (at < 0) return { value: head, comment: '' };
    return { value: head.slice(0, from + at).trimEnd(), comment: head.slice(from + at) };
}

function unquoted(value) {
    if (value.startsWith('"') && value.endsWith('"') && value.length > 1) {
        try {
            return JSON.parse(value);
        } catch {
            return value.slice(1, -1);
        }
    }
    if (value.startsWith("'") && value.endsWith("'") && value.length > 1) return value.slice(1, -1).replace(/''/g, "'");
    return value;
}

export function frontmatterField(source, key, format) {
    if (format === 'json') {
        const value = parseJson(source)?.[key];
        return typeof value === 'string' ? value : '';
    }
    const range = fieldRange(source, key, format);
    if (range === null) return '';
    if (/^("""|''')/.test(range.head)) {
        const text = [range.head.slice(3), ...range.lines].join('\n');
        const close = text.lastIndexOf(range.head.slice(0, 3));
        return (close >= 0 ? text.slice(0, close) : text).replace(/^\n/, '');
    }
    if (range.lines.length === 0) return unquoted(range.head);
    const indent = Math.min(...range.lines.filter((line) => line.trim() !== '').map((line) => line.match(/^[ \t]*/)[0].length));
    const body = range.lines.map((line) => line.slice(indent));
    if (/^\|/.test(range.head)) return body.join('\n');
    if (/^>/.test(range.head)) return body.join(' ');
    return [range.head, ...body.map((line) => line.trim())].join(' ').trim();
}

// A YAML plain scalar that reads back as the same string; anything else is written quoted.
const PLAIN_YAML = /^[A-Za-z][^:#\n"'\\]*[^\s:#\n"'\\]$|^[A-Za-z]$/;
const YAML_WORDS = /^(?:true|false|yes|no|on|off|null|y|n)$/i;

function yamlScalar(value) {
    return PLAIN_YAML.test(value) && !YAML_WORDS.test(value) ? value : JSON.stringify(value);
}

/** `source` with `key` set to `value`, or removed when `value` is empty. Other lines stay as written. */
export function setFrontmatterField(source, key, value, format) {
    if (!takesFields(source, format)) return source;
    if (format === 'json') return setJsonField(source, key, value);
    const range = fieldRange(source, key, format);
    const name = range?.name ?? key;
    const line = format === 'toml' ? `${name} = ${JSON.stringify(value)}` : `${name}: ${yamlScalar(value)}`;
    if (range !== null) {
        const end = source[range.end] === '\n' ? range.end + 1 : range.end;
        return `${source.slice(0, range.start)}${value ? `${line}${range.comment}\n` : ''}${source.slice(end)}`;
    }
    if (!value) return source;
    if (format === 'toml') {
        const { table } = tomlStatements(source);
        if (table >= 0) return `${source.slice(0, table).replace(/\n*$/, table > 0 ? '\n' : '')}${line}\n${source.slice(table)}`;
    }
    return source ? `${source.replace(/\n+$/, '')}\n${line}\n` : `${line}\n`;
}

let nextBodyId = 0;

function fieldControl(descriptor) {
    const label = document.createElement('label');
    label.textContent = descriptor.label ?? descriptor.key[0].toUpperCase() + descriptor.key.slice(1);
    const input = document.createElement(descriptor.multiline ? 'textarea' : 'input');
    input.name = descriptor.key;
    input.autocomplete = 'off';
    if (descriptor.placeholder) input.placeholder = descriptor.placeholder;
    for (const [name, value] of Object.entries(descriptor.inputAttributes ?? {})) {
        if (value === false || value === null || value === undefined) continue;
        input.setAttribute(name, value === true ? '' : String(value));
    }
    label.appendChild(input);
    return { label, input };
}

/** The NodeView of `carveFrontmatter` for the configured `fields`. */
export function frontmatterView(fields, labels) {
    const descriptors = normalizeFrontmatterFields(fields);
    return (props) => {
        const { node, editor } = props;
        let current = node;
        const format = () => current.attrs.carve?.format ?? 'yaml';
        const dom = document.createElement('section');
        dom.className = 'carve-frontmatter-card';
        dom.setAttribute('aria-label', labels.frontmatter);
        const chrome = document.createElement('div');
        chrome.contentEditable = 'false';
        const toggle = document.createElement('button');
        toggle.type = 'button';
        toggle.className = 'carve-frontmatter-summary';
        toggle.setAttribute('aria-expanded', 'false');
        const body = document.createElement('div');
        body.className = 'carve-frontmatter-body';
        body.id = `carve-frontmatter-body-${++nextBodyId}`;
        body.hidden = true;
        toggle.setAttribute('aria-controls', body.id);
        const inputs = new Map();
        if (descriptors.length > 0) {
            const list = document.createElement('div');
            list.className = 'carve-frontmatter-fields';
            for (const descriptor of descriptors) {
                const { label, input } = fieldControl(descriptor);
                list.appendChild(label);
                inputs.set(descriptor.key, input);
            }
            body.appendChild(list);
        }
        chrome.append(toggle, body);
        const pre = document.createElement('pre');
        pre.className = 'carve-frontmatter';
        const text = sourceField(props, labels.frontmatter);
        pre.appendChild(text.field);
        dom.append(chrome, pre);
        text.watch(dom);

        const render = () => {
            const source = sourceText(current);
            const title = frontmatterField(source, 'title', format()) || labels.untitled;
            const lang = frontmatterField(source, 'lang', format());
            toggle.textContent = `${labels.frontmatter} · ${title}${lang ? ` · ${lang}` : ''}`;
            const editable = editor.isEditable && takesFields(source, format());
            for (const [key, input] of inputs) {
                if (input !== document.activeElement) input.value = frontmatterField(source, key, format());
                input.disabled = !editable;
            }
        };
        toggle.addEventListener('click', () => {
            body.hidden = !body.hidden;
            toggle.setAttribute('aria-expanded', String(!body.hidden));
            if (body.hidden) return;
            const first = inputs.values().next().value;
            if (first !== undefined) first.focus();
            else text.field.focus();
        });
        for (const [key, input] of inputs) {
            input.addEventListener('change', () => {
                // Nothing submits these controls, so a configured constraint binds only when checked here.
                if (typeof input.checkValidity === 'function' && !input.checkValidity()) {
                    input.reportValidity?.();
                    return;
                }
                text.commit(setFrontmatterField(sourceText(current), key, input.value, format()), true);
            });
        }
        render();
        let shown = editor.isEditable;
        const sync = () => {
            if (shown === editor.isEditable) return;
            shown = editor.isEditable;
            render();
        };
        // `carveEditable` comes from the kit, also for a switch without an `update` event.
        for (const event of ['update', 'carveEditable']) editor.on(event, sync);
        return {
            dom,
            update: (updated) => {
                if (updated.type !== current.type) return false;
                current = updated;
                text.render(updated);
                render();
                return true;
            },
            stopEvent: (event) => controlEvent(text.field, event) || controlEvent(chrome, event),
            ignoreMutation: () => true,
            destroy: () => {
                for (const event of ['update', 'carveEditable']) editor.off(event, sync);
                text.destroy();
            },
        };
    };
}
