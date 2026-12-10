// DOM mínimo: solo lo que usa la interfaz de patrocinios.
class FakeElement {
  constructor(tag) {
    this.tag = tag; this.children = []; this.parent = null; this.listeners = {};
    this.style = {}; this.attributes = {}; this.className = ''; this.id = ''; this.title = ''; this.value = '';
    this.text = '';
  }
  set textContent(value) { this.children.forEach((c) => { c.parent = null; }); this.children = []; this.text = String(value); }
  get textContent() { return this.text + this.children.map((c) => c.textContent).join(' '); }
  get isConnected() { return this.root === true || Boolean(this.parent && this.parent.isConnected); }
  adopt(node) { node.remove(); node.parent = this; return node; }
  append(...nodes) { for (const n of nodes) { this.adopt(n); this.children.push(n); } }
  prepend(...nodes) { const added = nodes.map((n) => this.adopt(n)); this.children.unshift(...added); }
  remove() { if (this.parent) this.parent.children = this.parent.children.filter((c) => c !== this); this.parent = null; }
  setAttribute(name, value) { this.attributes[name] = String(value); }
  addEventListener(type, fn) { this.listeners[type] = fn; }
  click() { this.listeners.click?.({ stopPropagation() {}, preventDefault() {} }); }
  all() { return [this, ...this.children.flatMap((c) => c.all())]; }
  find(test) { return this.all().find(test) || null; }
  get tagName() { return this.tag.toUpperCase(); }
  contains(node) { for (let n = node; n; n = n.parent) if (n === this) return true; return false; }
  // Solo admite listas de etiquetas separadas por comas, como 'button, select'.
  querySelectorAll(selector) {
    const tags = selector.split(',').map((s) => s.trim().toUpperCase());
    return this.all().filter((n) => n !== this && tags.includes(n.tagName));
  }
  // Como en el navegador, solo un elemento conectado puede recibir el foco; lo guarda la raíz.
  focus() {
    let top = this;
    while (top.parent) top = top.parent;
    if (top.root) top.focused = this;
  }
  get activeElement() { return this.focused?.isConnected ? this.focused : this; }
  button(label) { return this.find((n) => n.tag === 'button' && (n.textContent.trim() === label || n.title === label)); }
}

module.exports = { FakeElement };
