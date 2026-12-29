const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const test = require("node:test");
const vm = require("node:vm");

const script = fs.readFileSync(path.join(__dirname, "../js/reveal.js"), "utf8");

function item(height, top, initial) {
  const classes = new Set([initial]);
  const parentElement = {
    top,
    reads: 0,
    getBoundingClientRect() {
      this.reads++;
      return { height, top: this.top };
    },
  };
  return {
    classes,
    parentElement,
    classList: {
      add: (name) => classes.add(name),
      remove: (name) => classes.delete(name),
    },
  };
}

test("each scroll measures each parent again without leaking geometry", () => {
  const first = item(200, 729, "invisible");
  const second = item(600, 851, "visible");
  const atThreshold = item(200, 730, "visible");
  const page = {
    innerHeight: 800,
    document: {
      getElementsByClassName(name) {
        assert.equal(name, "is-revealing");
        return [first, second, atThreshold];
      },
    },
  };
  page.window = page;
  vm.runInNewContext(script, page);
  page.onscroll();
  assert.deepEqual([...first.classes], ["visible"]);
  assert.deepEqual([...second.classes], ["invisible"]);
  assert.equal("boundings" in page, false);

  first.parentElement.top = 731;
  second.parentElement.top = 589;
  page.onscroll();
  assert.deepEqual([...first.classes], ["invisible"]);
  assert.deepEqual([...second.classes], ["visible"]);
  assert.equal(atThreshold.parentElement.reads, 2);
  assert.deepEqual([...atThreshold.classes], ["visible"]);
  assert.equal(first.parentElement.reads, 2);
  assert.equal(second.parentElement.reads, 2);
  assert.equal("boundings" in page, false);

  // Equal to 35% of the height and 250px past the height, respectively.
  first.parentElement.top = 730;
  second.parentElement.top = 850;
  page.onscroll();
  assert.deepEqual([...first.classes], ["invisible"]);
  assert.deepEqual([...second.classes], ["visible"]);
});
