// The few DOM pieces the similarity module's controls and the module host's sort slot touch, for unit tests (there is
// no jsdom in this repo: plan Task 2's ruling). Not a test file.

export class FakeElement {
    constructor(tagName, ownerDocument) {
        this.tagName = tagName.toUpperCase();
        this.ownerDocument = ownerDocument;
        this.parentNode = null;
        this.children = [];
        this.attributes = {};
        this.style = {};
        this.dataset = {};
        this.listeners = {};
        this.className = '';
        this.id = '';
        this.title = '';
        this.textContent = '';
        this.value = '';
        this.disabled = false;
    }

    appendChild(child) {
        child.remove();
        child.parentNode = this;
        this.children.push(child);
        return child;
    }

    append(...nodes) {
        for (const node of nodes) {
            this.appendChild(node);
        }
    }

    remove() {
        if (this.parentNode) {
            this.parentNode.children = this.parentNode.children.filter((c) => c !== this);
            this.parentNode = null;
        }
    }

    setAttribute(name, value) {
        this.attributes[name] = String(value);
    }

    getAttribute(name) {
        return Object.hasOwn(this.attributes, name) ? this.attributes[name] : null;
    }

    addEventListener(type, fn) {
        (this.listeners[type] ||= []).push(fn);
    }

    // Runs the listeners of `type` with a minimal event whose target is this element.
    dispatch(type, init = {}) {
        for (const fn of this.listeners[type] || []) {
            fn({ type, target: this, ...init });
        }
    }

    // This element and every descendant, depth first.
    *walk() {
        yield this;
        for (const child of this.children) {
            yield* child.walk();
        }
    }

    find(id) {
        for (const el of this.walk()) {
            if (el.id === id) {
                return el;
            }
        }
        return null;
    }
}

export function fakeDocument() {
    const doc = { createElement: (tag) => new FakeElement(tag, doc) };
    return doc;
}

// Installs a fake `document` as the global the module's controls build with; returns it and a restore function.
export function installFakeDocument() {
    const real = globalThis.document;
    const doc = fakeDocument();
    globalThis.document = doc;
    return {
        doc,
        restore: () => {
            globalThis.document = real;
        },
    };
}
