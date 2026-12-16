// Seeds: CARVE_EDIT_SEEDS=first,count. Run with node --test tiptap/tests/random-edits.test.js.
import { Window } from 'happy-dom';

const window = new Window({ url: 'http://localhost/' });
for (const name of ['window', 'document', 'navigator', 'Node', 'HTMLElement', 'Element', 'DOMParser', 'MutationObserver',
    'getComputedStyle', 'ClipboardEvent', 'DataTransfer', 'KeyboardEvent']) {
    if (globalThis[name] === undefined) Object.defineProperty(globalThis, name, { value: window[name], configurable: true });
}
const { run } = await import('./random-edits.browser.js');
const [first, count] = (process.env.CARVE_EDIT_SEEDS ?? '1,40').split(',').map(Number);
const { edited, refused, faults } = run(first, count, 12);
console.log(`random edits: ${edited} edits, ${refused} refused, ${faults.size} kinds of fault`);
for (const [group, { count: times, problem, seed, log, before, after, steps }] of faults) {
    console.error(`${group} (${times}x, seed ${seed})\n  ${problem}\n  ${log.join(' ; ')}\n  ${before}\n  ${after}\n  ${steps.join('\n  ')}`);
}
if (faults.size) throw Error('random edits lose content');
