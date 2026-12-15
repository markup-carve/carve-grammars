import { TextSelection } from '@tiptap/pm/state';

/*
 * Quick fields above the frontmatter text: one input per configured key, read from and written to the
 * frontmatter source. The text itself stays the node's editable content.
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

/** The field's `key: value` line and the indented lines that continue it (a block scalar, a folded value). */
function fieldRange(source, key, format) {
    const separator = format === 'toml' ? '=' : ':';
    // A TOML key after the first table header belongs to that table.
    const table = format === 'toml' ? source.search(/^\s*\[/m) : -1;
    const top = table >= 0 ? source.slice(0, table) : source;
    const match = new RegExp(`^${escapeKey(key)}[ \\t]*${separator}[ \\t]*(.*?)[ \\t]*$`, 'm').exec(top);
    if (!match) return null;
    const lines = [];
    let end = match.index + match[0].length;
    // A TOML multiline string runs to its closing delimiter, whatever the indent of the lines between.
    const quote = format === 'toml' ? /^("""|''')/.exec(match[1])?.[1] : undefined;
    const open = quote !== undefined && !match[1].slice(3).includes(quote);
    for (const continued of top.slice(end).matchAll(/\n([^\n]*)/g)) {
        if (open) {
            lines.push(continued[1]);
            if (continued[1].includes(quote)) break;
            continue;
        }
        // TOML continues only a multiline string; a YAML comment line continues only a block scalar.
        if (format === 'toml' || (!/^[ \t]/.test(continued[1]) && continued[1] !== '')) break;
        if (/^[ \t]*#/.test(continued[1]) && !/^[|>]/.test(match[1])) break;
        lines.push(continued[1]);
    }
    while (!open && lines.length > 0 && lines[lines.length - 1].trim() === '') lines.pop();
    for (const line of lines) end += line.length + 1;
    const { value, comment } = lines.length === 0 ? splitComment(match[1]) : { value: match[1], comment: '' };
    return { start: match.index, end, head: value, comment, lines };
}

/** A one-line value and the ` # comment` after it, which YAML and TOML both read as a comment. */
function splitComment(head) {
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
    return [range.head, ...body].join(' ').trim();
}

// A YAML plain scalar that reads back as the same string; anything else is written quoted.
const PLAIN_YAML = /^[A-Za-z][^:#\n"'\\]*[^\s:#\n"'\\]$|^[A-Za-z]$/;
const YAML_WORDS = /^(?:true|false|yes|no|on|off|null|y|n)$/i;

function yamlScalar(value) {
    return PLAIN_YAML.test(value) && !YAML_WORDS.test(value) ? value : JSON.stringify(value);
}

/** `source` with `key` set to `value`, or removed when `value` is empty. Other lines stay as written. */
export function setFrontmatterField(source, key, value, format) {
    if (format === 'json') {
        const fields = parseJson(source);
        if (fields === null) return source;
        if (value) fields[key] = value;
        else delete fields[key];
        // Written in the source's own indent.
        const indent = /\n([ \t]+)"/.exec(source)?.[1] ?? 2;
        return `${JSON.stringify(fields, null, indent)}${source.endsWith('\n') ? '\n' : ''}`;
    }
    const line = format === 'toml' ? `${key} = ${JSON.stringify(value)}` : `${key}: ${yamlScalar(value)}`;
    const range = fieldRange(source, key, format);
    if (range !== null) {
        const end = source[range.end] === '\n' ? range.end + 1 : range.end;
        return `${source.slice(0, range.start)}${value ? `${line}${range.comment}\n` : ''}${source.slice(end)}`;
    }
    if (!value) return source;
    if (format === 'toml') {
        const table = source.search(/^\s*\[/m);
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
    return ({ node, editor, getPos }) => {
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
        const code = document.createElement('code');
        pre.appendChild(code);
        dom.append(chrome, pre);

        const positioned = () => typeof getPos === 'function' && typeof getPos() === 'number';
        const commit = (text) => {
            if (!editor.isEditable || !positioned() || text === current.textContent) return;
            const pos = getPos();
            editor.chain().command(({ tr, state }) => {
                const content = text === '' ? [] : state.schema.text(text);
                tr.replaceWith(pos + 1, pos + 1 + current.content.size, content);
                return true;
            }).run();
        };
        const render = () => {
            const source = current.textContent;
            const title = frontmatterField(source, 'title', format()) || labels.untitled;
            const lang = frontmatterField(source, 'lang', format());
            toggle.textContent = `${labels.frontmatter} · ${title}${lang ? ` · ${lang}` : ''}`;
            const editable = editor.isEditable && (format() !== 'json' || parseJson(source) !== null);
            for (const [key, input] of inputs) {
                if (input !== document.activeElement) input.value = frontmatterField(source, key, format());
                input.disabled = !editable;
            }
        };
        const focusText = () => {
            if (!positioned()) return;
            const pos = getPos();
            editor.view.dispatch(editor.state.tr.setSelection(TextSelection.create(editor.state.doc, pos + 1)));
            editor.view.focus();
        };
        toggle.addEventListener('click', () => {
            body.hidden = !body.hidden;
            toggle.setAttribute('aria-expanded', String(!body.hidden));
            if (body.hidden) return;
            const first = inputs.values().next().value;
            if (first !== undefined) first.focus();
            else focusText();
        });
        for (const [key, input] of inputs) {
            input.addEventListener('change', () => {
                // Nothing submits these controls, so a configured constraint binds only when checked here.
                if (typeof input.checkValidity === 'function' && !input.checkValidity()) {
                    input.reportValidity?.();
                    return;
                }
                commit(setFrontmatterField(current.textContent, key, input.value, format()));
            });
        }
        render();
        return {
            dom,
            contentDOM: code,
            update: (updated) => {
                if (updated.type !== current.type) return false;
                current = updated;
                render();
                return true;
            },
            stopEvent: (event) => chrome.contains(event.target),
            ignoreMutation: (mutation) => chrome.contains(mutation.target),
        };
    };
}
