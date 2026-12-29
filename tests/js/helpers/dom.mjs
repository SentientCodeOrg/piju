/**
 * A DOM small enough to read in one sitting, for the half of a browser file
 * that ACTS.
 *
 * ⚠️ WHY THIS EXISTS. Every suite in tests/js/ loads its file into a stub whose
 * `querySelector` answers null. That is deliberate — it fires the file's own
 * DOM guard, so the pure exported half runs and nothing binds — but it means
 * everything past the guard is pinned by regular expressions over the source
 * STRING: the wiring, the delegation, the order a swap fires its two writes in,
 * what a refused write puts back on screen. A regex over source is the code
 * read aloud, not run, and two adversarial review rounds found real bugs living
 * exactly there: a title dropped in web/runChip.ts's `sync()` that matched every
 * pattern the tests already had, and a reckoning Stop that handed its press to
 * a branch resolving false in silence. Neither was findable by grep, because
 * both files GREPPED CORRECTLY.
 *
 * ⚠️ HAND-ROLLED, AND DELIBERATELY NOT jsdom. package.json opens by saying this
 * repository has no npm dependencies, and `.github/workflows/js-tests.yml` runs
 * `npm test` with no `npm ci` step at all — so a devDependency would not be a
 * small addition, it would be a lockfile, an install step, a cache and a red
 * suite until all four landed. Weighed against that, the surface these files
 * actually touch is this file: attributes, a class list, `hidden`, four form
 * properties, a selector engine that understands `#id`, `.class`, `[attr]` and
 * a descendant space, and an event that bubbles. jsdom would be some tens of
 * thousands of lines to obtain them, and would still not be the browser.
 *
 * ⚠️ IT IS A FAKE AND SAYS SO WHEN IT IS ASKED FOR SOMETHING IT IS NOT. There
 * is no HTML parser here, no layout, no `getComputedStyle`. Where a real DOM
 * would answer plausibly and wrongly, this throws with the reason — a test that
 * passes against a fake that quietly invented an answer is worse than no test.
 *
 * ⚠️ AND IT IS NOT A TEST FILE. It lives under `helpers/`, which the glob in
 * package.json (`tests/js/**\/*.test.*`) does not match, so `node --test` never
 * runs it as one.
 */
import { readFileSync } from "node:fs";

/**
 * The handful of things a browser exposes as a PROPERTY rather than as an
 * attribute, and which the files under test write directly.
 *
 * ⚠️ `hidden` IS THE ONE THAT MATTERS. It is how this whole product shows and
 * conceals — uikit.min.css ships `[hidden]{display:none!important}` — so a
 * fake where `node.hidden = true` went into an attribute bag nobody read back
 * would make every visibility assertion in every ported test vacuous.
 */
const MEASURED = new Set(["scrollHeight", "clientHeight", "rect"]);

const PROPERTIES = new Set([
  "hidden",
  "value",
  "checked",
  "disabled",
  "type",
  "textContent",
  "scrollHeight",
  "clientHeight",
]);

/** A parsed compound selector: `div#a.b[c=d]`. */
function compound(part) {
  const match = /^([a-zA-Z][\w-]*)?((?:[#.][\w-]+|\[[^\]]+\])*)$/.exec(part.trim());

  if (!match) {
    throw new Error(`this DOM understands no selector like "${part}"`);
  }

  const tests = [];

  if (match[1]) {
    const tag = match[1].toLowerCase();

    tests.push((node) => node.tag === tag);
  }

  const rest = match[2] || "";
  const token = /[#.][\w-]+|\[[^\]]+\]/g;
  let found;

  while ((found = token.exec(rest)) !== null) {
    const one = found[0];

    if (one[0] === "#") {
      const id = one.slice(1);

      tests.push((node) => node.getAttribute("id") === id);
    } else if (one[0] === ".") {
      const name = one.slice(1);

      tests.push((node) => node.classList.contains(name));
    } else {
      const inside = one.slice(1, -1);
      const at = inside.indexOf("=");

      if (at === -1) {
        tests.push((node) => node.hasAttribute(inside));
      } else {
        // ⚠️ `~=` IS THE WORD MATCH, AND IT IS NOT A NICETY HERE. web/menu/row.ts
        // asks the page which sections it offers with
        // `[data-menu-offers~="dates"]` against an attribute that holds several
        // tokens at once ("dates ranks"), and its own comment gives the reason:
        // the operator is what lets one scope element answer to either without
        // splitting the string by hand. Read as `=` it matched nothing and
        // every screen looked like one offering no sections at all.
        const word = at > 0 && inside[at - 1] === "~";
        const name = inside.slice(0, word ? at - 1 : at);
        const wanted = inside.slice(at + 1).replace(/^["']|["']$/g, "");

        tests.push(
          word
            ? (node) => String(node.getAttribute(name) || "").split(/\s+/).includes(wanted)
            : (node) => node.getAttribute(name) === wanted
        );
      }
    }
  }

  return (node) => tests.every((one) => one(node));
}

/**
 * A selector into a list of matchers, one per comma group.
 *
 * ⚠️ DESCENDANT SPACES ONLY. `>`, `+` and `~` are refused rather than ignored:
 * a combinator this engine cannot honour would silently widen the match, and
 * the whole point of the harness is that its answers are the browser's.
 *
 * ⚠️ BUT THE TEST IS MADE OUTSIDE THE BRACKETS, because `~` is a combinator
 * between two compounds and an OPERATOR inside `[attr~="token"]` — see
 * compound() below. Read over the whole group it refused
 * `[data-menu-offers~="dates"]`, a selector this engine honours exactly, and
 * the refusal landed inside the file under test rather than in a fixture.
 */
function parse(selector) {
  return String(selector)
    .split(",")
    .map((group) => {
      if (/[>+~]/.test(group.replace(/\[[^\]]*\]/g, ""))) {
        throw new Error(`this DOM understands only descendant selectors, not "${group.trim()}"`);
      }

      const parts = group.trim().split(/\s+/).filter(Boolean).map(compound);

      if (parts.length === 0) {
        throw new Error("an empty selector matches nothing on purpose");
      }

      return parts;
    });
}

/** Whether `node` matches one parsed group, ancestors included. */
function matches(node, group) {
  if (!group[group.length - 1](node)) {
    return false;
  }

  let at = group.length - 2;
  let up = node.parentNode;

  while (at >= 0) {
    if (up === null) {
      return false;
    }

    if (group[at](up)) {
      at -= 1;
    }

    up = up.parentNode;
  }

  return true;
}

/** One element. */
/**
 * The handful of `element.style` calls the files under test make.
 *
 * ⚠️ NO CASCADE AND NO COMPUTED VALUES. It answers what was SET on this node
 * and nothing else — asked for anything a real browser would compute, it says
 * so rather than inventing a figure, the rule this whole file follows.
 */
class Style {
  constructor() {
    this.properties = new Map();
  }

  setProperty(name, value) {
    this.properties.set(name, String(value));
  }

  getPropertyValue(name) {
    return this.properties.get(name) || "";
  }

  removeProperty(name) {
    this.properties.delete(name);
  }
}

class Element {
  /** @param {string} tag */
  constructor(tag) {
    this.tag = String(tag).toLowerCase();
    this.parentNode = null;
    this.children = [];
    this.attributes = new Map();
    this.listeners = new Map();
    this.hidden = false;
    this.value = "";
    this.checked = false;
    this.disabled = false;
    this.type = "";
    this.focused = false;
    this._text = "";
    this._measured = {};
    // ⚠️ CUSTOM PROPERTIES ARE RECORDED, NOT SWALLOWED. Several files paint by
    // writing one — `--identity-picked`, `--teams-max` — and a node with no
    // `style` at all throws the moment one is set, which is a fixture failing
    // for a reason that has nothing to do with the test. A no-op bag would be
    // worse: it would let an assertion about what was painted pass by
    // answering nothing, so this keeps what was written and hands it back.
    this.style = new Style();
  }

  /**
   * The two figures a file asks the browser for when it wants to know whether
   * a box is CLIPPING something.
   *
   * ⚠️ THERE IS NO LAYOUT HERE, so a node answers only what the fixture said
   * about it. Left to a plain property these would read `undefined` and the
   * arithmetic around them would quietly resolve — `undefined <= NaN` is
   * false, which is a whole answer about whether prose overflows, arrived at
   * without ever asking. That is the one thing this file exists not to do.
   */
  get scrollHeight() {
    return this.measured("scrollHeight");
  }

  set scrollHeight(value) {
    this._measured.scrollHeight = Number(value);
  }

  get clientHeight() {
    return this.measured("clientHeight");
  }

  set clientHeight(value) {
    this._measured.clientHeight = Number(value);
  }

  /**
   * @param {string} name
   * @returns {number}
   */
  measured(name) {
    if (!(name in this._measured)) {
      throw new Error(
        `this DOM lays nothing out — set ${name} on the node the fixture is about`
      );
    }

    return this._measured[name];
  }

  get id() {
    return this.getAttribute("id") || "";
  }

  set id(value) {
    this.setAttribute("id", value);
  }

  get className() {
    return this.getAttribute("class") || "";
  }

  set className(value) {
    this.setAttribute("class", value);
  }

  get classList() {
    const of = () => (this.getAttribute("class") || "").split(/\s+/).filter(Boolean);
    const put = (list) => this.setAttribute("class", list.join(" "));

    return {
      contains: (name) => of().includes(name),
      add: (name) => {
        const list = of();

        if (!list.includes(name)) {
          put(list.concat(name));
        }
      },
      remove: (name) => put(of().filter((one) => one !== name)),
      toggle: (name, force) => {
        const on = force === undefined ? !of().includes(name) : !!force;

        if (on) {
          this.classList.add(name);
        } else {
          this.classList.remove(name);
        }

        return on;
      },
    };
  }

  /** Own text first, then every child's — a text node's order, kept. */
  get textContent() {
    return this._text + this.children.map((child) => child.textContent).join("");
  }

  set textContent(value) {
    this._text = value === null || value === undefined ? "" : String(value);
    this.children.forEach((child) => {
      child.parentNode = null;
    });
    this.children = [];
  }

  /**
   * ⚠️ EMPTYING ONLY. Both files under this harness use `innerHTML` for exactly
   * one thing — clearing a list before refilling it from `createElement` — and
   * that is a rule their own tests assert. Parsing markup here would be a second
   * implementation of a browser; anything else throws so a new write cannot
   * quietly pass against a fake that dropped it.
   */
  set innerHTML(value) {
    if (value !== "") {
      throw new Error("this DOM parses no HTML — build nodes with el() or createElement()");
    }

    this.children.forEach((child) => {
      child.parentNode = null;
    });
    this.children = [];
  }

  setAttribute(name, value) {
    this.attributes.set(name, value === true ? "" : String(value));
  }

  getAttribute(name) {
    return this.attributes.has(name) ? this.attributes.get(name) : null;
  }

  hasAttribute(name) {
    return this.attributes.has(name);
  }

  removeAttribute(name) {
    this.attributes.delete(name);
  }

  appendChild(child) {
    if (child.parentNode) {
      child.parentNode.removeChild(child);
    }

    child.parentNode = this;
    this.children.push(child);

    return child;
  }

  removeChild(child) {
    this.children = this.children.filter((one) => one !== child);
    child.parentNode = null;

    return child;
  }

  remove() {
    if (this.parentNode) {
      this.parentNode.removeChild(this);
    }
  }

  focus() {
    this.focused = true;
  }

  /** A field whose whole value a panel means the reader to type over. */
  select() {
    this.selected = true;
  }

  /**
   * Where this box IS — declared by the fixture, never computed.
   *
   * ⚠️ IT THROWS RATHER THAN INVENTING ONE. Several panels place themselves by
   * measurement, and a rect of zeros is a plausible answer that would put every
   * one of them at the top-left corner and let a test about placement pass
   * against nothing. A fixture that cares says `rect: { top: 40, ... }`; one
   * that does not care about placement still has to say so, because the file
   * under test will ask.
   */
  getBoundingClientRect() {
    if (!this._measured.rect) {
      throw new Error(
        "getBoundingClientRect() on a node whose fixture declared no `rect` — " +
          "this DOM lays nothing out. Give the element a rect if the file measures it."
      );
    }

    return { top: 0, left: 0, bottom: 0, right: 0, width: 0, height: 0, ...this._measured.rect };
  }

  /** Every descendant, in document order. */
  descendants() {
    const all = [];

    this.children.forEach((child) => {
      all.push(child, ...child.descendants());
    });

    return all;
  }

  querySelectorAll(selector) {
    const groups = parse(selector);

    return this.descendants().filter((node) => groups.some((group) => matches(node, group)));
  }

  querySelector(selector) {
    return this.querySelectorAll(selector)[0] || null;
  }

  closest(selector) {
    const groups = parse(selector);
    let at = this;

    while (at) {
      if (groups.some((group) => matches(at, group))) {
        return at;
      }

      at = at.parentNode;
    }

    return null;
  }

  contains(node) {
    return node === this || this.descendants().includes(node);
  }

  addEventListener(type, handler) {
    if (!this.listeners.has(type)) {
      this.listeners.set(type, []);
    }

    this.listeners.get(type).push(handler);
  }

  removeEventListener(type, handler) {
    const list = this.listeners.get(type) || [];

    this.listeners.set(type, list.filter((one) => one !== handler));
  }
}

/**
 * Build one element, its attributes and its children in a single expression.
 *
 * A key in {@link PROPERTIES} is set as a property, `class`/`className` and
 * `id` reflect into attributes so the selector engine sees them, and everything
 * else is an attribute — `true` meaning the bare form the server draws
 * (`data-run-clock`, `hidden`).
 *
 * @param {string} tag
 * @param {Object} [attrs]
 * @param {Array<Element>} [children]
 * @returns {Element}
 */
export function el(tag, attrs = {}, children = []) {
  const node = new Element(tag);

  Object.keys(attrs).forEach((key) => {
    const value = attrs[key];

    if (key === "className" || key === "class") {
      node.setAttribute("class", value);
    } else if (key === "id") {
      node.setAttribute("id", value);
    } else if (MEASURED.has(key)) {
      // A figure the browser would MEASURE. Declared here because this DOM
      // lays nothing out — see Element#getBoundingClientRect().
      node._measured[key] = key === "rect" ? value : Number(value);
    } else if (PROPERTIES.has(key)) {
      node[key] = value;
    } else {
      node.setAttribute(key, value);
    }
  });

  children.forEach((child) => node.appendChild(child));

  return node;
}

/**
 * A document over one root element.
 *
 * @param {Array<Element>} children What the page is made of.
 * @returns {Object}
 */
export function createDocument(children = []) {
  const root = el("body", {}, children);
  const listeners = new Map();

  const document = {
    body: root,
    documentElement: root,
    createElement: (tag) => new Element(tag),
    getElementById: (id) => root.descendants().find((node) => node.getAttribute("id") === id) || null,
    querySelector: (selector) => root.querySelector(selector),
    querySelectorAll: (selector) => root.querySelectorAll(selector),
    // ⚠️ A REAL DOM METHOD, AND FILES UNDER TEST ASK IT. web/runChip.ts decides
    // whether a redraw took its presence off the page with
    // `document.contains(node)`; a fake without it would throw rather than
    // answer, which is this harness's own rule about inventing answers.
    contains: (node) => node === root || root.contains(node),
    addEventListener(type, handler) {
      if (!listeners.has(type)) {
        listeners.set(type, []);
      }

      listeners.get(type).push(handler);
    },
    removeEventListener(type, handler) {
      listeners.set(type, (listeners.get(type) || []).filter((one) => one !== handler));
    },
    listeners,
  };

  return document;
}

/**
 * Fire an event at one node and let it bubble, document included.
 *
 * ⚠️ THE BUBBLE IS THE POINT. web/runChip.ts delegates every press on `document`
 * and plan-week.js delegates both drawers on their modal, so a fake that called
 * the handler on the node itself would test neither file's actual wiring — and
 * would keep passing if somebody bound the listener to the button instead,
 * which is precisely the change that breaks a list rebuilt by a script.
 *
 * ⚠️ `detail` IS OPTIONAL AND ABSENT MEANS ABSENT. The product's own contract
 * events carry one — `tasks:view-redrawn` hands over the root that was swapped,
 * and listeners guard on it — so a fake that always supplied an empty object
 * would make every one of those guards untestable in its refusing direction.
 *
 * @param {Element} target
 * @param {string} type
 * @param {Object} document The document to finish the path at.
 * @param {Object} [detail] What rides on the event, for a CustomEvent.
 * @returns {Object} The event that was dispatched.
 */
export function fire(target, type, document, detail) {
  let stopped = false;

  const event = {
    type,
    target,
    ...(detail === undefined ? {} : { detail }),
    defaultPrevented: false,
    preventDefault() {
      event.defaultPrevented = true;
    },
    stopPropagation() {
      stopped = true;
    },
  };

  const path = [];
  let at = target;

  while (at) {
    path.push(at);
    at = at.parentNode;
  }

  path.push(document);

  path.some((node) => {
    const list = node.listeners instanceof Map ? node.listeners.get(type) : null;

    (list || []).slice().forEach((handler) => handler(event));

    return stopped;
  });

  return event;
}

/**
 * A clock and a timer wheel that move together.
 *
 * ⚠️ ONE `advance()` FOR BOTH, because a repaint driven by `setInterval` reads
 * `Date.now()` for its figure. Moved apart, a tick would redraw the same second
 * for ever — a face that never changed would look like a passing test.
 *
 * @param {number} startMs
 * @returns {{Date: Function, setInterval: Function, clearInterval: Function,
 *          setTimeout: Function, clearTimeout: Function, advance: Function,
 *          now: Function, pending: Function}}
 */
export function createClock(startMs) {
  let now = startMs;
  let next = 1;
  const timers = new Map();

  class FakeDate extends Date {
    static now() {
      return now;
    }
  }

  const set = (fn, delay, repeat) => {
    const id = next++;

    timers.set(id, { fn, delay: Math.max(0, Number(delay) || 0), at: now + Math.max(0, Number(delay) || 0), repeat });

    return id;
  };

  return {
    Date: FakeDate,
    now: () => now,
    pending: () => timers.size,
    setInterval: (fn, delay) => set(fn, delay, true),
    setTimeout: (fn, delay) => set(fn, delay, false),
    clearInterval: (id) => timers.delete(id),
    clearTimeout: (id) => timers.delete(id),
    /**
     * Move the clock, firing whatever falls due on the way.
     *
     * @param {number} ms
     * @returns {void}
     */
    advance(ms) {
      const until = now + ms;

      for (;;) {
        let due = null;

        timers.forEach((timer, id) => {
          if (timer.at <= until && (due === null || timer.at < due.timer.at)) {
            due = { id, timer };
          }
        });

        if (due === null) {
          break;
        }

        now = due.timer.at;

        if (due.timer.repeat) {
          due.timer.at = now + Math.max(1, due.timer.delay);
        } else {
          timers.delete(due.id);
        }

        due.timer.fn();
      }

      now = until;
    },
  };
}

/**
 * A `fetch` that answers from a table and keeps the receipts.
 *
 * ⚠️ AN UNEXPECTED URL THROWS RATHER THAN 404s. A page asking for something the
 * fixture never described is a test that has stopped describing the page, and a
 * plausible refusal would send it down the error path looking green.
 *
 * A route is either an answer (`{ok, body}`) or a function of the call, which
 * may return a promise — that is how a test holds one write open to prove the
 * next one waited for it.
 *
 * @param {Object} routes Keyed by path, or by the whole url.
 * @returns {{fetch: Function, calls: Array<Object>, paths: Function}}
 */
export function createFetch(routes) {
  const calls = [];

  const fetch = (url, init = {}) => {
    const whole = String(url);
    const path = whole.split("?")[0];
    const route = Object.prototype.hasOwnProperty.call(routes, whole) ? routes[whole] : routes[path];

    if (route === undefined) {
      throw new Error(`the page asked for ${whole}, which this fixture does not answer`);
    }

    const call = {
      url: whole,
      path,
      search: whole.slice(path.length),
      method: (init.method || "GET").toUpperCase(),
      body: init.body ? JSON.parse(init.body) : null,
    };

    calls.push(call);

    return Promise.resolve(typeof route === "function" ? route(call) : route).then((answer) => ({
      ok: answer.ok !== false,
      status: answer.status || (answer.ok === false ? 422 : 200),
      json: () =>
        answer.unparsable
          ? Promise.reject(new SyntaxError("Unexpected token < in JSON"))
          : Promise.resolve(answer.body),
    }));
  };

  return {
    fetch,
    calls,
    /** The paths that were written to, in order. */
    paths: (method = "POST") => calls.filter((one) => one.method === method).map((one) => one.path),
  };
}

/**
 * A promise nobody resolves until a test says so.
 *
 * @returns {{promise: Promise, resolve: Function, reject: Function}}
 */
export function deferred() {
  let resolve;
  let reject;
  const promise = new Promise((yes, no) => {
    resolve = yes;
    reject = no;
  });

  return { promise, resolve, reject };
}

/**
 * Run a browser IIFE over this DOM.
 *
 * ⚠️ EXTRA GLOBALS ARE PARAMETERS, NOT PATCHES. `new Function` bodies see the
 * real realm, so a file calling `Date.now()` would read the wall clock however
 * carefully the window was built; naming `Date` here shadows it for that file
 * alone and leaves every other test's clock untouched. The confirm dialog's
 * suite already passes `Promise` this way.
 *
 * @param {string} path Repository-relative.
 * @param {Object} window
 * @param {Object} [globals] Named values to shadow, e.g. `{ Date }`.
 * @returns {void}
 */
export function evaluate(path, window, globals = {}) {
  const names = Object.keys(globals);

  new Function("window", "document", ...names, readFileSync(path, "utf8"))(
    window,
    window.document,
    ...names.map((name) => globals[name])
  );
}

/**
 * Let every promise chain in flight finish.
 *
 * ⚠️ MICROTASKS, NOT A TIMER. Both files answer a press with a `fetch().then()`
 * chain several links long and nothing here is on a real clock, so turning the
 * queue over is the whole of "wait for it" — and it stays instant.
 *
 * @param {number} [turns]
 * @returns {Promise<void>}
 */
export async function flush(turns = 32) {
  for (let i = 0; i < turns; i += 1) {
    await Promise.resolve();
  }
}
