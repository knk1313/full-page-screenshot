// Chrome でページを拡大・縮小していても、ページの端まで、すき間なく撮れることを確かめる。
// Page.captureScreenshot の clip は DIP（拡大率を掛けた後の長さ）、Page.getLayoutMetrics の cssContentSize は CSS px で、
// 拡大率が 100% のときだけ同じ値になる
import assert from "node:assert/strict";
import { test } from "node:test";
import { captureFullPage } from "../capture.js";

/** 撮って、キャンバスの大きさと、貼った画像の位置と大きさ（どちらも px）、撮った範囲（DIP）を返す */
async function capture({ zoom: exact, screen, width, height }) {
  const zoom = Math.fround(exact); // Chrome の中では単精度なので、110% は 1.1000000238… で返る
  const clips = [];
  const drawn = [];
  let canvas;
  globalThis.chrome = {
    debugger: {
      attach: async () => {},
      detach: async () => {},
      async sendCommand(_target, method, params) {
        if (method === "Runtime.evaluate") return { result: { value: screen * zoom } };
        if (method === "Page.getLayoutMetrics") return { cssContentSize: { width, height }, cssVisualViewport: { zoom } };
        if (method !== "Page.captureScreenshot") return {};
        clips.push(params.clip);
        // Chrome は、clip の大きさに、画面の倍率と clip の scale だけを掛けた大きさの画像を返す（ページの拡大率は掛けない）
        const side = (length) => Math.round(length * screen * params.clip.scale);
        return { data: btoa(JSON.stringify({ width: side(params.clip.width), height: side(params.clip.height) })) };
      },
    },
  };
  globalThis.createImageBitmap = async (blob) => ({ ...JSON.parse(await blob.text()), close() {} });
  globalThis.OffscreenCanvas = class {
    constructor(w, h) {
      canvas = { width: w, height: h };
    }
    getContext = () => ({ drawImage: (image, x, y) => drawn.push({ x, y, width: image.width, height: image.height }) });
    convertToBlob = async () => new Blob([]);
  };
  await captureFullPage(1);
  return { clips, drawn, canvas };
}

for (const zoom of [0.5, 0.8, 1, 1.1, 1.25, 1.5]) {
  for (const screen of [1, 2]) {
    test(`ページの端まで、すき間なく撮る（拡大率 ${Math.round(zoom * 100)}%、画面の倍率 ${screen}）`, async () => {
      const page = { width: 1200, height: 9000 };
      const { clips, drawn, canvas } = await capture({ zoom, screen, ...page });
      const [width, height] = [Math.round(page.width * zoom), Math.round(page.height * zoom)];

      const last = clips.at(-1);
      assert.equal(last.width, width);
      assert.equal(last.y + last.height, height);

      assert.deepEqual(canvas, { width: width * screen, height: height * screen });
      let bottom = 0;
      for (const image of drawn) {
        assert.deepEqual([image.x, image.y, image.width], [0, bottom, canvas.width]);
        bottom += image.height;
      }
      assert.equal(bottom, canvas.height);
    });
  }
}
