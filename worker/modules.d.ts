// Cloudflare hands these to a Worker as ready-made modules.
declare module "*.wasm" {
  const module: WebAssembly.Module
  export default module
}
declare module "*.bin" {
  const bytes: ArrayBuffer
  export default bytes
}
