// Runs the compiled Java off the main thread, so the page stays responsive while
// the engine thinks. Each message names a ChessBridge method.
//
// engine.wasm is the Java compiled to WebAssembly; teavm-runtime.js is TeaVM's
// loader for it. Browsers without WebAssembly GC get engine.js instead: the same
// Java, compiled to JavaScript.
let bridge;
let backend;

const ready = (async () => {
  try {
    const { load } = await import("./teavm-runtime.js");
    const teavm = await load(new URL("engine.wasm", import.meta.url).href, { nodejs: false });
    bridge = teavm.exports;
    backend = "wasm";
  } catch (err) {
    console.info("WebAssembly GC unavailable, using the JavaScript build:", err?.message ?? err);
    bridge = await import("./engine.js");
    backend = "js";
  }
})();

onmessage = async ({ data: { id, fn, args } }) => {
  await ready;
  postMessage({ id, result: fn === "backend" ? backend : bridge[fn](...args) });
};
