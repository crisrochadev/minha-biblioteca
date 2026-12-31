'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const vm = require('node:vm');
const code = readFileSync(require('node:path').join(__dirname, '..', 'install.js'), 'utf8');

function element() {
  const callbacks = {};
  return { hidden: true, disabled: false, open: false, textContent:'',
    addEventListener(name, fn) { callbacks[name] = fn; },
    emit(name, data) { return callbacks[name]?.(data); },
    showModal() { this.open = true; },
    close() { this.open = false; }
  };
}

function setup({ standalone = false, ios = false, displayMode = '' } = {}) {
  const window = element(), button = element(), dialog = element(), instructions = element();
  const modes = new Map();
  window.matchMedia = key => {
    const mode = element(); mode.matches = key.includes(displayMode) && !!displayMode;
    modes.set(key, mode); return mode;
  };
  const document = { getElementById(id) {
    return { 'install-button': button, 'install-dialog': dialog, 'install-instructions': instructions }[id];
  }};
  const navigator = { standalone, userAgent: ios ? 'iPhone' : 'Chrome', platform: ios ? 'iPhone' : 'Linux', maxTouchPoints: 0 };
  vm.runInNewContext(code, { window, document, navigator });
  return { window, button, dialog, instructions, modes };
}

function eligible(ctx, outcome = 'accepted') {
  let calls = 0, prevented = false;
  const event = { preventDefault() { prevented = true; }, async prompt() { calls++; }, userChoice: Promise.resolve({outcome}) };
  ctx.window.emit('beforeinstallprompt', event);
  return { get calls() { return calls; }, get prevented() { return prevented; } };
}

test('hidden until eligible, displays native install, then hides after acceptance', async () => {
  const ctx = setup(); assert.equal(ctx.button.hidden, true);
  const event = eligible(ctx); assert.equal(event.prevented, true); assert.equal(ctx.button.hidden, false);
  await ctx.button.emit('click'); assert.equal(event.calls,1); assert.equal(ctx.button.hidden,true);
});

test('dismissed prompt is not reused and the install help remains available', async () => {
  const ctx = setup(); const event = eligible(ctx,'dismissed');
  await ctx.button.emit('click'); assert.equal(ctx.button.hidden,false);
  await ctx.button.emit('click'); assert.equal(event.calls,1); assert.equal(ctx.dialog.open,true);
});

test('appinstalled event hides the button when installed using browser menu', () => {
  const ctx = setup(); eligible(ctx); ctx.window.emit('appinstalled');
  assert.equal(ctx.button.hidden,true);
});

test('already installed (standalone) never shows the button', () => {
  const ctx = setup({displayMode:'standalone'}); eligible(ctx);
  assert.equal(ctx.button.hidden,true);
});

test('iOS users get manual instructions only outside standalone mode', async () => {
  const browser = setup({ios:true}); assert.equal(browser.button.hidden,false);
  await browser.button.emit('click'); assert.equal(browser.dialog.open,true);
  assert.match(browser.instructions.textContent,/Adicionar à Tela de Início/);
  assert.equal(setup({ios:true,standalone:true}).button.hidden,true);
});

test('switching display mode hides the button', () => {
  const ctx = setup(); eligible(ctx);
  const mode = ctx.modes.get('(display-mode: standalone)');
  mode.matches = true; mode.emit('change');
  assert.equal(ctx.button.hidden,true);
});
