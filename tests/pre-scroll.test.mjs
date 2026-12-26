// 撮る前のスクロールを確かめる。ページが scroll-behavior: smooth を指定していても、
// 時間内に下まで着き、上に戻り終わってから撮り始める
import assert from "node:assert/strict";
import { test } from "node:test";
import vm from "node:vm";
import { captureFullPage } from "../capture.js";

const VIEW = 900;

/** スクロールできるページの代わり。smooth なら、behavior の指定がない移動に 500ms かかる。時計は手で進める */
function fakePage({ height, smooth }) {
  let now = 0;
  let from = 0;
  let to = 0;
  let start = -Infinity;
  let bottom = 0;
  const timers = [];
  const y = () => (smooth && now - start < 500 ? from + ((to - from) * (now - start)) / 500 : to);
  const move = (top, behavior) => {
    from = y();
    to = Math.max(0, Math.min(height - VIEW, top));
    start = behavior === "instant" ? -Infinity : now;
  };
  const window = {
    scrollX: 0,
    innerHeight: VIEW,
    get scrollY() {
      return y();
    },
    scrollTo: (a, b) => (typeof a === "object" ? move(a.top, a.behavior) : move(b)),
    scrollBy: (a, b) => (typeof a === "object" ? move(y() + a.top, a.behavior) : move(y() + b)),
  };
  return {
    context: vm.createContext({
      window,
      document: { documentElement: { scrollHeight: height } },
      Date: { now: () => now },
      setTimeout: (fn, ms) => void timers.push({ at: now + ms, fn }),
    }),
    y,
    bottom: () => bottom,
    /** 待っている処理がなくなるまで、時計を進める */
    run() {
      while (timers.length) {
        timers.sort((a, b) => a.at - b.at);
        const { at, fn } = timers.shift();
        now = at;
        bottom = Math.max(bottom, y());
        fn();
      }
    },
  };
}

/** ページを撮り始める所まで進め、撮る直前のスクロールの位置と、いちばん下まで行った位置を返す */
async function positionsBeforeCapture(page) {
  let atCapture = null;
  globalThis.chrome = {
    debugger: {
      attach: async () => {},
      detach: async () => {},
      async sendCommand(_target, method, { expression } = {}) {
        if (method === "Runtime.evaluate" && expression.includes("scrollBy")) {
          const done = vm.runInContext(expression, page.context);
          page.run();
          await done;
        }
        if (method === "Emulation.setScrollbarsHidden") {
          atCapture = page.y();
          throw new Error("ここから先は撮影なので止める");
        }
        return {};
      },
    },
  };
  await assert.rejects(captureFullPage(1), /撮影なので止める/);
  return { atCapture, bottom: page.bottom() };
}

for (const smooth of [false, true]) {
  test(`下まで読み込ませ、上に戻ってから撮る（scroll-behavior: ${smooth ? "smooth" : "auto"}）`, async () => {
    const height = VIEW * 40;
    const { atCapture, bottom } = await positionsBeforeCapture(fakePage({ height, smooth }));
    assert.equal(bottom, height - VIEW);
    assert.equal(atCapture, 0);
  });
}
