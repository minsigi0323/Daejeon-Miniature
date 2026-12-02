const fs = require('node:fs');
const vm = require('node:vm');
const assert = require('node:assert/strict');
const path = require('node:path');

class Element {
  constructor(tag) { this.tagName = tag; this.children = []; this.nodes = new Map(); this.attrs = {}; this.listeners = new Map(); this.tabIndex = -1; this.textContent = ''; this.parent = null; this.removed = false; const values = new Set(); this.classList = { add: v => values.add(v), remove: v => values.delete(v), contains: v => values.has(v) }; }
  set innerHTML(value) { this.markup = value; if (value.includes('bus-notice')) for (const name of ['bus-notice','bus-notice-title','bus-notice-body','bus-notice-icon','bus-notice-action','bus-notice-close']) this.nodes.set('.' + name, new Element('div')); }
  querySelector(selector) { return this.nodes.get(selector) || null; }
  appendChild(element) { this.children.push(element); element.parent = this; return element; }
  setAttribute(name, value) { this.attrs[name] = String(value); }
  addEventListener(name, listener) { this.listeners.set(name, listener); }
  removeEventListener(name) { this.listeners.delete(name); }
  remove() { this.removed = true; if (this.parent) this.parent.children = this.parent.children.filter(c => c !== this); }
}
const body = new Element('body');
const document = { body, createElement: tag => new Element(tag) };
const window = { console };
const source = fs.readFileSync(path.join(__dirname, 'bus108/dist/events.js'), 'utf8');
vm.runInNewContext(source, { window, document, Math, Number, Object, console });
const emitted = [], sounds = [], inspections = [];
const events = window.Bus108Events.create({ random: () => 0.5, onEvent: e => emitted.push(e), onSound: s => sounds.push(s), onNoticeAction: e => inspections.push(e) });
const advance = seconds => { for (let t = 0; t < Math.ceil(seconds * 4); t++) events.update(0.25); };

advance(19.75); assert.equal(events.getState().active, null, 'no immediate greeting spam');
advance(0.25); assert.equal(events.getState().active.type, 'cat'); assert.equal(events.getState().notice.visible, true);
assert.equal(emitted[0].phase, 'start'); assert.equal(sounds[0], 'meow');
const id = events.getState().active.id;
events.trigger('cat'); assert.equal(events.getState().active.id, id, 'same manual event only refreshes the notice');
events.dismiss(); assert.equal(events.getState().notice.visible, false); assert.equal(events.getState().active.type, 'cat', 'dismissing does not interrupt the scene');
events.inspect(); assert.equal(inspections[0].type, 'cat');
advance(42); assert.equal(events.getState().active, null); assert.equal(emitted.at(-1).phase, 'end');
advance(3); assert.equal(events.getState().active.type, 'letter', 'second introductory event starts at 65 seconds'); assert.equal(sounds.at(-1), 'tap');
advance(12); assert.equal(events.getState().notice.visible, false, 'notice automatically leaves without a modal'); assert.equal(events.getState().active.type, 'letter');
events.trigger('cloud'); assert.equal(events.getState().active.type, 'cloud'); assert.equal(emitted.at(-2).reason, 'replaced'); assert.equal(events.getState().pending, null);
events.setPaused(true); const frozen = events.getState().elapsed; advance(20); assert.equal(events.getState().elapsed, frozen);
events.setPaused(false); const previous = events.getState().elapsed; events.update(5000); assert.equal(events.getState().elapsed - previous, 0.25, 'background gaps cannot replay alerts');
events.setQuiet(true); const soundCount = sounds.length; events.trigger('letter'); assert.equal(events.getState().notice.visible, false); assert.equal(events.getState().active.type, 'letter'); assert.equal(sounds.length, soundCount, 'quiet events have no alert sound');
events.setQuiet(false); advance(46); assert.equal(events.getState().active.type, 'vader', 'the 120s visitor introduction waits until the manually selected incident ends');
advance(54); assert.equal(events.getState().active, null); assert.equal(events.getState().nextIn, 140, 'random spacing is 100–180 seconds after all introductions');
advance(140); assert.notEqual(events.getState().active, null); assert.equal(events.getState().notice.visible, true);
events.update(Infinity); events.update(NaN); assert(Number.isFinite(events.getState().elapsed));
assert.equal(events.trigger('unknown'), false);
const second = window.Bus108Events.create({}); assert.equal(events.getState().destroyed, true); assert.equal(body.children.length, 1, 'creating twice cleans up old DOM');
second.destroy(); second.destroy(); assert.equal(body.children.length, 0); assert.equal(second.getState().destroyed, true);
console.log('PASS: 108 event timing, cat/letter/cloud/vader lifecycle, manual replacement, pause, quiet mode, stale background gap, inspect and duplicate cleanup.');
